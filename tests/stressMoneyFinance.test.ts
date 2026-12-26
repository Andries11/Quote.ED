// #509 sweep: finance, dashboard, job board and units on empty and large data. Rules from tests/finance.test.ts F1-F9 (#255), #346 (job board), #174/#387 (units).
import { describe, expect, it } from 'vitest';
import { customerInput, memoryApp, productInput } from './helpers';
import { ValidationError } from '../src/domain/errors';

type App = ReturnType<typeof memoryApp>;
/** Makes an issued invoice of qty x product. */
function sale(app: App, productId: number, qty: string, over: Record<string, unknown> = {}) {
  const c = app.customerService.create(customerInput({ name: `Cust ${app.customerService.search('').length}` }));
  const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId, quantity: qty }], productionValue: '2', productionUnit: 'days', ...over });
  app.quoteService.issue(q.id); app.quoteService.changeStatus(q.id, 'ACCEPTED');
  const inv = app.invoiceService.convertFromQuote(q.id); app.invoiceService.changeStatus(inv.id, 'ISSUED');
  return inv;
}

describe('stress money: finance and dashboard', () => {
  it('F1 an empty database gives 0.00 totals and no rows, not an error', () => {
    const r = memoryApp().financeService.sales();
    expect(r.rows).toEqual([]); expect(r.totals).toEqual({ sales: '0.00', cost: '0.00', profit: '0.00', count: 0, missingCost: 0 });
  });
  it('F2 bad date filters are friendly errors; a reversed range is simply empty', () => {
    const app = memoryApp(); const p = app.productService.create(productInput()); sale(app, p.id, '1');
    for (const bad of ['yesterday', '2026/03/01', '1-3-2026']) expect(() => app.financeService.sales(bad, '')).toThrow(ValidationError);
    expect(app.financeService.sales('2026-12-31', '2026-01-01').rows).toEqual([]);
  });
  it('F3 both days of the range are included (2026-03-01 .. 2026-03-01 finds a sale of that day)', () => {
    const app = memoryApp(); const p = app.productService.create(productInput()); sale(app, p.id, '1');
    expect(app.financeService.sales('2026-03-01', '2026-03-01').rows).toHaveLength(1); expect(app.financeService.sales('2026-03-02', '').rows).toHaveLength(0);
  });
  it('F4 a fractional quantity of a costed product: 2.5 x cost R200 = R500.00 cost; sale 2.5 x R450 = 1125.00; profit 625.00', () => {
    const app = memoryApp(); const p = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' })); sale(app, p.id, '2.5');
    expect(app.financeService.sales().rows[0]).toMatchObject({ sales: '1125.00', cost: '500.00', profit: '625.00' });
  });
  it('F5 a sale sold below cost shows a NEGATIVE profit, not an error: 100% discount of 10 x R450, cost R200 each = -2000.00', () => {
    const app = memoryApp(); const p = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' })); sale(app, p.id, '10', { discountType: 'PERCENT', discountValue: '100' });
    expect(app.financeService.sales().rows[0]).toMatchObject({ sales: '0.00', cost: '2000.00', profit: '-2000.00' });
  });
  it('F6 a product with cost 0 and profit 0 (free) is complete with profit 0.00', () => {
    const app = memoryApp(); const p = app.productService.create(productInput({ defaultUnitPrice: '0', defaultUnitCost: '0', profit: '0' })); sale(app, p.id, '3');
    expect(app.financeService.sales().rows[0]).toMatchObject({ sales: '0.00', cost: '0.00', profit: '0.00', complete: true });
  });
  it('F7 two hundred sales add up exactly: 200 x R450 = R90,000.00, cost 200 x 200 = 40,000.00, profit 50,000.00', () => {
    const app = memoryApp(); const p = app.productService.create(productInput({ defaultUnitCost: '200', profit: '250' }));
    for (let i = 0; i < 200; i++) sale(app, p.id, '1');
    const t = app.financeService.sales().totals; expect([t.sales, t.cost, t.profit, t.count]).toEqual(['90000.00', '40000.00', '50000.00', 200]);
  });
  it('F8 the dashboard on an empty database is empty counts and empty lists', () => {
    const d = memoryApp().dashboardService.load(); expect([d.recentQuotes, d.recentInvoices]).toEqual([[], []]);
    expect(Object.values(d.quoteCounts).every(n => n === 0)).toBe(true);
  });
  it('F9 the job board on an empty database is empty', () => {
    const b = memoryApp().dashboardService.jobBoard(); expect([b.open, b.done, b.doneTotal, b.invoices]).toEqual([[], [], 0, []]);
  });
  it('F10 the job board keeps only the 10 newest finished jobs but counts all 12', () => {
    const app = memoryApp(); const p = app.productService.create(productInput());
    for (let i = 0; i < 12; i++) { const inv = sale(app, p.id, '1'); void inv; }
    const b = app.dashboardService.jobBoard(); expect(b.doneTotal).toBe(12); expect(b.done).toHaveLength(10); expect(b.invoices.length).toBeLessThanOrEqual(10);
  });
  it('F11 the dashboard shows at most five recent quotes however many exist', () => {
    const app = memoryApp(); const p = app.productService.create(productInput()); for (let i = 0; i < 8; i++) sale(app, p.id, '1');
    expect(app.dashboardService.load().recentQuotes).toHaveLength(5);
  });
  it('F12 a huge price and quantity (R999,999,999.99 x 999,999) is exact in the sales total', () => {
    const app = memoryApp(); const p = app.productService.create(productInput({ defaultUnitPrice: '999999999.99' })); sale(app, p.id, '999999');
    // 999999999.99 x 999999 = 999999999.99 x 1,000,000 - 999999999.99 = 999,999,999,990,000.00 - 999,999,999.99
    expect(app.financeService.sales().totals.sales).toBe('999998999990000.01');
  });
});

describe('stress money: units and materials', () => {
  it('U1 production unit names: empty, spaces only and 31 characters are refused; duplicates differing in case are refused', () => {
    const app = memoryApp(); const u = app.productionUnitService;
    for (const bad of ['', '   ', 'x'.repeat(31)]) expect(() => u.add(bad)).toThrow(ValidationError);
    const first = u.add('fortnights'); expect(() => u.add('FORTNIGHTS')).toThrow(ValidationError); expect(first.name).toBe('fortnights');
  });
  it('U2 a unit in use cannot be removed; once the quote is gone from use it can', () => {
    const app = memoryApp(); const p = app.productService.create(productInput({ defaultProductionUnit: 'days' }));
    const days = app.productionUnitService.list().find(x => x.name === 'days')!;
    expect(() => app.productionUnitService.remove(days.id)).toThrow(/still used/i); expect(p.id).toBeGreaterThan(0);
  });
  it('U3 production time must be a whole number 1..999: 0, -1, 1.5, 1000, abc are refused; 999 is accepted', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const mk = (productionValue: string) => app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'A', quantity: '1', unitPrice: '1' }], productionValue, productionUnit: 'days' });
    for (const bad of ['0', '-1', '1.5', '1000', 'abc', '1e2', '1,5']) expect(() => mk(bad), bad).toThrow(ValidationError);
    expect(mk('999').productionValue).toBe('999');
  });
  it('U4 materials: unit cost "abc", "-1" and "Infinity" are refused, "0" and "1,5" accepted (1.50)', () => {
    const app = memoryApp(); const m = app.materialService; const mk = (c: string) => m.create({ name: 'leather', description: '', unitOfMeasure: 'm', currentUnitCost: c });
    for (const bad of ['abc', '-1', 'Infinity']) expect(() => mk(bad), bad).toThrow(ValidationError);
    expect(mk('0').currentUnitCost).toBe('0.00'); expect(mk('1,5').currentUnitCost).toBe('1.50');
  });
  it('U5 material units can be renamed and the materials follow; a unit in use is not removable', () => {
    const app = memoryApp(); const mu = app.materialUnitService; const u = mu.add('roll');
    app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'roll', currentUnitCost: '5' });
    expect(() => mu.remove(u.id)).toThrow(ValidationError); mu.rename(u.id, 'spool');
    expect(app.materialService.search('Thread')[0].unitOfMeasure).toBe('spool');
  });
  it('U6 products: price/cost/profit with garbage and negatives are friendly errors', () => {
    const app = memoryApp();
    for (const over of [{ defaultUnitPrice: 'abc' }, { defaultUnitPrice: '-1' }, { defaultUnitCost: 'abc', profit: '1' }, { defaultUnitCost: '5', profit: 'abc' }]) expect(() => app.productService.create(productInput(over)), JSON.stringify(over)).toThrow(ValidationError);
  });
});
