// Ticket #299 (the quote half of #282): list reads must not run one quote_item query per quote (N+1). Requirements:
//   Q1  same output: every quote in a list read equals the single read of that quote (get, unchanged), items in position order,
//      for example 10 x R450 = 4500.00 and 2 x R850 = 1700.00; a quote in production keeps its promised date
//   Q2  the number of quote_item reads of search() and forCustomer() does not grow with the number of quotes
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { AppContainer } from '../src/main/AppContainer';
import { QuoteRepository } from '../src/repositories/QuoteRepository';
import { FixedClock, customerInput, productInput } from './helpers';

/** An in-memory app with `n` draft quotes of one customer (10 x R450 and 2 x R850 each); the first quote is in production. */
function appWithQuotes(n: number) {
  const db = new Database(':memory:'); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const c = app.customerService.create(customerInput());
  const belt = app.productService.create(productInput());
  const wallet = app.productService.create(productInput({ name: 'Wallet', defaultUnitPrice: '850.00' }));
  const ids = Array.from({ length: n }, () => app.quoteService.createDraft({
    customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', productionValue: '14', productionUnit: 'days',
    items: [{ productId: belt.id, quantity: '10' }, { productId: wallet.id, quantity: '2' }],
  }).id);
  app.quoteService.issue(ids[0]); app.quoteService.changeStatus(ids[0], 'ACCEPTED'); app.quoteService.changeStatus(ids[0], 'IN_PRODUCTION');
  return { db, ids, customerId: c.id };
}

/** Counts how many times a statement that reads quote_item is run while `fn` runs. */
function itemReads(db: Database, fn: () => void): number {
  const raw = db.raw as unknown as { prepare: (s: string) => Record<string, unknown> };
  const orig = raw.prepare.bind(raw);
  let reads = 0;
  raw.prepare = (sql: string) => {
    const st = orig(sql);
    if (!/FROM\s+quote_item/i.test(sql)) return st;
    return new Proxy(st, { get: (t, k) => (typeof t[k as string] === 'function' ? (...a: unknown[]) => { reads++; return (t[k as string] as (...x: unknown[]) => unknown)(...a); } : t[k as string]) });
  };
  try { fn(); } finally { raw.prepare = orig; }
  return reads;
}

describe('quote list queries (#299)', () => {
  it('Q1: list reads give exactly what the single read gives', () => {
    const { db, ids, customerId } = appWithQuotes(3);
    const repo = new QuoteRepository(db);
    const newestFirst = [...ids].reverse();
    const list = repo.search('');
    expect(list.map(q => q.id)).toEqual(newestFirst);
    expect(list).toEqual(newestFirst.map(id => repo.get(id)));
    expect(repo.forCustomer(customerId)).toEqual(list);
    expect(list[2].items.map(i => [i.position, i.quantity, i.lineTotal])).toEqual([[1, '10', '4500.00'], [2, '2', '1700.00']]);   // positions start at 1 (QuoteService)
    expect(list[2].promisedDate).toBeTruthy();   // the first quote is in production
  });
  it('Q2: reading 12 quotes needs no more quote_item reads than reading 2', () => {
    const small = appWithQuotes(2), big = appWithQuotes(12);
    const count = (a: ReturnType<typeof appWithQuotes>, read: (r: QuoteRepository) => unknown) => itemReads(a.db, () => read(new QuoteRepository(a.db)));
    expect(count(big, r => r.search(''))).toBe(count(small, r => r.search('')));
    expect(count(big, r => r.forCustomer(big.customerId))).toBe(count(small, r => r.forCustomer(small.customerId)));
  });
});
