// Ticket #303, owner decision (chat, 2026-12-17): option (a). The start-up sweep lists the whole temp folder to remove the "lq-check-*" and
// "lq-restore-*" folders that versions before #263 left behind (#280). Once that has worked, the preferences remember it and later starts skip it.
//   O1  first start: the old folders are removed and the preferences record that this is done
//   O2  later starts: the temp folder is no longer searched for old folders, but the backup scratch folder is still emptied at every start (#263)
//   O3  a sweep that did not finish (a folder could not be listed or removed) is not recorded, so the next start looks again
//   O4  preferences saved by an older version have no such record, so the first start after the update looks once
//   O5  the sweep reports "not finished" when the temp folder cannot be listed
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BackupService, BACKUP_SCRATCH_NAME } from '../src/infra/BackupService';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { sweepAtStart } from '../src/main/startupSweep';

/** A private stand-in for the temp folder (never the real one: other test files use it at the same time), a backup service and fresh preferences. */
function setup() {
  const base = mkdtempSync(join(tmpdir(), 'lq-t303-'));
  const scratch = join(base, BACKUP_SCRATCH_NAME);
  const db = new Database(':memory:'); db.open();
  const backup = new BackupService(db, new Logger(null), scratch);
  const prefsFile = join(mkdtempSync(join(tmpdir(), 'lq-t303p-')), 'preferences.json');
  const old = (name: string) => { mkdirSync(join(base, name), { recursive: true }); writeFileSync(join(base, name, 'f.sqlite'), 'customer data'); };
  return { base, scratch, backup, prefs: new AppPreferences(prefsFile), prefsFile, old };
}

describe('start-up sweep of old temp folders runs until it has worked once (#303)', () => {
  it('O1: the first start removes the old folders and records that it is done', () => {
    const { base, backup, prefs, old } = setup();
    old('lq-check-a'); old('lq-restore-b');
    expect(prefs.get().oldTempSwept).toBe(false);
    sweepAtStart(backup, prefs);
    expect([existsSync(join(base, 'lq-check-a')), existsSync(join(base, 'lq-restore-b'))]).toEqual([false, false]);
    expect(prefs.get().oldTempSwept).toBe(true);
  });
  it('O2: later starts do not search the temp folder again, but still empty the backup scratch folder', () => {
    const { base, scratch, backup, prefs, old } = setup();
    sweepAtStart(backup, prefs);
    old('lq-check-late');                                          // appears after the sweep has worked once
    mkdirSync(join(scratch, 'job-crashed'), { recursive: true });  // a crash leftover with customer data (#263)
    sweepAtStart(backup, prefs);
    expect(existsSync(join(base, 'lq-check-late'))).toBe(true);   // not searched for any more
    expect(existsSync(scratch)).toBe(false);                       // still emptied at every start
  });
  it('O3: a sweep that did not finish is not recorded, so the next start looks again', () => {
    const { prefs } = setup();
    const asked: boolean[] = [];
    const unfinished = { sweepScratch: (oldFolders?: boolean) => { asked.push(oldFolders === true); return false; } };
    sweepAtStart(unfinished, prefs); sweepAtStart(unfinished, prefs);
    expect(asked).toEqual([true, true]);
    expect(prefs.get().oldTempSwept).toBe(false);
  });
  it('O4: preferences saved by an older version read as "not done yet"', () => {
    const { prefsFile } = setup();
    writeFileSync(prefsFile, '{"autoUpdate":false,"lastSeenVersion":"0.5.0"}');
    expect(new AppPreferences(prefsFile).get()).toEqual({ autoUpdate: false, lastSeenVersion: '0.5.0', oldTempSwept: false });
  });
  it('O5: the sweep reports "not finished" when the temp folder cannot be listed', () => {
    const notAFolder = join(mkdtempSync(join(tmpdir(), 'lq-t303f-')), 'file');
    writeFileSync(notAFolder, 'x');
    const db = new Database(':memory:'); db.open();
    expect(new BackupService(db, new Logger(null), join(notAFolder, BACKUP_SCRATCH_NAME)).sweepScratch(true)).toBe(false);
  });
});
