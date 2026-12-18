// Ticket #176 (tester feedback): lists must stay fast as data grows. Requirement: every lookup the app makes by a link column
// (a customer's quotes, a customer's invoices, a quote's items, an invoice's items) is answered from an index, not by reading the whole table.
// The four queries below are the exact ones in QuoteRepository, InvoiceRepository (see their `customerId`, `quoteId`, `invoiceId` lookups).
// Already indexed before this ticket and so not repeated: invoice.sourceQuoteId (UNIQUE) and product_material.productId (UNIQUE with materialId).
import { describe, it, expect } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function planOf(db: Database, sql: string): string {
  return (db.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(1) as { detail: string }[]).map(r => r.detail).join(' | ');
}
const LOOKUPS: [string, string, RegExp][] = [
  ['a customer\'s quotes', 'SELECT * FROM quote WHERE customerId = ? ORDER BY id DESC', /USING INDEX idx_quote_customer/],
  ['a customer\'s invoices', 'SELECT * FROM invoice WHERE customerId = ? ORDER BY id DESC', /USING INDEX idx_invoice_customer/],
  ['a quote\'s items', 'SELECT * FROM quote_item WHERE quoteId = ? ORDER BY position', /USING INDEX idx_quote_item_quote/],
  ['an invoice\'s items', 'SELECT * FROM invoice_item WHERE invoiceId = ? ORDER BY position', /USING INDEX idx_invoice_item_invoice/],
];

describe('every link-column lookup uses an index', () => {
  it.each(LOOKUPS)('%s', (_name, sql, expected) => {
    const db = new Database(':memory:'); db.open();
    expect(planOf(db, sql)).toMatch(expected);
  });
  it('the lookups did NOT use an index in the layout before this change (so the test can fail)', () => {
    const { file } = databaseAtVersion(2);
    const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 2)); old.open();
    for (const [, sql, expected] of LOOKUPS) expect(planOf(old, sql)).not.toMatch(expected);
    old.close();
  });
});

describe('the migration keeps every existing row', () => {
  it('a version-2 database with rows loses nothing', () => {
    const { file } = databaseAtVersion(2);
    const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 2)); old.open();
    old.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('A', 'd', 'd')").run();
    old.raw.prepare("INSERT INTO quote (quoteNumber, customerId, quoteDate, createdAt, updatedAt) VALUES ('Q-1', 1, '2026-03-01', 'd', 'd')").run();
    old.raw.prepare("INSERT INTO quote_item (quoteId, position, productNameSnapshot, quantity, unitPrice, lineTotal) VALUES (1, 1, 'Belt', '2', '450.00', '900.00')").run();
    const before = dumpAll(old); old.close();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    now.close();
  });
});
