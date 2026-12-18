// Ticket #282: the finance list must not run one query per invoice (N+1).
//   Q1  same rows, totals and lines as before for several invoices (hand-worked: 2 x R850 cost 200, 3 x R850 cost 200)
//   Q2  the number of invoice_item reads does not grow with the number of invoices
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { AppContainer } from '../src/main/AppContainer';
import { FinanceRepository } from '../src/repositories/FinanceRepository';
import { FixedClock, productInput, customerInput } from './helpers';

/** Builds an in-memory app with `n` issued invoices of 2, 3, 4... wallets (cost 200, price 850). */
function appWithSales(n: number) {
  const db = new Database(':memory:'); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const p = app.productService.create(productInput({ name: 'Wallet', defaultUnitPrice: '0', defaultUnitCost: '200', profit: '650' }));
  for (let i = 0; i < n; i++) {
    const c = app.customerService.create(customerInput({ name: `Cust ${i}` }));
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: String(i + 2) }], productionValue: '14', productionUnit: 'days' });
    app.quoteService.issue(q.id); app.quoteService.changeStatus(q.id, 'ACCEPTED');
    const inv = app.invoiceService.convertFromQuote(q.id);
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
  }
  return db;
}

/** Counts how many times a statement that reads invoice_item is run while `fn` runs. */
function itemReads(db: Database, fn: () => void): number {
  const raw = db.raw as unknown as { prepare: (s: string) => Record<string, unknown> };
  const orig = raw.prepare.bind(raw);
  let reads = 0;
  raw.prepare = (sql: string) => {
    const st = orig(sql);
    if (!/invoice_item/.test(sql)) return st;
    return new Proxy(st, { get: (t, k) => (typeof t[k as string] === 'function' ? (...a: unknown[]) => { reads++; return (t[k as string] as (...x: unknown[]) => unknown)(...a); } : t[k as string]) });
  };
  try { fn(); } finally { raw.prepare = orig; }
  return reads;
}

describe('finance list queries (#282)', () => {
  it('Q1: rows, totals and lines are unchanged for several invoices', () => {
    const db = appWithSales(3);
    const rows = new FinanceRepository(db).sales('', '');
    expect(rows.map(r => r.total)).toEqual(['1700.00', '2550.00', '3400.00']);
    expect(rows.map(r => r.lines)).toEqual([
      [{ quantity: '2', unitCost: '200.00' }], [{ quantity: '3', unitCost: '200.00' }], [{ quantity: '4', unitCost: '200.00' }],
    ]);
  });
  it('Q2: reading 12 invoices needs no more invoice_item reads than reading 2', () => {
    const small = appWithSales(2), big = appWithSales(12);
    const a = itemReads(small, () => new FinanceRepository(small).sales('', ''));
    const b = itemReads(big, () => new FinanceRepository(big).sales('', ''));
    expect(b).toBe(a);
  });
});
