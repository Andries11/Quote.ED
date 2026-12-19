// Ticket #414, migration 17, owner decision in the chat (19 Dec 2026): refresh quietly. New customer details on a quote or invoice
// (customerSnapshot, written by a customer edit, #376) no longer move its sync time, so they can never replace a payment or another change
// made to that document on another PC. docs/DATABASE-CHANGES.md rules 3 and 6.
//   Q1  nothing existing is lost or changed (a version-16 file with a row in every table)
//   Q2  new customer details alone leave the quote's and the invoice's sync time as they were; a real change (R1,000.00 paid on the invoice,
//       a new subject on the quote) still moves it
//   Q3  every quote and invoice column except the id, the sync columns and the customer details is watched, and a time set on purpose (sync
//       copying a record) is still kept: a later migration that adds a quote or invoice column must re-create the trigger, or this fails
//   Q4  the safety copy of the version-16 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

const later = () => new Promise(r => setTimeout(r, 5));

/** A version-16 file with an accepted 10 x R450 quote, its issued invoice, a material recipe, a listed PC and a removed unit. */
function v16() {
  const { file } = databaseAtVersion(16);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 16)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const { quote, product } = acceptedQuote(app);
  const invoice = app.invoiceService.changeStatus(app.invoiceService.convertFromQuote(quote.id).id, 'ISSUED');
  const thread = app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
  app.productService.setMaterials(product.id, [{ materialId: thread.id, quantityRequired: '2' }]);
  app.repositories.sync.register('0123456789abcdef', '', 'Shop PC');
  app.productionUnitService.remove(app.productionUnitService.add('Hours').id);   // leaves a deletion record
  const before = dumpAll(db); db.close();
  return { file, before, quoteId: quote.id, invoiceId: invoice.id };
}
const open = (file: string) => { const d = new Database(file); d.open(); return d; };

describe('migration 17: new customer details on a document are not an edit of it (#414)', () => {
  it('Q1 nothing is lost or changed', () => {
    const { file, before } = v16();
    for (const [table, rows] of Object.entries(before)) expect(rows.length, `${table} needs a row in this test`).toBeGreaterThan(0);
    const db = open(file);
    expect(lostData(before, dumpAll(db))).toEqual([]);
    db.close();
  });

  it('Q2 new customer details alone leave the sync time; a payment or a new subject moves it', async () => {
    const { file, quoteId, invoiceId } = v16();
    const db = open(file);
    const app = new AppContainer(db, undefined, new FixedClock());
    const time = (table: string, id: number) => (db.raw.prepare(`SELECT syncUpdatedAt AS t FROM ${table} WHERE id = ?`).get(id) as { t: string }).t;
    const q0 = time('quote', quoteId), i0 = time('invoice', invoiceId);
    await later();
    app.repositories.quotes.setCustomerSnapshot(quoteId, { ...app.quoteService.get(quoteId).customerSnapshot!, phone: '082 555 0199' });
    app.repositories.invoices.setCustomerSnapshot(invoiceId, { ...app.invoiceService.get(invoiceId).customerSnapshot, phone: '082 555 0199' });
    expect(app.invoiceService.get(invoiceId).customerSnapshot.phone, 'the new details are stored').toBe('082 555 0199');
    expect([time('quote', quoteId), time('invoice', invoiceId)]).toEqual([q0, i0]);
    app.invoiceService.recordPayment(invoiceId, '1000.00');
    db.raw.prepare("UPDATE quote SET subject = 'Two belts' WHERE id = ?").run(quoteId);
    expect(time('invoice', invoiceId) > i0, 'a payment is an edit').toBe(true);
    expect(time('quote', quoteId) > q0, 'a new subject is an edit').toBe(true);
    db.close();
  });

  it('Q3 every column but the id, the sync columns and the customer details is watched', () => {
    const { file } = v16();
    const db = open(file);
    for (const table of ['quote', 'invoice']) {
      const sql = (db.raw.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(`${table}_sync_update`) as { sql: string }).sql;
      const columns = (db.raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name)
        .filter(c => !['id', 'syncId', 'syncUpdatedAt', 'customerSnapshot'].includes(c));
      expect(columns.length).toBeGreaterThan(20);
      for (const c of columns) expect(sql, `${table}.${c}`).toContain(`NEW.${c} IS NOT OLD.${c}`);
      expect(sql).not.toContain('NEW.customerSnapshot');
      expect(sql, 'a time set on purpose is kept').toContain('WHEN NEW.syncUpdatedAt = OLD.syncUpdatedAt AND (');
    }
    db.close();
  });

  it('Q4 the safety copy is kept', () => {
    const { file } = v16();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v16.bak`)).toBe(true);
  });
});
