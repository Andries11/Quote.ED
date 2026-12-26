import type BetterSqlite3 from 'better-sqlite3';
import { Database } from '../infra/Database';

/** Gives repositories access to the live connection and shared helpers. SQL lives only in this layer. */
export abstract class BaseRepository {
  constructor(protected readonly database: Database) {}
  protected get db(): BetterSqlite3.Database { return this.database.raw; }
  protected now(): string { return new Date().toISOString(); }
  /** Escapes LIKE wildcards in user search text. */
  protected like(text: string | null | undefined): string { return `%${(text ?? '').trim().replace(/[\\%_]/g, m => '\\' + m)}%`; }
}
