// Ticket #175 (tester feedback): the database file must itself refuse a status or discount type the app does not know.
// Requirements, from the ticket:
//   R1 quote.status accepts only DRAFT, ISSUED, ACCEPTED, REJECTED, EXPIRED, IN_PRODUCTION, COMPLETED, INVOICED
//   R2 invoice.status accepts only DRAFT, ISSUED, PAID, PARTIALLY_PAID, OVERDUE, CANCELLED
//   R3 quote.discountType and invoice.discountType accept only NONE, FIXED, PERCENT
//   R4 the migration keeps every existing row (policy 3, docs/DATABASE-CHANGES.md), even a row that already holds an odd value
//   R5 normal use still works: proven by the existing quote, invoice and e2e tests in the full suite, which run on the migrated schema
import { describe, it, expect } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

const QUOTE_STATUSES = ['DRAFT', 'ISSUED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'IN_PRODUCTION', 'COMPLETED', 'INVOICED'];
const INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED'];
const DISCOUNT_TYPES = ['NONE', 'FIXED', 'PERCENT'];

function freshDb(): Database { const db = new Database(':memory:'); db.open(); return db; }
function insertQuote(db: Database, n: number, status: string, discountType = 'NONE'): void {
  db.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, status, discountType, createdAt, updatedAt) VALUES (?, '2026-03-01', ?, ?, 'd', 'd')").run(`Q-${n}`, status, discountType);
}
function insertInvoice(db: Database, n: number, quoteId: number, status: string, discountType = 'NONE'): void {
  db.raw.prepare("INSERT INTO invoice (invoiceNumber, sourceQuoteId, invoiceDate, dueDate, status, discountType, customerSnapshot, sellerSnapshot, createdAt, updatedAt) VALUES (?, ?, '2026-03-01', '2026-03-31', ?, ?, '{}', '{}', 'd', 'd')").run(`I-${n}`, quoteId, status, discountType);
}

describe('R1 quote status', () => {
  it.each(QUOTE_STATUSES)('accepts %s', s => { const db = freshDb(); expect(() => insertQuote(db, 1, s)).not.toThrow(); });
  it('refuses an unknown status on insert', () => { const db = freshDb(); expect(() => insertQuote(db, 1, 'ISUED')).toThrow(/Unknown quote status/); });
  it('refuses an unknown status on update and leaves the row as it was', () => {
    const db = freshDb(); insertQuote(db, 1, 'DRAFT');
    expect(() => db.raw.prepare("UPDATE quote SET status = 'Accepted' WHERE id = 1").run()).toThrow(/Unknown quote status/);
    expect((db.raw.prepare('SELECT status FROM quote WHERE id = 1').get() as { status: string }).status).toBe('DRAFT');
  });
});

describe('R2 invoice status', () => {
  it.each(INVOICE_STATUSES)('accepts %s', s => { const db = freshDb(); insertQuote(db, 1, 'INVOICED'); expect(() => insertInvoice(db, 1, 1, s)).not.toThrow(); });
  it('refuses an unknown status on insert and on update', () => {
    const db = freshDb(); insertQuote(db, 1, 'INVOICED');
    expect(() => insertInvoice(db, 1, 1, 'CANCELED')).toThrow(/Unknown invoice status/);
    insertInvoice(db, 1, 1, 'DRAFT');
    expect(() => db.raw.prepare("UPDATE invoice SET status = 'paid' WHERE id = 1").run()).toThrow(/Unknown invoice status/);
  });
});

describe('R3 discount type', () => {
  it.each(DISCOUNT_TYPES)('accepts %s on a quote and on an invoice', d => {
    const db = freshDb(); expect(() => insertQuote(db, 1, 'INVOICED', d)).not.toThrow(); expect(() => insertInvoice(db, 1, 1, 'DRAFT', d)).not.toThrow();
  });
  it('refuses an unknown discount type on a quote and on an invoice, on insert and on update', () => {
    const db = freshDb();
    expect(() => insertQuote(db, 1, 'DRAFT', 'PERCENTAGE')).toThrow(/Unknown discount type/);
    insertQuote(db, 1, 'INVOICED');
    expect(() => db.raw.prepare("UPDATE quote SET discountType = 'percent' WHERE id = 1").run()).toThrow(/Unknown discount type/);
    expect(() => insertInvoice(db, 1, 1, 'DRAFT', 'AMOUNT')).toThrow(/Unknown discount type/);
    insertInvoice(db, 1, 1, 'DRAFT');
    expect(() => db.raw.prepare("UPDATE invoice SET discountType = 'x' WHERE id = 1").run()).toThrow(/Unknown discount type/);
  });
});

describe('R4 the migration keeps existing data', () => {
  it('a version-1 database with rows (including one with an odd old value) loses nothing', () => {
    const { file } = databaseAtVersion(1);
    const old = new Database(file, undefined, [MIGRATIONS[0]]); old.open();
    insertQuote(old, 1, 'DRAFT'); insertQuote(old, 2, 'INVOICED', 'PERCENT'); insertQuote(old, 3, 'LEGACY_ODD');
    insertInvoice(old, 1, 2, 'PARTIALLY_PAID', 'PERCENT');
    const before = dumpAll(old); old.close();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    now.close();
  });
});
