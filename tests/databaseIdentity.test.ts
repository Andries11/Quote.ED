// Owner decision on #81 item 3 ("yes: a fixed identity mark in the database file, using SQLite's application_id"). Requirements:
//   I1 A new database is stamped with the app's fixed id (0x4C514453, "LQDS") after it is opened.
//   I2 An existing database from before this change (id 0, our tables present) still opens and is stamped; no data is lost.
//   I3 A file stamped with a DIFFERENT id is refused with a clear message and is left untouched (not even switched to WAL).
//   I4 A file with tables that are not ours and no id (another program's database, or one claiming a high version) is refused and left untouched.
//   I5 A completely empty SQLite file is treated as new (it is stamped and migrated).
//   I6 The start-up dialog shows the clear message; restoring a foreign file as a backup is refused and the live data is untouched.
import { describe, it, expect } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { BackupService } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { ForeignDatabaseError } from '../src/domain/errors';
import { AppContainer } from '../src/main/AppContainer';
import { customerInput } from './helpers';
import { startupFailureMessage } from '../src/main/startupMessage';

const APP_ID = 0x4C514453;
const dir = () => mkdtempSync(join(tmpdir(), 'lq-id-'));
const raw = (file: string, f: (d: BetterSqlite3.Database) => void) => { const d = new BetterSqlite3(file); try { f(d); } finally { d.close(); } };
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

describe('database identity (#81)', () => {
  it('I1 a new database gets the fixed id', () => {
    const f = join(dir(), 'a.sqlite'); const db = new Database(f); db.open();
    expect(db.raw.pragma('application_id', { simple: true })).toBe(APP_ID); db.close();
  });
  it('I2 an older database without an id still opens, keeps its data, and is stamped', () => {
    const f = join(dir(), 'a.sqlite'); const first = new Database(f); first.open();
    new AppContainer(first).customerService.create(customerInput({ name: 'Keep Me' }));
    first.raw.pragma('application_id = 0'); first.close();
    const again = new Database(f); again.open();
    expect(again.raw.pragma('application_id', { simple: true })).toBe(APP_ID);
    expect((again.raw.prepare('SELECT name FROM customer').all() as { name: string }[]).map(r => r.name)).toEqual(['Keep Me']); again.close();
  });
  it('I3 a different id is refused and the file is untouched', () => {
    const f = join(dir(), 'other.sqlite'); raw(f, d => { d.exec('CREATE TABLE seller_settings (id INTEGER)'); d.pragma('application_id = 12345'); d.pragma('journal_mode = DELETE'); });
    const before = sha(f);
    expect(() => new Database(f).open()).toThrow(ForeignDatabaseError);
    expect(sha(f)).toBe(before);
    expect(existsSync(`${f}-wal`)).toBe(false);
  });
  it('I4 another program\'s tables with no id are refused and untouched', () => {
    const f = join(dir(), 'foreign.sqlite'); raw(f, d => { d.exec('CREATE TABLE notes (t TEXT)'); d.pragma('user_version = 2'); d.pragma('journal_mode = DELETE'); });
    const before = sha(f);
    expect(() => new Database(f).open()).toThrow(ForeignDatabaseError);
    expect(sha(f)).toBe(before);
  });
  it('I5 an empty SQLite file is new', () => {
    const f = join(dir(), 'empty.sqlite'); raw(f, d => { d.pragma('journal_mode = DELETE'); });
    const db = new Database(f); db.open(); expect(db.raw.pragma('application_id', { simple: true })).toBe(APP_ID); db.close();
  });
  it('I6 the dialog text is clear, and restoring a foreign file leaves the live data alone', async () => {
    expect(startupFailureMessage(new ForeignDatabaseError())).toMatch(/not a Quote.ED database/i);
    const d = dir(); const live = new Database(join(d, 'live.sqlite')); live.open();
    const foreign = join(d, 'foreign.sqlite'); raw(foreign, x => { x.exec('CREATE TABLE seller_settings (id INTEGER)'); x.pragma('application_id = 777'); x.pragma('journal_mode = DELETE'); });
    await expect(new BackupService(live, new Logger(null)).restoreBackup(foreign)).rejects.toThrow();
    expect(live.raw.pragma('application_id', { simple: true })).toBe(APP_ID); live.close();
  });
});
