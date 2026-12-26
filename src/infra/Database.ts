import BetterSqlite3 from 'better-sqlite3';
import { closeSync, copyFileSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { Logger } from './Logger';
import { ForeignDatabaseError, NewerDatabaseError } from '../domain/errors';
import { MIGRATIONS, Migration } from './migrations';

/** SQLite `application_id` that marks a file as ours ("LQDS"). Not a schema change: it lives in the file header (#81). */
export const APPLICATION_ID = 0x4C514453;

/**
 * Owns the single embedded SQLite connection. Repositories ask for `raw` on every call,
 * so the connection can be closed and reopened by restore without stale references.
 */
export class Database {
  private conn: BetterSqlite3.Database | null = null;

  /**
   * @param filePath the database file, or ":memory:" for tests
   * @param logger where migrations are logged
   * @param migrations the migrations to apply (default: the real ones)
   */
  constructor(
    private readonly filePath: string,
    private readonly logger: Logger = new Logger(null),
    private readonly migrations: Migration[] = MIGRATIONS,
  ) {}

  /**
   * @returns the database file path
   */
  get path(): string { return this.filePath; }

  /**
   * The live connection; repositories ask for it on every call so a restore can close and reopen it.
   * @returns the open connection
   * @throws Error when the database is not open
   */
  get raw(): BetterSqlite3.Database {
    if (!this.conn) throw new Error('Database is not open');
    return this.conn;
  }

  /** Opens the file, takes a pre-migration backup if the schema is out of date, then migrates. */
  open(): void {
    if (this.filePath !== ':memory:') mkdirSync(dirname(this.filePath), { recursive: true });
    this.conn = new BetterSqlite3(this.filePath);
    try {
      this.openChecked();
    } catch (e) {
      // A damaged, foreign, newer or locked file must not keep the connection (and on Windows the file lock) alive.
      try { this.conn?.close(); } catch { /* already closed or unusable */ }
      this.conn = null;
      throw e;
    }
  }

  /**
   * The checks and setup of {@link open}, run on the connection that was just made (the caller closes it when this throws).
   */
  private openChecked(): void {
    const conn = this.conn!;
    // Identity first (#81): another program's file, even one claiming a high version, is "not ours", not "newer".
    this.requireOurs();
    // Refuse a file saved by a NEWER app BEFORE any setting is changed or anything is migrated, so it stays untouched (#29).
    const found = conn.pragma('user_version', { simple: true }) as number;
    const supported = Math.max(0, ...this.migrations.map(m => m.version));
    if (found > supported) { conn.close(); this.conn = null; throw new NewerDatabaseError(found, supported); }
    conn.pragma('journal_mode = WAL');
    conn.pragma('synchronous = FULL');   // WAL's default (NORMAL) can lose the last saved quotes and payments in a power cut (#518)
    conn.pragma('foreign_keys = ON');
    this.migrate();
    conn.pragma(`application_id = ${APPLICATION_ID}`);        // stamp new and older files (id 0) so they are recognised from now on
  }

  /**
   * Refuses a file that is not ours BEFORE anything is changed (#81): a different application_id, or tables but no id and none of our core tables.
   * An empty file (no tables) is a new database. A file from before the identity mark (id 0) that has our core table is an older install and is accepted.
   * @throws ForeignDatabaseError when the file is another program's
   */
  private requireOurs(): void {
    const conn = this.conn!;
    const id = conn.pragma('application_id', { simple: true }) as number;
    const tables = (conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(t => t.name);
    const foreign = id !== 0 ? id !== APPLICATION_ID : tables.length > 0 && !tables.includes('seller_settings');
    if (foreign) { conn.close(); this.conn = null; throw new ForeignDatabaseError(); }
  }

  /**
   * Closes the connection (a no-op when it is already closed).
   */
  close(): void {
    this.conn?.close();
    this.conn = null;
  }

  /**
   * @returns the schema version stored in the file (`user_version`)
   */
  get schemaVersion(): number { return this.raw.pragma('user_version', { simple: true }) as number; }

  /**
   * Runs `fn` in a transaction; any throw rolls everything back (NFR-07).
   * @param fn the work to do; its return value is passed on
   * @returns whatever `fn` returned
   */
  transaction<T>(fn: () => T): T { return this.raw.transaction(fn)(); }

  /**
   * Applies the migrations newer than the file's version, all in one transaction (all or nothing), after taking the pre-migration safety copy.
   */
  private migrate(): void {
    const current = this.schemaVersion;
    const pending = this.migrations.filter(m => m.version > current);
    if (pending.length === 0) return;
    if (current > 0 && this.filePath !== ':memory:') this.backupBeforeMigration(current);
    // All pending migrations in ONE transaction (#521): if a later one fails, every earlier one is undone too, so the file stays exactly as the
    // previous app version knew it and can still be opened by it.
    this.transaction(() => {
      for (const m of pending) {
        this.raw.exec(m.sql);
        this.raw.pragma(`user_version = ${m.version}`);
      }
    });
    for (const m of pending) this.logger.info('migration applied', { version: m.version, name: m.name });
  }

  /**
   * Copies the database file before it is migrated (kept as `<db>.pre-migration-v<N>.bak`).
   * @param fromVersion the schema version being migrated from
   */
  private backupBeforeMigration(fromVersion: number): void {
    this.raw.pragma('wal_checkpoint(TRUNCATE)');
    const target = `${this.filePath}.pre-migration-v${fromVersion}.bak`;
    // Always a fresh copy of the data about to be migrated (#520): a copy left by a power cut may be half written, and one from an earlier upgrade may be
    // stale (an older backup was restored since). It is written under a temporary name, flushed to disk, then renamed over the old copy, so a good
    // copy is never replaced by a partial one.
    const temp = `${target}.writing`;
    rmSync(temp, { force: true });
    copyFileSync(this.filePath, temp);
    const fd = openSync(temp, 'r+');
    try { fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temp, target);
  }
}
