// Ticket #178, migration 19 (owner decision, 26 Dec 2026: "add history"). docs/DATABASE-CHANGES.md rules 3 and 6.
//   M1 nothing existing is lost or changed (a version-18 file with R1,000.00 paid on an invoice and a row in every table)
//   M2 the invoice gets a `payments` column that starts as an empty list, and the amount already paid stays R1,000.00
//   M3 a change to the payments alone moves the invoice's sync time (the trigger watches the new column)
//   M4 the safety copy of the version-18 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

const later = () => new Promise(r => setTimeout(r, 5));
const open = (file: string) => { const d = new Database(file); d.open(); return d; };

/** A version-18 file: an accepted 10 x R450 quote, its issued invoice with R1,000.00 paid. */
function v18() {
  const { file } = databaseAtVersion(18);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 18)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const { quote } = acceptedQuote(app);
  const inv = app.invoiceService.convertFromQuote(quote.id);
  app.invoiceService.changeStatus(inv.id, 'ISSUED');
  app.invoiceService.recordPayment(inv.id, '1000.00');
  const before = dumpAll(db); db.close();
  return { file, before, invoiceId: inv.id };
}

describe('migration 19: payments of an invoice (#178)', () => {
  it('M1/M2 nothing is lost; the payments start empty and the amount paid stays', () => {
    const { file, before, invoiceId } = v18();
    const db = open(file);
    const after = dumpAll(db);
    for (const [table, rows] of Object.entries(before)) rows.forEach((row, i) => { for (const [c, v] of Object.entries(row)) expect(after[table][i][c], `${table}.${c}`).toBe(v); });
    const row = db.raw.prepare('SELECT payments, paymentMade, balanceDue FROM invoice WHERE id = ?').get(invoiceId) as { payments: string; paymentMade: string; balanceDue: string };
    expect(row).toEqual({ payments: '[]', paymentMade: '1000.00', balanceDue: '3500.00' });   // R4,500 - R1,000
    db.close();
  });
  it('M3 a change to the payments alone moves the invoice sync time', async () => {
    const { file, invoiceId } = v18();
    const db = open(file);
    const t = () => (db.raw.prepare('SELECT syncUpdatedAt AS t FROM invoice WHERE id = ?').get(invoiceId) as { t: string }).t;
    const t0 = t(); await later();
    db.raw.prepare("UPDATE invoice SET payments = '[{\"id\":\"a\"}]' WHERE id = ?").run(invoiceId);
    expect(t() > t0).toBe(true);
    db.close();
  });
  it('M4 the safety copy is kept', () => {
    const { file } = v18();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v18.bak`)).toBe(true);
  });
});
