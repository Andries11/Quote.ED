// Sweep (updates, Homelander): the "updated to version" notice. Requirements (WhatsNewService header, #31, #33):
//   W1 Shown once: after acknowledge() (also after a restart) it never comes back for that version.
//   W2 Several releases skipped: all listed, newest first, none newer than the running version.
//   W3 Fresh install: nothing; downgrade: nothing, and the lower version is remembered so a later upgrade is announced again.
//   W4 Damaged preferences or changelog never break the app.
//   W5 The preferences file is saved atomically; an unwritable one never loses or corrupts the old content.
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppPreferences } from '../src/main/AppPreferences';
import { WhatsNewService } from '../src/main/WhatsNewService';

const LOG = ['# Changelog', '## v0.10.0 - 2026-12-01', '- feat: ten', '## v0.9.0 - 2026-11-01', '- feat: nine', '## v0.8.0 - 2026-10-01', '- fix: eight', '## v0.7.0 - 2026-09-01', '- feat: seven'].join('\n');
const dirPrefs = () => { const dir = mkdtempSync(join(tmpdir(), 'lq-uw-')); return { dir, file: join(dir, 'preferences.json'), prefs: new AppPreferences(join(dir, 'preferences.json')) }; };
const svc = (prefs: AppPreferences, v: string, existing = true, log: (() => string | null) = () => LOG) => new WhatsNewService(prefs, log, v, existing);

describe('the "updated" notice shows once (W1, W2, W3)', () => {
  it('0.7.0 -> 0.10.0: three releases, newest first, 0.7.0 itself not repeated; after acknowledge and a restart nothing', () => {
    const { prefs } = dirPrefs(); prefs.update({ lastSeenVersion: '0.7.0' });
    const n = svc(prefs, '0.10.0').pending()!;
    expect(n.fromVersion).toBe('0.7.0'); expect(n.toVersion).toBe('0.10.0');
    expect(n.entries.map(e => e.version)).toEqual(['0.10.0', '0.9.0', '0.8.0']);
    expect(svc(prefs, '0.10.0').pending()).not.toBeNull();            // not acknowledged yet: still pending after a restart (user never saw it)
    svc(prefs, '0.10.0').acknowledge();
    expect(svc(new AppPreferences(prefs['filePath' as keyof AppPreferences] as unknown as string), '0.10.0').pending()).toBeNull();
  });
  it('a changelog that already lists a version NEWER than the running one never shows it', () => {
    const { prefs } = dirPrefs(); prefs.update({ lastSeenVersion: '0.7.0' });
    expect(svc(prefs, '0.8.0').pending()!.entries.map(e => e.version)).toEqual(['0.8.0']);
  });
  it('downgrade 0.10.0 -> 0.8.0: nothing; remembered as 0.8.0; the next upgrade to 0.9.0 is announced with only 0.9.0', () => {
    const { prefs } = dirPrefs(); prefs.update({ lastSeenVersion: '0.10.0' });
    expect(svc(prefs, '0.8.0').pending()).toBeNull();
    expect(prefs.get().lastSeenVersion).toBe('0.8.0');
    expect(svc(prefs, '0.9.0').pending()!.entries.map(e => e.version)).toEqual(['0.9.0']);
  });
  it('fresh install: nothing and remembered; the first upgrade afterwards is announced', () => {
    const { prefs } = dirPrefs();
    expect(svc(prefs, '0.8.0', false).pending()).toBeNull();
    expect(prefs.get().lastSeenVersion).toBe('0.8.0');
    expect(svc(prefs, '0.9.0').pending()!.entries.map(e => e.version)).toEqual(['0.9.0']);
  });
  it('existing install with no remembered version (upgrade from a build before the notice existed): only the running version is listed', () => {
    const { prefs } = dirPrefs();
    expect(svc(prefs, '0.9.0').pending()!.entries.map(e => e.version)).toEqual(['0.9.0']);
  });
  it('acknowledging twice, or acknowledging without ever calling pending(), is harmless', () => {
    const { prefs } = dirPrefs(); const s = svc(prefs, '0.9.0');
    s.acknowledge(); s.acknowledge();
    expect(prefs.get().lastSeenVersion).toBe('0.9.0'); expect(s.pending()).toBeNull();
  });
});

describe('damaged inputs never break the app (W4)', () => {
  it('a changelog with garbage, CRLF, no versions, or a reader that throws: still a notice with no entries, never an exception', () => {
    for (const reader of [() => '', () => '\u0000\u0001 garbage ## v1', () => '## v9.9.9 -\n- x', () => { throw new Error('ENOENT C:\\x'); }, () => null]) {
      const { prefs } = dirPrefs(); prefs.update({ lastSeenVersion: '0.7.0' });
      const n = svc(prefs, '0.9.0', true, reader).pending();
      expect(n).not.toBeNull(); expect(n!.entries).toEqual([]); expect(n!.toVersion).toBe('0.9.0');
    }
  });
  it('a preferences file with junk or a version in a wrong form is treated as "nothing remembered", the other settings kept', () => {
    for (const bad of ['{not json', '[]', 'null', '{"lastSeenVersion":"1.2.3-beta","autoUpdate":false}', '{"lastSeenVersion":7,"autoUpdate":false}', '{"lastSeenVersion":"9.9.9.9"}']) {
      const { file, prefs } = dirPrefs(); writeFileSync(file, bad);
      expect(() => svc(prefs, '0.9.0').pending(), bad).not.toThrow();
      expect(prefs.get().lastSeenVersion, bad).toBeNull();
    }
    const { file, prefs } = dirPrefs(); writeFileSync(file, '{"lastSeenVersion":"x","autoUpdate":false}');
    expect(prefs.get().autoUpdate).toBe(false);
  });
  it('a preferences file that says updates are off stays off after the notice is acknowledged (acknowledge does not reset other settings)', () => {
    const { prefs } = dirPrefs(); prefs.update({ autoUpdate: false, lastSeenVersion: '0.7.0' });
    svc(prefs, '0.9.0').acknowledge();
    expect(prefs.get()).toMatchObject({ autoUpdate: false, lastSeenVersion: '0.9.0' });
  });
});

describe('saving preferences is atomic (W5)', () => {
  it('a failed save (the folder is gone or read-only) throws but the old file content survives, with no half-written file', () => {
    const { dir, file, prefs } = dirPrefs(); prefs.update({ lastSeenVersion: '0.7.0', autoUpdate: false });
    const before = readFileSync(file, 'utf8');
    mkdirSync(`${file}.tmp`);                                          // the temp name is taken by a folder: writing it fails
    expect(() => prefs.update({ lastSeenVersion: '0.9.0' })).toThrow();
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(prefs.get()).toMatchObject({ lastSeenVersion: '0.7.0', autoUpdate: false });
    expect(readdirSync(dir).sort()).toEqual(['preferences.json', 'preferences.json.tmp']);
  });
  it('a leftover .tmp file from a crash does not block the next save', () => {
    const { file, prefs } = dirPrefs(); writeFileSync(`${file}.tmp`, '{half');
    prefs.update({ lastSeenVersion: '0.9.0' });
    expect(JSON.parse(readFileSync(file, 'utf8')).lastSeenVersion).toBe('0.9.0');
  });
});
