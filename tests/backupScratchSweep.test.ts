import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BackupService, BACKUP_SCRATCH_NAME } from '../src/infra/BackupService';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';

/** Ticket #263: a copy of customer data left in the temp folder by a crash is removed at the next start-up. */
const root = () => join(mkdtempSync(join(tmpdir(), 'lq-t263-')), BACKUP_SCRATCH_NAME);

describe('#263 backup scratch folder', () => {
  it('a leftover from a simulated crash is removed by the start-up sweep', () => {
    const scratch = root();
    mkdirSync(join(scratch, 'job-crashed'), { recursive: true });
    writeFileSync(join(scratch, 'job-crashed', 'check.sqlite'), 'customer data');
    const db = new Database(':memory:'); db.open();
    new BackupService(db, new Logger(null), scratch).sweepScratch();
    expect(existsSync(scratch)).toBe(false);
  });
  it('a refused backup file leaves nothing behind in the scratch folder', () => {
    const scratch = root();
    const db = new Database(':memory:'); db.open();
    const svc = new BackupService(db, new Logger(null), scratch);
    const bad = join(mkdtempSync(join(tmpdir(), 'lq-t263b-')), 'bad.sqlite');
    writeFileSync(bad, 'not a database');
    expect(() => svc.validateBackup(bad)).toThrow();
    expect(existsSync(scratch) ? readdirSync(scratch) : []).toEqual([]);
  });
  it('refuses a scratch folder with any other name, so a wrong path can never wipe something else', () => {
    const db = new Database(':memory:'); db.open();
    expect(() => new BackupService(db, new Logger(null), join(tmpdir(), 'Documents'))).toThrow();
  });
  it('the sweep also removes old lq-check-* and lq-restore-* folders but nothing else (issue #280)', () => {
    const scratch = root();
    const parent = join(scratch, '..');
    for (const d of ['lq-check-abc', 'lq-restore-xyz', 'lq-checkpoint', 'other-folder']) { mkdirSync(join(parent, d), { recursive: true }); writeFileSync(join(parent, d, 'f.sqlite'), 'customer data'); }
    const db = new Database(':memory:'); db.open();
    new BackupService(db, new Logger(null), scratch).sweepScratch();
    expect(existsSync(join(parent, 'lq-check-abc'))).toBe(false);
    expect(existsSync(join(parent, 'lq-restore-xyz'))).toBe(false);
    expect(existsSync(join(parent, 'lq-checkpoint'))).toBe(true);
    expect(existsSync(join(parent, 'other-folder'))).toBe(true);
  });
});
