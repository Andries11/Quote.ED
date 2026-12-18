import BetterSqlite3 from 'better-sqlite3';
import { businessRecordCounts, type RecordCounts } from '../repositories/RecordCounts';

/**
 * Counts the business records in a database file without changing it: the file is opened read-only, nothing is migrated and the data file is
 * never written (SQLite may add its usual -wal and -shm helper files beside it, as it does whenever the app runs). Ticket #183.
 * @param file the database file
 * @returns the counts, or null when the file is missing, damaged, locked or not one of ours
 */
export function peekRecordCounts(file: string): RecordCounts | null {
  let conn: BetterSqlite3.Database | null = null;
  try {
    conn = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
    return businessRecordCounts(conn);
  } catch {
    return null;
  } finally {
    try { conn?.close(); } catch { /* already closed */ }
  }
}
