import { describe, it, expect, vi, afterEach } from 'vitest';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { RunMarker } from '../src/infra/RunMarker';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import { AppPreferences } from '../src/main/AppPreferences';
import { previousRunCrashedMessage } from '../src/main/startupMessage';
import { tempDir } from './helpers';

// Umbrella #509. Requirements: docs/DIAGNOSTICS.md (files rotate: app.log + up to 5 files of 1 MB; text cut at 300 characters; ERROR lines carry the last 30
// events; logging "must never crash or slow the app"); #97/#122 crash marker (present at start = last run crashed; removed on a normal quit; a notice, never a loop).
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const totalBytes = (dir: string) => readdirSync(dir).filter(f => /^app(\.\d+)?\.log$/.test(f)).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
const logFiles = (dir: string) => readdirSync(dir).filter(f => /^app(\.\d+)?\.log$/.test(f));

describe('log files never grow without limit (#509)', () => {
  it('a flood of 1,000 very long lines (about 7 MB) with the real 1 MB / 5 file limits keeps at most 5 files and about 5 MB', () => {
    const dir = tempDir(); const log = new Logger(join(dir, 'app.log'));
    // Windows CI: every write is slow, so few, very long lines (a list of 30 values of 250 characters, about 7.5 KB a line) cross the same ~5 MB cap with 1,000 writes.
    const row = Array.from({ length: 30 }, () => 'z'.repeat(250));
    for (let i = 0; i < 1000; i++) log.warn('something happened over and over', { n: i, rows: row });
    log.flush();
    expect(logFiles(dir).length).toBeLessThanOrEqual(5);
    expect(totalBytes(dir)).toBeLessThanOrEqual(5 * 1_000_000 + 2000);
  });

  it('an app.log that is already far too big (50 MB left by something else) is rolled over on the next write, not appended to', () => {
    const dir = tempDir(); const file = join(dir, 'app.log');
    writeFileSync(file, 'x'.repeat(50_000_000));
    const log = new Logger(file);
    log.warn('after the big one');
    log.flush();
    expect(statSync(file).size).toBeLessThan(2_000);
    expect(existsSync(join(dir, 'app.1.log'))).toBe(true);
  });

  it('one enormous message or value becomes one short line (spec: text cut at 300 characters)', () => {
    const dir = tempDir(); const log = new Logger(join(dir, 'app.log'));
    log.error('x '.repeat(500_000), new Error('e e '.repeat(50_000)), { note: 'n n'.repeat(300_000), list: Array.from({ length: 100000 }, (_, i) => `item ${i}`), plain: 'p p '.repeat(300_000) });
    log.flush();
    expect(statSync(join(dir, 'app.log')).size).toBeLessThan(40_000);
  });

  it('a context that refers to itself, and values logging cannot print, never throw', () => {
    const log = new Logger(join(tempDir(), 'app.log'));
    const loop: Record<string, unknown> = {}; loop.self = loop;
    expect(() => { log.info('loop', loop); log.warn('big', { n: 10n } as object); log.error('x', loop); log.error('y', null); log.error('z', 'text', undefined); }).not.toThrow();
  });

  it('only the last 30 events are remembered as breadcrumbs, however many are sent', () => {
    const log = new Logger(join(tempDir(), 'app.log'));
    for (let i = 0; i < 5000; i++) log.event(`nav:screen${i}`);
    expect(log.breadcrumbs().length).toBe(30);
    expect(log.breadcrumbs()[29].event).toBe('nav:screen4999');
  });

  it('the log folder deleted while the app runs: logging, flushing and reading never throw', () => {
    const dir = join(tempDir(), 'logs'); const log = new Logger(join(dir, 'app.log'));
    log.info('first'); log.flush();
    rmSync(dir, { recursive: true, force: true });
    expect(() => { log.warn('after delete'); log.error('again', new Error('x')); log.flush(); log.files(); }).not.toThrow();
    const diag = new DiagnosticsService(log);
    expect(() => { diag.summary(); diag.recent(); diag.buildBundle(); diag.clear(); }).not.toThrow();
  });

  it('a log path that cannot exist (a file where the folder should be) never stops the app', () => {
    const blocker = join(tempDir(), 'logs'); writeFileSync(blocker, 'i am a file');
    expect(() => { const log = new Logger(join(blocker, 'app.log')); log.warn('x'); log.error('y'); log.flush(); }).not.toThrow();
  });

  it('a log file with a half-written last line, binary junk and blank lines still reads (viewer and bundle skip what they cannot read)', () => {
    const dir = tempDir(); const file = join(dir, 'app.log');
    const log = new Logger(file); log.warn('good line one'); log.flush();
    appendFileSync(file, Buffer.from([0xff, 0xfe, 0x00, 0x7b, 0x22, 0x74])); appendFileSync(file, '\n\n{"t":"2026-01-01","level":"ERROR","mess');
    const diag = new DiagnosticsService(log);
    expect(diag.recent().map(r => r.message)).toContain('good line one');
    expect(() => diag.summary()).not.toThrow();
    expect(diag.buildBundle()).toContain('good line one');
  });

  it('log lines are still written when the clock jumps backwards, and the sequence number keeps counting up', () => {
    const dir = tempDir(); const log = new Logger(join(dir, 'app.log'));
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-26T10:00:00Z')); log.warn('one');
    vi.setSystemTime(new Date('2026-12-26T08:00:00Z')); log.warn('two');
    const rows = readFileSync(join(dir, 'app.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { seq: number; message: string });
    expect(rows.map(r => r.message)).toEqual(['one', 'two']);
    expect(rows[1].seq).toBeGreaterThan(rows[0].seq);
  });
});

describe('crash marker (#97, #122, #99)', () => {
  it('first start: no crash; a start after a normal quit: no crash; a start after a kill (no end()): crash, exactly once', () => {
    const file = join(tempDir(), 'logs', 'running.marker');
    expect(new RunMarker(file).begin()).toBe(false);          // brand new install
    new RunMarker(file).end();                                // normal quit
    expect(existsSync(file)).toBe(false);
    expect(new RunMarker(file).begin()).toBe(false);
    expect(new RunMarker(file).begin()).toBe(true);           // the previous run never called end(): it crashed
    new RunMarker(file).end();                                // this run quits properly
    expect(new RunMarker(file).begin()).toBe(false);          // no loop: the notice is shown once, not on every start
  });

  it('end() with no marker, a missing folder, or twice never throws; begin() creates a missing folder', () => {
    const file = join(tempDir(), 'x', 'y', 'running.marker');
    const m = new RunMarker(file);
    expect(() => { m.end(); m.end(); }).not.toThrow();
    expect(m.begin()).toBe(false);
    expect(existsSync(file)).toBe(true);
  });

  it('a marker file that cannot be written (the "file" is a folder\'s parent that is a file) never stops the app and reports no crash', () => {
    const blocker = join(tempDir(), 'logs'); writeFileSync(blocker, 'file where a folder should be');
    const m = new RunMarker(join(blocker, 'running.marker'));
    expect(() => m.begin()).not.toThrow();
    expect(m.begin()).toBe(false);
    expect(() => m.end()).not.toThrow();
  });

  it('a zero-byte or garbage marker still counts as "previous run did not exit cleanly" (existence is what matters, content does not)', () => {
    const file = join(tempDir(), 'running.marker'); writeFileSync(file, '');
    expect(new RunMarker(file).begin()).toBe(true);
    writeFileSync(file, Buffer.from([0, 255, 1, 2]));
    expect(new RunMarker(file).begin()).toBe(true);
  });

  it('the crash notice is plain: says the data is safe, points to Settings > Diagnostics, has no technical words', () => {
    const m = previousRunCrashedMessage();
    expect(m.message).toBe('The app did not close properly last time.');
    expect(m.detail).toMatch(/quotes and customers are safe/i);
    expect(m.detail).toMatch(/Settings.*Diagnostics/);
    expect(`${m.message} ${m.detail}`).not.toMatch(/exception|stack|SQLITE|errno|0x/i);
  });
});

describe('preferences file damage (#81)', () => {
  it.each([['empty', ''], ['binary', '\u0000\u0001\u0002\uffff'], ['truncated JSON', '{"autoUpdate": fal'], ['an array', '[1,2]'], ['null', 'null'], ['huge junk', 'q'.repeat(2_000_000)]])
    ('a %s preferences file falls back to the defaults (updates stay ON) and is reported at most once', (_n, content) => {
      const file = join(tempDir(), 'preferences.json'); writeFileSync(file, content);
      const problems: string[] = [];
      const prefs = new AppPreferences(file, r => problems.push(r));
      expect(prefs.get()).toEqual({ autoUpdate: true, lastSeenVersion: null, oldTempSwept: false });
      prefs.get(); prefs.get();
      expect(problems.length).toBeLessThanOrEqual(1);
      expect(prefs.update({ autoUpdate: false }).autoUpdate).toBe(false);     // and it can be repaired by saving
      expect(new AppPreferences(file).get().autoUpdate).toBe(false);
    });

  it('saving into a deleted folder recreates it and leaves no .tmp file behind', () => {
    const dir = join(tempDir(), 'gone'); const file = join(dir, 'preferences.json');
    new AppPreferences(file).update({ lastSeenVersion: '1.2.3' });
    expect(new AppPreferences(file).get().lastSeenVersion).toBe('1.2.3');
    expect(readdirSync(dir)).toEqual(['preferences.json']);
    void mkdirSync;
  });
});
