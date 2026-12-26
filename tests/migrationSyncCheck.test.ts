// Ticket #513, migration 18: a local-only table that flags an invoice whose amount paid sync replaced with a lower one.
// docs/DATABASE-CHANGES.md rules 3 and 6.
//   H1  nothing existing is lost or changed
//   H2  the table starts empty, takes one flag per invoice, and is not a synced table (no sync columns)
//   H3  the safety copy of the version-17 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

/** A version-17 file with an accepted quote and an invoice of R4,500.00 with R1,000.00 paid. */
function v17() {
  const { file } = databaseAtVersion(17);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 17)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const q = acceptedQuote(app).quote;   // the version-17 layout has no flag table, so the invoice row is written directly
  const id = Number(db.raw.prepare(`INSERT INTO invoice (invoiceNumber, sourceQuoteId, invoiceDate, dueDate, status, subtotal, finalTotal, paymentMade, balanceDue, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
    VALUES ('INV-000001', ?, '2026-12-01', '2026-12-01', 'PARTIALLY_PAID', '4500.00', '4500.00', '1000.00', '3500.00', '{}', '{}', 'x', 'x')`).run(q.id).lastInsertRowid);
  const before = dumpAll(db); db.close();
  return { file, before, id };
}
const open = (file: string) => { const d = new Database(file); d.open(); return d; };

describe('migration 18: invoice payment check flag (#513)', () => {
  it('H1 nothing is lost or changed', () => {
    const { file, before } = v17();
    const db = open(file);
    expect(lostData(before, dumpAll(db))).toEqual([]);
    expect(db.raw.prepare('SELECT paymentMade FROM invoice').get()).toEqual({ paymentMade: '1000.00' });
    db.close();
  });
  it('H2 starts empty, one flag per invoice, no sync columns', () => {
    const { file, id } = v17();
    const db = open(file);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM invoice_sync_check').get()).toEqual({ n: 0 });
    const add = () => db.raw.prepare("INSERT INTO invoice_sync_check (invoiceId, keptPaid, replacedPaid, flaggedAt) VALUES (?, '500.00', '1000.00', 'x')").run(id);
    add();
    expect(add).toThrow(/UNIQUE|PRIMARY/);
    const cols = (db.raw.prepare('PRAGMA table_info(invoice_sync_check)').all() as { name: string }[]).map(c => c.name);
    expect(cols).toEqual(['invoiceId', 'keptPaid', 'replacedPaid', 'flaggedAt']);
    db.close();
  });
  it('H3 the safety copy is kept', () => {
    const { file } = v17();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v17.bak`)).toBe(true);
  });
});
