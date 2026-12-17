// Ticket #180, migration 11: invoices cancelled by an older version kept their balance (the tester's INV-000006 showed R960.00).
// Owner decision on #180: a cancelled invoice owes nothing. docs/DATABASE-CHANGES.md rule 3: the data test lists exactly what changes.
//   M1  the only values that change are the balances of the cancelled invoices; every other row and column is kept
//   M2  cancelled invoices get a balance of 0.00 and keep their total and what was paid; other invoices keep their balance
//   M3  the safety copy of the version-10 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

/**
 * A version-10 database with four 10 x R450 (R4,500.00) invoices, as an older app left them:
 *   1 ISSUED, nothing paid (balance 4500.00)        2 CANCELLED, nothing paid (balance 4500.00)
 *   3 CANCELLED after R1,000.00 paid (balance 3500.00)   4 PARTIALLY_PAID R1,000.00 (balance 3500.00)
 * The older app cancelled by changing only the status, so the cancel is written the same way here.
 */
function old() {
  const { file } = databaseAtVersion(10);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 10)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const ids = [1, 2, 3, 4].map(() => {
    const inv = app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id);
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    return inv.id;
  });
  app.invoiceService.recordPayment(ids[2], '1000');
  app.invoiceService.recordPayment(ids[3], '1000');
  for (const id of [ids[1], ids[2]]) db.raw.prepare("UPDATE invoice SET status = 'CANCELLED' WHERE id = ?").run(id);
  const before = dumpAll(db); db.close();
  return { file, before };
}

describe('migration 11: cancelled invoices owe nothing (#180)', () => {
  it('M1: only the balances of the two cancelled invoices change', () => {
    const { file, before } = old();
    const n = new Database(file); n.open();
    expect(lostData(before, dumpAll(n))).toEqual([
      'invoice row 2 column balanceDue changed or was removed',
      'invoice row 3 column balanceDue changed or was removed',
    ]);
    n.close();
  });
  it('M2: cancelled invoices have a balance of 0.00 and keep their total and payment; the others keep their balance', () => {
    const { file } = old();
    const n = new Database(file); n.open();
    const rows = n.raw.prepare('SELECT status, finalTotal, paymentMade, balanceDue FROM invoice ORDER BY id').all();
    expect(rows).toEqual([
      { status: 'ISSUED', finalTotal: '4500.00', paymentMade: '0.00', balanceDue: '4500.00' },
      { status: 'CANCELLED', finalTotal: '4500.00', paymentMade: '0.00', balanceDue: '0.00' },
      { status: 'CANCELLED', finalTotal: '4500.00', paymentMade: '1000.00', balanceDue: '0.00' },
      { status: 'PARTIALLY_PAID', finalTotal: '4500.00', paymentMade: '1000.00', balanceDue: '3500.00' },
    ]);
    n.close();
  });
  it('M3: the safety copy is kept', () => {
    const { file } = old();
    const n = new Database(file); n.open(); n.close();
    expect(existsSync(`${file}.pre-migration-v10.bak`)).toBe(true);
  });
});
