import type BetterSqlite3 from 'better-sqlite3';

/** How many business records a database file holds. Counts only, never row contents. */
export interface RecordCounts { customers: number; products: number; materials: number; quotes: number; invoices: number }

/**
 * Counts the records a user types in (customers, products, materials, quotes, invoices). Settings and the seeded lists
 * (sequences, production units) are left out, so a database the app has only created reads as empty (ticket #183).
 * These five tables exist from the very first schema (migration 1), so any version's file can be counted.
 * @param conn an open connection, read-only is enough
 * @returns the count per kind of record
 */
export function businessRecordCounts(conn: BetterSqlite3.Database): RecordCounts {
  const count = (table: 'customer' | 'product' | 'material' | 'quote' | 'invoice') => (conn.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { customers: count('customer'), products: count('product'), materials: count('material'), quotes: count('quote'), invoices: count('invoice') };
}
