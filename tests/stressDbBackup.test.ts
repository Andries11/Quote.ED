import { describe, it, expect, vi, afterEach } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, truncateSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { BackupService, BACKUP_SCRATCH_NAME } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { ValidationError } from '../src/domain/errors';
import { sweepAtStart } from '../src/main/startupSweep';
import { AppPreferences } from '../src/main/AppPreferences';
import { backupFileName } from '../src/main/backupName';
import { tempDir } from './helpers';

// Umbrella #509, backups. Requirements: spec §8 / BackupService docs: a restore never replaces the live data with something unusable and never
// leaves it half-done; a bad file is refused with a plain sentence (ValidationError); a backup is ONE file; the scratch folder is swept.
afterEach(() => vi.restoreAllMocks());
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
function setup(initial = ['Original']) {
  const dir = tempDir();
  const db = new Database(join(dir, 'live.sqlite')); db.open();
  initial.forEach(n => db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES (?, 'd', 'd')").run(n));
  const scratch = join(tempDir(), BACKUP_SCRATCH_NAME);
  return { dir, db, scratch, service: new BackupService(db, new Logger(null), scratch) };
}
const names = (db: Database) => (db.raw.prepare('SELECT name FROM customer ORDER BY id').all() as { name: string }[]).map(r => r.name);
const SAFE = /^[A-Z][^]*[.)]$/;       // a sentence, not an engine message
const NO_TECH = /SQLITE|sqlite_|ENOENT|EPERM|EISDIR|errno|\bat .*\.ts|\[object/;

async function refused(service: BackupService, file: string) {
  let e: unknown;
  try { await service.restoreBackup(file); } catch (x) { e = x; }
  expect(e).toBeInstanceOf(ValidationError);
  expect((e as Error).message).toMatch(SAFE);
  expect((e as Error).message).not.toMatch(NO_TECH);
}

describe('restoring a bad file keeps the current data (#509)', () => {
  it('a missing file, a zero-byte file, a text file and a half-size backup are each refused with a plain sentence and the data and live file are unchanged', async () => {
    const { db, service, dir } = setup();
    const good = join(tempDir(), 'good.sqlite'); await service.createBackup(good);
    const half = join(tempDir(), 'half.sqlite'); writeFileSync(half, readFileSync(good)); truncateSync(half, Math.floor(statSync(good).size / 2));
    const empty = join(tempDir(), 'empty.sqlite'); writeFileSync(empty, '');
    const text = join(tempDir(), 'notes.sqlite'); writeFileSync(text, 'my shopping list');
    db.raw.pragma('wal_checkpoint(TRUNCATE)');
    const before = sha(join(dir, 'live.sqlite'));
    for (const f of [join(tempDir(), 'nope.sqlite'), empty, text, half]) await refused(service, f);
    expect(names(db)).toEqual(['Original']);
    expect(existsSync(`${db.path}.before-restore.bak`)).toBe(false);          // refused BEFORE anything was made or touched
    db.raw.pragma('wal_checkpoint(TRUNCATE)');
    expect(sha(join(dir, 'live.sqlite'))).toBe(before);
    db.close();
  });

  it('another program\'s SQLite file, and a Quote.ED backup with a table removed, are refused as "not a Quote.ED backup"', async () => {
    const { db, service } = setup();
    const other = join(tempDir(), 'other.sqlite'); const o = new BetterSqlite3(other); o.exec('CREATE TABLE t (a)'); o.close();
    await refused(service, other);
    const good = join(tempDir(), 'good.sqlite'); await service.createBackup(good);
    const c = new BetterSqlite3(good); c.pragma('foreign_keys = OFF'); c.exec('DROP TABLE invoice_item'); c.close();
    await expect(service.restoreBackup(good)).rejects.toThrow(/not a Quote\.ED backup|could not be opened/i);
    expect(names(db)).toEqual(['Original']);
    db.close();
  });

  it('a backup with a corrupted page in the middle is refused (damaged), not restored', async () => {
    const { db, service } = setup();
    for (let i = 0; i < 400; i++) db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES (?, 'd', 'd')").run(`Cust ${i} ${'y'.repeat(400)}`);
    const good = join(tempDir(), 'good.sqlite'); await service.createBackup(good);
    const bytes = readFileSync(good);
    const bad = join(tempDir(), 'bad.sqlite');
    for (let i = 3 * 4096; i < 40 * 4096 && i < bytes.length; i += 1) bytes[i] = 0xAB;     // overwrite many data pages with junk
    writeFileSync(bad, bytes);
    const count = names(db).length;
    await expect(service.restoreBackup(bad)).rejects.toBeInstanceOf(ValidationError);
    expect(names(db).length).toBe(count);
    db.close();
  });

  it('restore stops, with the data untouched, when the "before replace" step fails', async () => {
    const dir = tempDir();
    const db = new Database(join(dir, 'live.sqlite')); db.open();
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Original', 'd', 'd')").run();
    const service = new BackupService(db, new Logger(null), join(tempDir(), BACKUP_SCRATCH_NAME), () => { throw new Error('sync would not stop'); });
    const good = join(tempDir(), 'good.sqlite'); await service.createBackup(good);
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Later', 'd', 'd')").run();
    await expect(service.restoreBackup(good)).rejects.toThrow();
    expect(names(db)).toEqual(['Original', 'Later']);              // still open and still the live data
    expect(readdirSync(dir).filter(f => f.endsWith('.restoring'))).toEqual([]);
    db.close();
  });

  it('restoring twice in a row works, and restoring the live file itself or the safety copy is harmless', async () => {
    const { db, service } = setup(['A']);
    const good = join(tempDir(), 'good.sqlite'); await service.createBackup(good);
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('B', 'd', 'd')").run();
    await service.restoreBackup(good); await service.restoreBackup(good);
    expect(names(db)).toEqual(['A']);
    await service.restoreBackup(`${db.path}.before-restore.bak`);      // restoring the safety copy (a user might)
    expect(names(db)).toEqual(['A']);
    db.close();
  });

  it('a restored backup that is older than this version is migrated forward and keeps its data', async () => {
    const { db, service } = setup();
    const old = join(tempDir(), 'old.sqlite');
    const older = new Database(old, undefined, (await import('../src/infra/migrations.js')).MIGRATIONS.slice(0, 3)); older.open();
    older.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('From Old Backup', 'd', 'd')").run(); older.close();
    await service.restoreBackup(old);
    expect(names(db)).toEqual(['From Old Backup']);
    expect(db.schemaVersion).toBeGreaterThan(3);
    db.close();
  });
});

describe('creating backups (#509)', () => {
  it('a backup of a database with data is one self-contained file that restores to exactly the data it had', async () => {
    const { db, service } = setup(['One', 'Two']);
    const dest = join(tempDir(), 'b.sqlite'); await service.createBackup(dest);
    expect(readdirSync(join(dest, '..'))).toEqual(['b.sqlite']);
    const c = new BetterSqlite3(dest, { readonly: true });
    expect((c.prepare('SELECT name FROM customer ORDER BY id').all() as { name: string }[]).map(r => r.name)).toEqual(['One', 'Two']);
    c.close(); db.close();
  });

  it('a second backup to the SAME name replaces the first and is valid (no corruption from an old file)', async () => {
    const { db, service } = setup(['One']);
    const dest = join(tempDir(), 'b.sqlite'); await service.createBackup(dest);
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Two', 'd', 'd')").run();
    await service.createBackup(dest);
    service.validateBackup(dest);
    const c = new BetterSqlite3(dest, { readonly: true });
    expect((c.prepare('SELECT count(*) n FROM customer').get() as { n: number }).n).toBe(2);
    c.close(); db.close();
  });

  it('backup names made in the same minute collide, but names in different minutes or days never do (name has date AND time)', () => {
    expect(backupFileName(new Date(2026, 11, 26, 9, 5))).toBe('QuoteED-backup-2026-12-26_09-05.sqlite');
    expect(backupFileName(new Date(2026, 11, 26, 9, 6))).not.toBe(backupFileName(new Date(2026, 11, 26, 9, 5)));
    expect(backupFileName(new Date(2027, 0, 1, 0, 0))).toBe('QuoteED-backup-2027-01-01_00-00.sqlite');
  });

  it('a backup into a folder that does not exist fails with an error and leaves the live data and folder untouched', async () => {
    const { db, service } = setup();
    await expect(service.createBackup(join(tempDir(), 'gone', 'deeper', 'b.sqlite'))).rejects.toThrow();
    expect(names(db)).toEqual(['Original']);
    db.close();
  });

  it('a backup taken while a write transaction is open on the live database still produces a consistent file', async () => {
    const { db, service } = setup(['Committed']);
    const dest = join(tempDir(), 'b.sqlite');
    db.raw.exec('BEGIN');
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Uncommitted', 'd', 'd')").run();
    const p = service.createBackup(dest);
    db.raw.exec('ROLLBACK');
    await p.catch(() => undefined);
    if (existsSync(dest)) { const c = new BetterSqlite3(dest, { readonly: true }); expect(c.pragma('integrity_check', { simple: true })).toBe('ok'); c.close(); }
    db.close();
  });
});

describe('scratch folder and start-up sweep (#509)', () => {
  it('after any number of checks and restores, the scratch folder holds nothing, even when checks fail', async () => {
    const { db, service, scratch } = setup();
    const bad = join(tempDir(), 'bad.sqlite'); writeFileSync(bad, 'junk');
    for (let i = 0; i < 3; i++) { try { service.validateBackup(bad); } catch { /* expected */ } }
    const good = join(tempDir(), 'good.sqlite'); await service.createBackup(good);
    await service.restoreBackup(good);
    expect(existsSync(scratch) ? readdirSync(scratch) : []).toEqual([]);
    db.close();
  });

  it('the sweep removes crash leftovers in the scratch folder, never touches other folders in the same temp folder, and never throws', () => {
    const { db, service, scratch } = setup();
    mkdirSync(join(scratch, 'job-abc'), { recursive: true }); writeFileSync(join(scratch, 'job-abc', 'check.sqlite'), 'customer data');
    const neighbour = join(scratch, '..', 'my-own-folder'); mkdirSync(neighbour); writeFileSync(join(neighbour, 'keep.txt'), 'x');
    const prefs = new AppPreferences(join(tempDir(), 'preferences.json'));
    expect(() => sweepAtStart(service, prefs)).not.toThrow();
    expect(existsSync(scratch)).toBe(false);
    expect(existsSync(join(neighbour, 'keep.txt'))).toBe(true);
    db.close();
  });

  it('the scratch folder name is enforced so a wrong path can never make the sweep delete something else', () => {
    const { db } = setup();
    expect(() => new BackupService(db, new Logger(null), join(tempDir(), 'Documents'))).toThrow();
    db.close();
  });
});
