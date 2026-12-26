// Sweep #509 (area d): the update check when the PC is offline or the answer is odd. Requirement (UpdateService header, #31): offline or any failure is
// silent: logged, shown as the friendly "offline" status, never thrown, never blocking start-up; the text never holds technical details.
import { describe, expect, it, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UpdaterPort, UPDATE_CHECK_TIMEOUT_MS } from '../src/main/UpdateService';
import { startupFailureMessage, previousRunCrashedMessage, twoDataSetsQuestion } from '../src/main/startupMessage';
import { NewerDatabaseError, ForeignDatabaseError } from '../src/domain/errors';

class Fake extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true;
  next: () => Promise<unknown> = async () => null; calls = 0;
  checkForUpdates(): Promise<unknown> { this.calls++; return this.next(); }
}
const make = () => {
  const updater = new Fake();
  const prefs = new AppPreferences(join(mkdtempSync(join(tmpdir(), 'lq-uo-')), 'preferences.json'));
  return { updater, service: new UpdateService(updater, prefs, new Logger(null), { currentVersion: '0.7.0', isPackaged: true }) };
};
const TECH = /ENOTFOUND|ECONN|ETIMEDOUT|getaddrinfo|github|https?:|stack|undefined|\bnull\b|Error:|at .*\(/i;
afterEach(() => { vi.useRealTimers(); });

describe('update check offline (#31, #509)', () => {
  for (const [label, reason] of [['DNS failure', Object.assign(new Error('getaddrinfo ENOTFOUND github.com'), { code: 'ENOTFOUND' })], ['a string', 'boom'], ['undefined', undefined], ['null', null], ['an object', { x: 1 }], ['HTTP 403 rate limit', new Error('Cannot download "https://api.github.com/..." status 403')]] as const) {
    it(`a check that rejects with ${label} ends as friendly "offline" text with no technical wording, and start() never throws`, async () => {
      const { updater, service } = make();
      updater.next = () => Promise.reject(reason);
      expect(() => service.start()).not.toThrow();
      const s = await service.checkNow();
      expect(s.state).toBe('offline');
      expect(s.message).toBe('Could not check for updates. This is normal when you are offline.');
      expect(s.message).not.toMatch(TECH);
    });
  }
  it('an "error" event with no check running, and one with a weird payload, never throws (an unhandled "error" event would crash the app)', () => {
    const { updater, service } = make();
    service.start();
    for (const p of [new Error('x'), 'text', undefined, null, 42]) expect(() => updater.emit('error', p)).not.toThrow();
    expect(service.status().message).not.toMatch(TECH);
  });
  it('a check that never answers (cable pulled) releases the caller after the display timeout and shows offline', async () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    updater.next = () => new Promise(() => undefined);
    const p = service.checkNow();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS + 10);
    expect((await p).state).toBe('offline');
  });
  it('pressing Check now ten times at once makes one check, not ten', async () => {
    const { updater, service } = make();
    let release!: () => void; updater.next = () => new Promise<null>(r => { release = () => r(null); });
    const all = Promise.all(Array.from({ length: 10 }, () => service.checkNow()));
    await new Promise(r => setTimeout(r, 5)); release(); await all;
    expect(updater.calls).toBe(1);
  });
});

describe('start-up and crash messages are plain (#99, #183, #81)', () => {
  it('an unknown start-up error shows the generic text and never its own message, path or stack', () => {
    const m = startupFailureMessage(new Error('SQLITE_CORRUPT at C:\\Users\\Piet\\AppData\\x.sqlite\n   at Database.open (src/infra/Database.ts:10)'));
    expect(m).not.toMatch(/SQLITE|C:\\|\bat \w|\.ts/);
    expect(m).toMatch(/data has not been changed/i);
    expect(startupFailureMessage(undefined)).toMatch(/data has not been changed/i);
    expect(startupFailureMessage(null)).toMatch(/data has not been changed/i);
    expect(startupFailureMessage('str')).toMatch(/data has not been changed/i);
  });
  it('the newer-database and foreign-database messages say the data has not been changed and name no path', () => {
    for (const e of [new NewerDatabaseError(99, 20), new ForeignDatabaseError()]) { expect(startupFailureMessage(e)).toMatch(/not been changed/); expect(startupFailureMessage(e)).not.toMatch(/[A-Z]:\\|\.sqlite/); }
  });
  it('the crash and two-data-sets texts hold no jargon, and the two-sets question has a way to close without choosing', () => {
    const c = previousRunCrashedMessage(); expect(`${c.message}${c.detail}`).not.toMatch(TECH);
    const q = twoDataSetsQuestion({ current: { customers: 1, products: 0, materials: 0, quotes: 1, invoices: 0, lastChanged: '2026-01-01' }, older: { customers: 0, products: 0, materials: 0, quotes: 0, invoices: 0, lastChanged: 'unknown' } });
    expect(q.answers).toContain(null);
    expect(q.detail).toContain('1 customer,'); expect(q.detail).toContain('0 customers,');   // singular and plural worked out by hand
    expect(`${q.message}${q.detail}`).not.toMatch(TECH);
  });
});
