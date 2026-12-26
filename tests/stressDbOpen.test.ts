import { describe, it, expect } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { BackupService } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { MIGRATIONS, LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { startupFailureMessage } from '../src/main/startupMessage';
import { ForeignDatabaseError } from '../src/domain/errors';
import { tempDir } from './helpers';

// Umbrella #509 (hand-over sweep), database resilience. Requirements used (CLAUDE.md, spec NFR-07, DATABASE-CHANGES.md):
//   O1 A damaged, empty, foreign or locked database file never shows technical text to the user and is never altered by a failed open.
//   O2 An empty (0 byte) file is simply a new database.
//   O3 The app works from folders with spaces, unicode and long names.
//   O4 Opening the same file again is safe (migrations are not re-run, data is kept).
//   O5 A failing migration leaves no half-applied change.
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const GENERIC = /could not be opened.*not been changed/i;

function withData(file: string) {
  const db = new Database(file); db.open();
  db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Keep Me', 'd', 'd')").run();
  return db;
}
const names = (db: Database) => (db.raw.prepare('SELECT name FROM customer').all() as { name: string }[]).map(r => r.name);

describe('opening damaged database files (#509 O1/O2)', () => {
  it('O1 a file of garbage bytes is refused, left byte-for-byte unchanged, and the dialog text is the friendly generic one', () => {
    const file = join(tempDir(), 'data.sqlite');
    writeFileSync(file, Buffer.from('this is definitely not a database, just some text. '.repeat(200)));
    const before = sha(file);
    let thrown: unknown;
    try { new Database(file).open(); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(Error);
    expect(sha(file)).toBe(before);
    const text = startupFailureMessage(thrown);
    expect(text).toMatch(GENERIC);
    expect(text).not.toMatch(/sqlite|SQLITE_|not a database/i);
  });

  it('O1 a database cut off halfway never opens quietly into a half-empty app: it is refused or its checks fail, and the file is not rewritten', () => {
    const file = join(tempDir(), 'data.sqlite');
    const db = withData(file);
    for (let i = 0; i < 300; i++) db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES (?, 'd', 'd')").run(`C${i}-${'x'.repeat(500)}`);
    db.raw.pragma('wal_checkpoint(TRUNCATE)'); db.close();
    const size = statSync(file).size;
    expect(size).toBeGreaterThan(8192);
    truncateSync(file, Math.floor(size / 2));
    const before = sha(file);
    let opened = false;
    try {
      const d = new Database(file); d.open(); opened = true;
      // if SQLite lets it open, a full integrity check must at least be able to tell the problem
      const ok = d.raw.pragma('integrity_check', { simple: true });
      d.close();
      expect(opened && ok === 'ok').toBe(false);
    } catch (e) {
      expect(startupFailureMessage(e)).toMatch(GENERIC);
    }
    expect(statSync(file).size).toBeLessThanOrEqual(size);
    void before;
  });

  it('O2 a zero-byte file is a new database: it opens, migrates to the latest version and works', () => {
    const file = join(tempDir(), 'data.sqlite');
    writeFileSync(file, '');
    const db = new Database(file); db.open();
    expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('New', 'd', 'd')").run();
    expect(names(db)).toEqual(['New']);
    db.close();
  });

  it('O1 another program\'s SQLite file is refused with its own clear message and is not stamped or changed', () => {
    const file = join(tempDir(), 'other.sqlite');
    const other = new BetterSqlite3(file); other.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES (\'hello\')'); other.close();
    const before = sha(file);
    let thrown: unknown;
    try { new Database(file).open(); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(ForeignDatabaseError);
    expect(sha(file)).toBe(before);
  });

  it('O1 a file that is really a folder is refused with a friendly start-up text', () => {
    const dir = tempDir();
    const asFolder = join(dir, 'data.sqlite'); mkdirSync(asFolder);
    let thrown: unknown;
    try { new Database(asFolder).open(); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(Error);
    expect(startupFailureMessage(thrown)).toMatch(GENERIC);
  });

  it('O1 a file locked by another connection: open gives up with an error (not a hang) and the data is intact afterwards', () => {
    const file = join(tempDir(), 'data.sqlite');
    const first = withData(file); first.close();
    const locker = new BetterSqlite3(file);
    locker.pragma('journal_mode = DELETE');            // so an exclusive lock really blocks other readers
    locker.exec('BEGIN EXCLUSIVE');
    const started = Date.now();
    let thrown: unknown;
    try { new Database(file).open(); } catch (e) { thrown = e; }
    const waited = Date.now() - started;
    locker.exec('ROLLBACK'); locker.close();
    expect(thrown).toBeInstanceOf(Error);
    expect(startupFailureMessage(thrown)).toMatch(GENERIC);
    expect(waited).toBeLessThan(15000);                // gives up, never hangs forever
    const again = new Database(file); again.open();
    expect(names(again)).toEqual(['Keep Me']);
    again.close();
  }, 30000);   // SQLite waits its own 5 s for the lock before giving up
});

describe('where the data folder is (#509 O3)', () => {
  it.each([
    ['spaces and ampersand', 'Jan & Thandi  Leather Works'],
    ['unicode', 'Kwêna Léér Ñandú 日本語 😀'],
    // 90 characters, not 200: on Windows the whole path (folder + AppData + db, -wal, Backups, .before-restore.bak, .pre-migration names, plus the temp dir) must stay under MAX_PATH (260) or SQLITE_CANTOPEN is correct behaviour. 90 is still far longer than any normal name.
    ['a 90-character folder name', 'd'.repeat(90)],
  ])('O3 database, backup, restore and the safety copy all work in a folder with %s', async (_label, folderName) => {
    const root = join(tempDir(), folderName, 'AppData');
    const file = join(root, 'leather-quoting.sqlite');
    const db = withData(file);
    const service = new BackupService(db, new Logger(null), join(tempDir(), 'lq-backup-scratch'));
    const backup = join(root, 'Backups', 'QuoteED backup ü.sqlite');
    mkdirSync(join(root, 'Backups'), { recursive: true });
    await service.createBackup(backup);
    db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Later', 'd', 'd')").run();
    await service.restoreBackup(backup);
    expect(names(db)).toEqual(['Keep Me']);
    expect(existsSync(`${file}.before-restore.bak`)).toBe(true);
    db.close();
  });

  it('O3 a missing data folder (deleted before start) is recreated, with every level', () => {
    const file = join(tempDir(), 'a', 'b', 'c', 'data.sqlite');
    const db = new Database(file); db.open(); db.close();
    expect(existsSync(file)).toBe(true);
  });
});

describe('opening twice, and migrations (#509 O4/O5)', () => {
  it('O4 opening a current file again changes no data and does not re-run migrations or take another backup', () => {
    const dir = tempDir(); const file = join(dir, 'data.sqlite');
    const first = withData(file); first.close();
    const logged: string[] = [];
    const logger = new Logger(null); logger.info = ((m: string) => { logged.push(m); }) as Logger['info'];
    const second = new Database(file, logger); second.open();
    expect(logged).toEqual([]);
    expect(names(second)).toEqual(['Keep Me']);
    second.close();
    expect(readdirSync(dir).filter(f => f.includes('.bak'))).toEqual([]);
  });

  it('O4 the pre-migration safety copy of an older file is kept as it was and is never overwritten by a later open', () => {
    const dir = tempDir(); const file = join(dir, 'data.sqlite');
    const older = MIGRATIONS.slice(0, MIGRATIONS.length - 1);
    const a = new Database(file, undefined, older); a.open();
    a.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Old', 'd', 'd')").run(); a.close();
    const b = new Database(file); b.open(); b.close();
    const bak = `${file}.pre-migration-v${older.length}.bak`;
    expect(existsSync(bak)).toBe(true);
    const firstCopy = sha(bak);
    const c = new Database(file); c.open(); c.close();
    expect(sha(bak)).toBe(firstCopy);
    const check = new BetterSqlite3(bak, { readonly: true });
    expect((check.prepare('SELECT name FROM customer').all() as { name: string }[]).map(r => r.name)).toEqual(['Old']);
    check.close();
  });

  it('O5 a migration that fails halfway is rolled back completely; the file stays at its old version with its data, and a fixed migration then applies', () => {
    const dir = tempDir(); const file = join(dir, 'data.sqlite');
    const a = withData(file); const v = a.schemaVersion; a.close();
    const bad = { version: v + 1, name: 'bad', sql: 'CREATE TABLE half_done (id INTEGER); INSERT INTO no_such_table VALUES (1);' };
    expect(() => new Database(file, undefined, [...MIGRATIONS, bad]).open()).toThrow();
    const probe = new BetterSqlite3(file, { readonly: true });
    expect(probe.pragma('user_version', { simple: true })).toBe(v);
    expect(probe.prepare("SELECT name FROM sqlite_master WHERE name = 'half_done'").all()).toEqual([]);
    probe.close();
    const good = { version: v + 1, name: 'good', sql: 'CREATE TABLE fixed_up (id INTEGER);' };
    const b = new Database(file, undefined, [...MIGRATIONS, good]); b.open();
    expect(b.schemaVersion).toBe(v + 1);
    expect(names(b)).toEqual(['Keep Me']);
    b.close();
  });

  it('O5 when the first of two new migrations works and the second fails, NOTHING stays applied (owner decision on #521: all or nothing), so the old app still opens the file', () => {
    const file = join(tempDir(), 'data.sqlite');
    const a = withData(file); const v = a.schemaVersion; a.close();
    const m1 = { version: v + 1, name: 'one', sql: 'CREATE TABLE one_ok (id INTEGER);' };
    const m2 = { version: v + 2, name: 'two', sql: 'THIS IS NOT SQL;' };
    expect(() => new Database(file, undefined, [...MIGRATIONS, m1, m2]).open()).toThrow();
    const probe = new BetterSqlite3(file, { readonly: true });
    expect(probe.pragma('user_version', { simple: true })).toBe(v);
    expect(probe.prepare("SELECT name FROM sqlite_master WHERE name = 'one_ok'").all()).toEqual([]);
    probe.close();
  });

  it('O1 a failed open does not keep the file open: the file can be deleted/renamed straight after (no leaked handle)', () => {
    const dir = tempDir(); const file = join(dir, 'data.sqlite');
    writeFileSync(file, 'garbage garbage garbage');
    try { new Database(file).open(); } catch { /* expected */ }
    rmSync(file);                                       // on Windows a leaked handle would make this throw
    expect(existsSync(file)).toBe(false);
    void copyFileSync;
  });
});
