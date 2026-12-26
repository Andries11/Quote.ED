import { describe, it, expect, vi, afterEach } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { BackupService, BACKUP_SCRATCH_NAME } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { tempDir } from './helpers';

// Umbrella #509. Requirement (spec §8, "backups are the owner's safety net"; restore docs: nothing may be lost by a failure): choosing an existing backup
// file name in the Save dialog and confirming "replace" must not destroy the old backup if the NEW one cannot be written (disk full, drive removed,
// USB stick pulled out). Found in createBackup(): `if (existsSync(destination)) rmSync(destination)` runs BEFORE the new copy is written, and a half-written
// file is left at the old name when the write fails.
afterEach(() => vi.restoreAllMocks());

describe('a failed backup does not destroy the previous backup of the same name (#509)', () => {
  it('when writing the new backup fails, the old backup file is still there, complete and byte-for-byte unchanged', async () => {
    const dir = tempDir();
    const db = new Database(join(dir, 'live.sqlite')); db.open();
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Original', 'd', 'd')").run();
    const service = new BackupService(db, new Logger(null), join(tempDir(), BACKUP_SCRATCH_NAME));
    const dest = join(tempDir(), 'QuoteED-backup.sqlite');
    await service.createBackup(dest);
    const oldBytes = readFileSync(dest);
    vi.spyOn(db.raw, 'backup').mockImplementation(async (file: string) => { writeFileSync(file, 'half written'); throw new Error('simulated: disk full'); });
    await expect(service.createBackup(dest)).rejects.toThrow();
    expect(existsSync(dest)).toBe(true);
    expect(readFileSync(dest).equals(oldBytes)).toBe(true);
    db.close();
  });
});
