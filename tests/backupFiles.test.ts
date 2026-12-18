import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { BackupService } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { backupFileName } from '../src/main/backupName';
import { tempDir } from './helpers';

// Ticket #58 (owner screenshot): ONE backup left three files: .sqlite, .sqlite-shm, .sqlite-wal.
// Requirement: a backup is a single self-contained file, and its name says when it was made (local date AND time).
function liveDb() {
  const dir = tempDir();
  const db = new Database(join(dir, 'live.sqlite')); db.open();
  db.raw.prepare("INSERT INTO customer (name, billingAddress, shippingAddress, createdDate, updatedDate) VALUES ('A', '', '', 'x', 'x')").run();
  return { dir, db, service: new BackupService(db, new Logger(null)) };
}

describe('backup files (#58)', () => {
  it('creating AND checking a backup leaves exactly one file in the backups folder', async () => {
    const { db, service } = liveDb();
    const backups = tempDir();
    const file = join(backups, 'backup.sqlite');
    await service.createBackup(file);
    service.validateBackup(file);
    expect(readdirSync(backups)).toEqual(['backup.sqlite']);
    db.close();
  });

  it('checking a backup made by an OLDER version (database in WAL mode) also leaves no extra files', async () => {
    const { db, service } = liveDb();
    const backups = tempDir();
    const file = join(backups, 'old.sqlite');
    await db.raw.backup(file); // exactly what older versions wrote: a plain copy that keeps the WAL setting
    service.validateBackup(file);
    expect(readdirSync(backups)).toEqual(['old.sqlite']);
    db.close();
  });

  it('a backup is complete on its own: it can be restored without any helper files', async () => {
    const { db, service } = liveDb();
    const file = join(tempDir(), 'one.sqlite');
    await service.createBackup(file);
    const copy = join(tempDir(), 'copied-alone.sqlite');
    await import('node:fs').then(fs => fs.copyFileSync(file, copy)); // only the one file is copied, as the owner would
    expect(() => service.validateBackup(copy)).not.toThrow();
    db.close();
  });
});

// Ticket #369 (owner: "keep old backup names working"): backups made before the rename are called LeatherQuoting-backup-*.sqlite. The restore
// check looks at what is INSIDE a file, never at its name, so such a file must still be accepted.
describe('old backup file names still restore (#369)', () => {
  it('a backup named LeatherQuoting-backup-2026-11-28_21-47.sqlite passes the restore check', async () => {
    const { db, service } = liveDb();
    const file = join(tempDir(), 'LeatherQuoting-backup-2026-11-28_21-47.sqlite');
    await service.createBackup(file);
    expect(() => service.validateBackup(file)).not.toThrow();
    db.close();
  });
});

describe('backup file name (#58)', () => {
  it('has the app name, the LOCAL date and the LOCAL time to the minute', () => {
    expect(backupFileName(new Date(2026, 10, 28, 21, 47, 5))).toBe('QuoteED-backup-2026-11-28_21-47.sqlite');
  });
  it('pads single digits', () => {
    expect(backupFileName(new Date(2026, 0, 5, 7, 3))).toBe('QuoteED-backup-2026-01-05_07-03.sqlite');
  });
  it('two backups a minute apart get different names (the old date-only name collided)', () => {
    expect(backupFileName(new Date(2026, 10, 28, 21, 47))).not.toBe(backupFileName(new Date(2026, 10, 28, 21, 48)));
  });
  it('just after midnight local time is still that local day (the old UTC date gave the previous day in UTC+2)', () => {
    expect(backupFileName(new Date(2026, 10, 28, 0, 30))).toContain('2026-11-28_00-30');
  });
});
