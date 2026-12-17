// Ticket #255: finance tracker. Requirements (owner, in the ticket):
//   F1  price = cost + profit, both typed as amounts: cost 200 + profit 650 = 850 (the owner's wallet)
//   F2  a product with no cost keeps the price that was typed (existing products)
//   F3  the cost of a line is frozen when the quote is made; later cost changes never change it, and the invoice copies it
//   F4  a sale is an invoice that is issued or paid: drafts and cancelled invoices are not sales
//   F5  10 x R450 with a cost of R200 each: sales 4500.00, cost 2000.00, profit 2500.00
//   F6  a discount lowers the sale: 10% off 4500 = 4050, profit 4050 - 2000 = 2050.00
//   F7  a sale with a line that has no cost counts in total sales but not in total profit, and is flagged
//   F8  the list can be limited to a date range (both days included)
//   F9  cost and profit never reach the printed documents
import { describe, expect, it } from 'vitest';
import { FixedClock, memoryApp, productInput, customerInput } from './helpers';
import { DocumentModelBuilder } from '../src/pdf/DocumentModelBuilder';

const wallet = (over = {}) => productInput({ name: 'Wallet', defaultUnitPrice: '0', defaultUnitCost: '200', profit: '650', ...over });

/** Issues a quote of `qty` of the product, accepts it and turns it into an invoice with the given status. */
function sale(app: ReturnType<typeof memoryApp>, productId: number, qty: string, status: 'DRAFT' | 'ISSUED' | 'PAID' | 'CANCELLED' = 'ISSUED', over: Record<string, unknown> = {}) {
  const c = app.customerService.create(customerInput({ name: `Cust ${Math.random()}` }));
  const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId, quantity: qty }], productionValue: '14', productionUnit: 'days', ...over });
  app.quoteService.issue(q.id); app.quoteService.changeStatus(q.id, 'ACCEPTED');
  const inv = app.invoiceService.convertFromQuote(q.id);
  if (status === 'ISSUED' || status === 'PAID') app.invoiceService.changeStatus(inv.id, 'ISSUED');
  if (status === 'PAID') app.invoiceService.changeStatus(inv.id, 'PAID');
  if (status === 'CANCELLED') app.invoiceService.changeStatus(inv.id, 'CANCELLED');
  return inv;
}

describe('finance tracker (#255)', () => {
  it('F1: price is cost plus profit', () => {
    const app = memoryApp();
    const p = app.productService.create(wallet());
    expect([p.defaultUnitCost, p.defaultUnitPrice]).toEqual(['200.00', '850.00']);
  });
  it('F1: profit must be given when a cost is given, and neither may be negative', () => {
    const app = memoryApp();
    expect(() => app.productService.create(wallet({ profit: '' }))).toThrow(/profit/i);
    expect(() => app.productService.create(wallet({ profit: '-5' }))).toThrow(/profit/i);
    expect(() => app.productService.create(wallet({ defaultUnitCost: '-1' }))).toThrow(/cost/i);
  });
  it('F2: with no cost the typed price is kept', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput({ defaultUnitPrice: '450' }));
    expect([p.defaultUnitCost, p.defaultUnitPrice]).toEqual(['', '450.00']);
  });
  it('F3: the cost on a line is frozen', () => {
    const app = memoryApp();
    const p = app.productService.create(wallet());
    const inv = sale(app, p.id, '1');
    app.productService.update(p.id, wallet({ defaultUnitCost: '300' }) as never);
    expect(app.invoiceService.get(inv.id).items[0].unitCost).toBe('200.00');
  });
  it('F4 and F5: only issued or paid invoices are sales; 10 x R450 at cost R200', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' }));
    sale(app, p.id, '10', 'DRAFT'); sale(app, p.id, '10', 'CANCELLED');
    sale(app, p.id, '10', 'ISSUED'); sale(app, p.id, '10', 'PAID');
    const r = app.financeService.sales();
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ sales: '4500.00', cost: '2000.00', profit: '2500.00', complete: true });
    expect(r.totals).toEqual({ sales: '9000.00', cost: '4000.00', profit: '5000.00', count: 2, missingCost: 0 });
  });
  it('F6: the discount lowers the profit', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' }));
    sale(app, p.id, '10', 'ISSUED', { discountType: 'PERCENT', discountValue: '10' });
    expect(app.financeService.sales().rows[0]).toMatchObject({ sales: '4050.00', profit: '2050.00' });
  });
  it('F7: a line with no cost is flagged and left out of profit', () => {
    const app = memoryApp();
    const withCost = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' }));
    const noCost = app.productService.create(productInput({ name: 'Old item', defaultUnitPrice: '100' }));
    sale(app, withCost.id, '1'); sale(app, noCost.id, '3');
    const r = app.financeService.sales();
    expect(r.totals).toEqual({ sales: '750.00', cost: '200.00', profit: '250.00', count: 2, missingCost: 1 });
    expect(r.rows.map(x => [x.complete, x.profit])).toEqual([[true, '250.00'], [false, '']]);
  });
  it('F8: the date range includes both days', () => {
    const clock = new FixedClock('2026-03-01'); const app = memoryApp(clock);
    const p = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' }));
    for (const d of ['2026-03-01', '2026-03-10', '2026-03-20']) { clock.date = d; sale(app, p.id, '1'); }
    expect(app.financeService.sales('2026-03-10', '2026-03-20').rows.map(r => r.date)).toEqual(['2026-03-10', '2026-03-20']);
    expect(app.financeService.sales('2026-03-11').totals.count).toBe(1);
  });
  it('F9: cost never reaches the printed document', () => {
    const app = memoryApp();
    const p = app.productService.create(wallet());
    const inv = sale(app, p.id, '1');
    const text = JSON.stringify(new DocumentModelBuilder().forInvoice(inv));
    expect(text).not.toMatch(/unitCost|"profit"|200\.00/);
  });
});
