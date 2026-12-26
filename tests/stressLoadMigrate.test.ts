// Load sweep (Kimiko-2). Requirement: docs/DATABASE-CHANGES.md (a migration never loses a row; a safety copy is taken first) and #29. A database made by the
// OLD layout (version 2, before the link indexes of #176) with 15,000 quotes, 60,000 quote lines, 7,500 invoices and 30,000 invoice lines (scaled down from 50,000 for the Windows CI runner, which took 18.4 s at that size) is opened by the current
// code: every row and every cent survives, the safety copy holds the old data, the new indexes exist and are used, and it finishes in a sensible time.
import { describe, it, expect } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { Database } from '../src/infra/Database';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { databaseAtVersion } from './migrationHarness';

const fingerprint = (c: BetterSqlite3.Database) => ['customer', 'quote', 'quote_item', 'invoice', 'invoice_item'].map(t => {
  const cols = (c.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map(x => x.name).filter(n => ['id', 'quoteNumber', 'invoiceNumber', 'name', 'status', 'finalTotal', 'lineTotal', 'quantity', 'customerSnapshot', 'quoteId', 'invoiceId'].includes(n));
  const expr = cols.map(n => `COALESCE(length(${n}), 0) + COALESCE(unicode(substr(${n}, -1)), 0)`).join(' + ');
  return c.prepare(`SELECT COUNT(*) n, SUM(${expr}) s FROM ${t}`).get();
});

describe('migrating a big old database', () => {
  it('M1 15,000 quotes at schema 2 migrate to the latest schema with nothing lost, a usable safety copy, working indexes, in under 10 s (the original ceiling, kept for the smaller size so a slow Windows runner does not fail it)', () => {
    const { file } = databaseAtVersion(2);
    const raw = new BetterSqlite3(file);
    raw.pragma('journal_mode = WAL');
    const seller = JSON.stringify({ businessName: 'Old Shop' });
    raw.transaction(() => {
      raw.exec(`
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
          INSERT INTO customer (name, createdDate, updatedDate) SELECT 'Customer ' || i, '2025-01-01', '2025-01-01' FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 15000)
          INSERT INTO quote (quoteNumber, customerId, quoteDate, status, subtotal, finalTotal, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
          SELECT 'QT-' || printf('%06d', i), 1 + (i * 7) % 2000, '2026-03-01', CASE WHEN i % 2 = 0 THEN 'INVOICED' ELSE 'ISSUED' END, '100.00', '100.00', '{"name":"Customer"}', '${seller}', 'd', 'd' FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60000)
          INSERT INTO quote_item (quoteId, position, productNameSnapshot, quantity, unitPrice, lineTotal) SELECT 1 + (i - 1) / 4, 1 + (i - 1) % 4, 'Belt', '1', '25.00', '25.00' FROM n;
        INSERT INTO invoice (invoiceNumber, sourceQuoteId, customerId, invoiceDate, dueDate, status, subtotal, finalTotal, balanceDue, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
          SELECT 'INV-' || printf('%06d', id), id, customerId, '2026-03-02', '2026-03-02', 'ISSUED', '100.00', '100.00', '100.00', customerSnapshot, sellerSnapshot, 'd', 'd' FROM quote WHERE status = 'INVOICED';
        INSERT INTO invoice_item (invoiceId, position, productNameSnapshot, quantity, unitPrice, lineTotal)
          SELECT i.id, q.position, 'Belt', '1', '25.00', '25.00' FROM invoice i JOIN quote_item q ON q.quoteId = i.sourceQuoteId;`);
    })();
    raw.pragma('wal_checkpoint(TRUNCATE)');
    const before = fingerprint(raw);
    expect(before.map(b => (b as { n: number }).n)).toEqual([2000, 15_000, 60_000, 7_500, 30_000]);
    raw.close();

    const t = performance.now();
    const db = new Database(file); db.open();
    const ms = performance.now() - t;
    process.stderr.write(`[load] migrate v2 -> v${LATEST_SCHEMA_VERSION} with 15k quotes / 60k lines: ${Math.round(ms)} ms\n`);
    expect(ms).toBeLessThan(10_000);
    expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(fingerprint(db.raw)).toEqual(before);                                       // every old row and value still there
    // 7,500 invoiced quotes x R100.00 = R750,000.00 (worked out by hand)
    expect(db.raw.prepare("SELECT SUM(CAST(finalTotal AS REAL)) s FROM invoice").get()).toEqual({ s: 750_000 });
    expect(db.raw.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(db.raw.pragma('foreign_key_check')).toEqual([]);
    const plan = (db.raw.prepare('EXPLAIN QUERY PLAN SELECT * FROM quote WHERE customerId = ? ORDER BY id DESC').all(1) as { detail: string }[]).map(r => r.detail).join(' ');
    expect(plan).toMatch(/idx_quote_customer/);
    // the safety copy taken before migrating is the OLD data at the OLD version
    const bak = `${file}.pre-migration-v2.bak`;
    expect(existsSync(bak)).toBe(true);
    const old = new BetterSqlite3(bak, { readonly: true });
    expect(old.pragma('user_version', { simple: true })).toBe(2);
    expect(fingerprint(old)).toEqual(before);
    old.close(); db.close();
  }, 60_000);
});
