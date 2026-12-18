// Requirements under test: GitHub issue #31 and the owner's instruction
// "Download and install on next quit; notify user on app restart; give a list of changes made".
//   N1  The changelog (CHANGELOG.md) is parsed into versions, dates and change lines.
//   N2  On the first start after an update the app reports "updated to X" with the changes of every version since the last one the user saw.
//   N3  A fresh install shows nothing. An existing install that never recorded a version (it was running a release before this feature) is
//       treated as an upgrade and shows the CURRENT version's changes.
//   N4  The notice appears once: after acknowledging, and after a restart, it is gone.
//   N5  Same version, or an older version (a rollback), shows nothing.
//   N6  Missing or unreadable change notes never break the app: the user is still told about the update.
//   N7  Preferences live in a small JSON file, default to automatic updates ON, survive a restart, and a damaged file falls back to defaults.
//       CHANGED for #303 (owner chose option a): the preferences also hold `oldTempSwept`, false by default; the expected objects below gained that one field.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareVersions, entriesBetween, parseChangelog } from '../src/domain/Changelog';
import { AppPreferences } from '../src/main/AppPreferences';
import { WhatsNewService } from '../src/main/WhatsNewService';

const CHANGELOG = `# Changelog

## v0.4.0 - 2026-12-20

- Add a Support screen (#40)
- Fix invoice due dates (#41)

## v0.3.0 - 2026-12-01

- Auto-update (#31)

## v0.2.0 - 2026-11-28

- First release
- Backups (#12)
`;

const tmp = () => mkdtempSync(join(tmpdir(), 'lq-prefs-'));
const prefsAt = (dir: string) => new AppPreferences(join(dir, 'preferences.json'));
const svc = (prefs: AppPreferences, current: string, over: { existing?: boolean; changelog?: string | null | (() => string) } = {}) =>
  new WhatsNewService(prefs, () => {
    const c = over.changelog === undefined ? CHANGELOG : over.changelog;
    if (typeof c === 'function') return c();
    return c;
  }, current, over.existing ?? true);

describe('N1 parsing the changelog', () => {
  it('reads each "## vX.Y.Z - date" block with its bullet lines, newest first as written', () => {
    expect(parseChangelog(CHANGELOG)).toEqual([
      { version: '0.4.0', date: '2026-12-20', changes: ['Add a Support screen (#40)', 'Fix invoice due dates (#41)'] },
      { version: '0.3.0', date: '2026-12-01', changes: ['Auto-update (#31)'] },
      { version: '0.2.0', date: '2026-11-28', changes: ['First release', 'Backups (#12)'] },
    ]);
  });
  it('works with Windows line endings (CRLF)', () => { expect(parseChangelog(CHANGELOG.replace(/\n/g, '\r\n'))).toEqual(parseChangelog(CHANGELOG)); });
  it('ignores text that is not a version block, and returns [] for empty or junk input', () => {
    expect(parseChangelog('')).toEqual([]);
    expect(parseChangelog('hello\n\n- not under a version\n')).toEqual([]);
  });
  it('compares versions numerically, not as text (0.10.0 is newer than 0.9.0)', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('0.2.1', '0.3.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
  });
  it('entriesBetween(from, to) returns versions greater than from and up to and including to', () => {
    const all = parseChangelog(CHANGELOG);
    expect(entriesBetween(all, '0.2.0', '0.4.0').map(e => e.version)).toEqual(['0.4.0', '0.3.0']);
    expect(entriesBetween(all, '0.3.0', '0.4.0').map(e => e.version)).toEqual(['0.4.0']);
    expect(entriesBetween(all, '0.2.0', '0.3.0').map(e => e.version)).toEqual(['0.3.0']);
    expect(entriesBetween(all, '0.4.0', '0.4.0')).toEqual([]);
  });
});

describe('N2 updated: the changes since the version the user last saw', () => {
  it('one version up (0.2.0 -> 0.3.0): reports 0.3.0 with its change list', () => {
    const prefs = prefsAt(tmp()); prefs.update({ lastSeenVersion: '0.2.0' });
    expect(svc(prefs, '0.3.0').pending()).toEqual({
      fromVersion: '0.2.0', toVersion: '0.3.0', entries: [{ version: '0.3.0', date: '2026-12-01', changes: ['Auto-update'] }], // #33: users see the friendly text, without "(#31)"
    });
  });
  it('several versions skipped (0.2.0 -> 0.4.0): lists both 0.4.0 and 0.3.0, newest first', () => {
    const prefs = prefsAt(tmp()); prefs.update({ lastSeenVersion: '0.2.0' });
    const p = svc(prefs, '0.4.0').pending()!;
    expect(p.entries.map(e => e.version)).toEqual(['0.4.0', '0.3.0']);
    expect(p.entries[0].changes).toEqual(['Add a Support screen', 'Fix invoice due dates']); // #33: ticket numbers are not shown to users
  });
  it('does not list versions newer than the running one', () => {
    const prefs = prefsAt(tmp()); prefs.update({ lastSeenVersion: '0.2.0' });
    expect(svc(prefs, '0.3.0').pending()!.entries.map(e => e.version)).toEqual(['0.3.0']);
  });
});

describe('N3 fresh installs vs existing installs that never recorded a version', () => {
  it('a FRESH install shows nothing and silently records the current version', () => {
    const dir = tmp(); const prefs = prefsAt(dir);
    expect(svc(prefs, '0.3.0', { existing: false }).pending()).toBeNull();
    expect(prefsAt(dir).get().lastSeenVersion).toBe('0.3.0');
  });
  it('an EXISTING install with no recorded version is treated as an upgrade and shows only the current version\'s changes', () => {
    const prefs = prefsAt(tmp());
    expect(svc(prefs, '0.3.0', { existing: true }).pending()).toEqual({
      fromVersion: null, toVersion: '0.3.0', entries: [{ version: '0.3.0', date: '2026-12-01', changes: ['Auto-update'] }], // #33: users see the friendly text, without "(#31)"
    });
  });
});

describe('N4 shown once', () => {
  it('after acknowledge() the notice is gone, including after a restart (a new service reading the saved file)', () => {
    const dir = tmp(); const prefs = prefsAt(dir); prefs.update({ lastSeenVersion: '0.2.0' });
    const first = svc(prefs, '0.3.0');
    expect(first.pending()).not.toBeNull();
    expect(first.pending()).not.toBeNull();          // asking again before acknowledging still shows it (the user may not have seen it)
    first.acknowledge();
    expect(first.pending()).toBeNull();
    expect(svc(prefsAt(dir), '0.3.0').pending()).toBeNull();
    expect(JSON.parse(readFileSync(join(dir, 'preferences.json'), 'utf8')).lastSeenVersion).toBe('0.3.0');
  });
});

describe('N5 same or older version shows nothing', () => {
  it('same version: nothing', () => {
    const prefs = prefsAt(tmp()); prefs.update({ lastSeenVersion: '0.3.0' });
    expect(svc(prefs, '0.3.0').pending()).toBeNull();
  });
  it('a rollback to an older version: nothing, and the older version is recorded so a later upgrade is announced again', () => {
    const dir = tmp(); const prefs = prefsAt(dir); prefs.update({ lastSeenVersion: '0.4.0' });
    expect(svc(prefs, '0.3.0').pending()).toBeNull();
    expect(prefsAt(dir).get().lastSeenVersion).toBe('0.3.0');
    expect(svc(prefsAt(dir), '0.4.0').pending()!.entries.map(e => e.version)).toEqual(['0.4.0']);
  });
});

describe('N6 missing or unreadable change notes never break the app', () => {
  it.each([
    ['no changelog available', null],
    ['an empty changelog', ''],
    ['a changelog without this version', '# Changelog\n\n## v0.1.0 - 2026-01-01\n\n- old\n'],
  ])('%s: the user is still told about the update, with an empty list', (_n, changelog) => {
    const prefs = prefsAt(tmp()); prefs.update({ lastSeenVersion: '0.2.0' });
    expect(svc(prefs, '0.3.0', { changelog }).pending()).toEqual({ fromVersion: '0.2.0', toVersion: '0.3.0', entries: [] });
  });
  it('a changelog reader that throws is handled the same way', () => {
    const prefs = prefsAt(tmp()); prefs.update({ lastSeenVersion: '0.2.0' });
    expect(svc(prefs, '0.3.0', { changelog: () => { throw new Error('disk error'); } }).pending()).toEqual({ fromVersion: '0.2.0', toVersion: '0.3.0', entries: [] });
  });
});

describe('N7 preferences file', () => {
  it('defaults: automatic updates ON, no last seen version', () => {
    expect(prefsAt(tmp()).get()).toEqual({ autoUpdate: true, lastSeenVersion: null, oldTempSwept: false });
  });
  it('saves and reloads across a restart', () => {
    const dir = tmp(); prefsAt(dir).update({ autoUpdate: false, lastSeenVersion: '0.2.0' });
    expect(prefsAt(dir).get()).toEqual({ autoUpdate: false, lastSeenVersion: '0.2.0', oldTempSwept: false });
  });
  it('update() changes only the given fields', () => {
    const dir = tmp(); const p = prefsAt(dir); p.update({ lastSeenVersion: '0.2.0' }); p.update({ autoUpdate: false });
    expect(prefsAt(dir).get()).toEqual({ autoUpdate: false, lastSeenVersion: '0.2.0', oldTempSwept: false });
  });
  it.each([['not JSON at all', 'garbage {{{'], ['wrong types', '{"autoUpdate":"yes","lastSeenVersion":42}'], ['an array', '[1,2,3]']])('a damaged file (%s) falls back to the defaults instead of crashing', (_n, content) => {
    const dir = tmp(); writeFileSync(join(dir, 'preferences.json'), content);
    expect(prefsAt(dir).get()).toEqual({ autoUpdate: true, lastSeenVersion: null, oldTempSwept: false });
  });
  it('ignores unknown keys when reading, and only writes known ones', () => {
    const dir = tmp(); writeFileSync(join(dir, 'preferences.json'), '{"autoUpdate":false,"evil":"x","lastSeenVersion":"0.2.0"}');
    const p = prefsAt(dir); p.update({ autoUpdate: true });
    expect(JSON.parse(readFileSync(join(dir, 'preferences.json'), 'utf8'))).toEqual({ autoUpdate: true, lastSeenVersion: '0.2.0', oldTempSwept: false });
  });
});
