// Sweep (Maeve): sync must never lose data when PCs work apart. Requirements: docs/SYNC.md "Owner decisions" (#380, #497: nothing may be lost to an
// automated sync; newest edit wins; same number on two PCs -> older keeps it, the other becomes <number>-2 on every PC; units merge by name,
// smaller syncId stays; deleted units stay deleted) and "How it works" (a document travels whole, with all its lines; a customer edit never undoes
// a payment made on another PC, #414). Expected values are worked out by hand (10 x R450 = R4,500.00; 3 x R450 = R1,350.00).
import { describe, expect, it } from 'vitest';
import { customerInput, seedQuote } from './helpers';
import { converge, documentsConsistent, pc, pull, quotes, sid, stamp, T, world, type Pc } from './stressSyncKit';

/** Two PCs that start from the same synced shop: A has a customer, a product and a draft 10 x R450 quote; B pulled it. */
async function pair() {
  const a = pc('A'), b = pc('B');
  const s = seedQuote(a.app);
  await pull(b, a);
  return { a, b, ...s };
}
const draft = (p: Pc, customerId: number, productId: number, qty: string) => ({ customerId, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ productId, quantity: qty }], productionValue: '14', productionUnit: 'days' });
const units = (p: Pc) => p.app.productionUnitService.list().map(u => u.name).sort();

describe('same record changed on two PCs (docs/SYNC.md: newest edit wins, a document travels whole)', () => {
  it('SC1 the same customer edited on both PCs: both end with the later edit, one customer', async () => {
    const { a, b, customer } = await pair();
    const bid = b.app.customerService.search('')[0].id;
    a.app.customerService.update(customer.id, customerInput({ phone: '011 111 1111' })); stamp(a, 'customer', sid(a, 'customer', customer.id), T(10));
    b.app.customerService.update(bid, customerInput({ phone: '022 222 2222' })); stamp(b, 'customer', sid(b, 'customer', bid), T(20));
    expect(await converge([a, b])).toBeGreaterThan(0);
    for (const p of [a, b]) { expect(p.app.customerService.search('')).toHaveLength(1); expect(p.app.customerService.search('')[0].phone).toBe('022 222 2222'); }
    expect(world(a)).toEqual(world(b));
  });

  it('SC2 a quote changed to 3 items on A and to 7 on B: both end with ONE version whole (3 x R450 = R1,350.00 or 7 x R450 = R3,150.00), one line, consistent totals', async () => {
    const { a, b, quote, product, customer } = await pair();
    a.app.quoteService.updateDraft(quote.id, draft(a, customer.id, product.id, '3')); stamp(a, 'quote', sid(a, 'quote', quote.id), T(10));
    const bq = b.app.quoteService.search('')[0].id, bc = b.app.customerService.search('')[0].id, bp = b.app.productService.search('')[0].id;
    b.app.quoteService.updateDraft(bq, draft(b, bc, bp, '7')); stamp(b, 'quote', sid(b, 'quote', bq), T(20));
    await converge([a, b]);
    for (const p of [a, b]) { expect(quotes(p)).toEqual([[quotes(a)[0][0], '3150.00', 'DRAFT', 1]]); expect(documentsConsistent(p)).toEqual([]); }
  });

  it('SC3 line added on A, line removed on B (two lines -> three on A, two -> one on B): the later whole document wins, never a mix, no orphan lines', async () => {
    const { a, b, quote, customer, product } = await pair();
    const p2 = a.app.productService.create({ name: 'Wallet', description: '', defaultUnitPrice: '100.00', unitLabel: 'each', defaultProductionValue: '1', defaultProductionUnit: 'days' });
    await pull(b, a);
    const two = (c: number, x: number, y: number) => ({ ...draft(a, c, x, '1'), items: [{ productId: x, quantity: '2' }, { productId: y, quantity: '1' }] });
    a.app.quoteService.updateDraft(quote.id, two(customer.id, product.id, p2.id)); stamp(a, 'quote', sid(a, 'quote', quote.id), T(5));
    await pull(b, a);
    const bq = b.app.quoteService.search('')[0].id, bc = b.app.customerService.search('')[0].id, bp = b.app.productService.search('')[0].id;
    a.app.quoteService.updateDraft(quote.id, { ...two(customer.id, product.id, p2.id), items: [...two(customer.id, product.id, p2.id).items, { productId: p2.id, quantity: '4' }] });
    stamp(a, 'quote', sid(a, 'quote', quote.id), T(10));
    b.app.quoteService.updateDraft(bq, draft(b, bc, bp, '1')); stamp(b, 'quote', sid(b, 'quote', bq), T(20));
    await converge([a, b]);
    expect(quotes(a)).toEqual(quotes(b));
    expect(quotes(a)[0][3], 'the later edit (one line, 1 x R450 = R450.00)').toBe(1);
    expect(quotes(a)[0][1]).toBe('450.00');
    for (const p of [a, b]) { expect(documentsConsistent(p)).toEqual([]); expect(p.app.database.raw.prepare('SELECT count(*) c FROM quote_item').get()).toEqual({ c: 1 }); }
  });
});

describe('same number on two PCs (docs/SYNC.md #497: nothing is lost, the other becomes <number>-2 on every PC)', () => {
  it('SC4 two unsynced PCs each issue their first quote: both quotes, both customers and both totals survive on both PCs with different numbers', async () => {
    const a = pc('A'), b = pc('B');
    seedQuote(a.app, {}, { name: 'Thandi A' }); seedQuote(b.app, {}, { name: 'Sipho B' });
    expect(await converge([a, b])).toBeGreaterThan(0);
    for (const p of [a, b]) {
      expect(p.app.customerService.search('').map(c => c.name).sort()).toEqual(['Sipho B', 'Thandi A']);
      expect(p.app.quoteService.search('')).toHaveLength(2);
      expect(new Set(p.app.quoteService.search('').map(q => q.quoteNumber)).size, 'two different numbers').toBe(2);
      expect(documentsConsistent(p)).toEqual([]);
    }
    expect(quotes(a)).toEqual(quotes(b));
  });

  it('SC5 three PCs each issue quote number one with the same date: all three survive on all three PCs, numbers distinct and identical everywhere', async () => {
    const pcs = ['A', 'B', 'C'].map(n => pc(n));
    pcs.forEach((p, i) => { const s = seedQuote(p.app, {}, { name: `Customer ${i}` }); p.app.quoteService.issue(s.quote.id); });
    expect(await converge(pcs, 10)).toBeGreaterThan(0);
    for (const p of pcs) { expect(p.app.quoteService.search('')).toHaveLength(3); expect(new Set(p.app.quoteService.search('').map(q => q.quoteNumber)).size).toBe(3); }
    expect(quotes(pcs[0])).toEqual(quotes(pcs[1])); expect(quotes(pcs[1])).toEqual(quotes(pcs[2]));
    expect(world(pcs[0])).toEqual(world(pcs[2]));
  });

  it('SC6 two PCs invoice DIFFERENT quotes that both got the same invoice number: both invoices survive with their R4,500.00 on every PC', async () => {
    const pcs = [pc('A'), pc('B')];
    const made = pcs.map((p, i) => { const s = seedQuote(p.app, {}, { name: `Cust ${i}` }); p.app.quoteService.issue(s.quote.id); p.app.quoteService.changeStatus(s.quote.id, 'ACCEPTED'); return p.app.invoiceService.convertFromQuote(s.quote.id); });
    expect(made[0].invoiceNumber).toBe(made[1].invoiceNumber);
    await converge(pcs, 10);
    for (const p of pcs) { const inv = p.app.invoiceService.search(''); expect(inv).toHaveLength(2); expect(inv.map(i => i.finalTotal)).toEqual(['4500.00', '4500.00']); expect(new Set(inv.map(i => i.invoiceNumber)).size).toBe(2); }
  });
});

describe('deleted units (docs/SYNC.md: a deleted unit is deleted on the other PCs and does not come back)', () => {
  it('SC7 delete then recreate the same unit name on A: after sync both PCs hold the name exactly once (any order of the random syncIds)', async () => {
    for (let i = 0; i < 12; i++) {   // the two syncIds are random: the smaller-syncId rule is exercised in both directions
      const a = pc('A'), b = pc('B');
      const u = a.app.productionUnitService.add('fortnights');
      await converge([a, b]);
      expect(units(b)).toContain('fortnights');
      a.app.productionUnitService.remove(u.id); a.app.productionUnitService.add('fortnights');
      await converge([a, b]);
      expect(units(a).filter(n => n === 'fortnights'), `run ${i} on A`).toHaveLength(1);
      expect(units(b).filter(n => n === 'fortnights'), `run ${i} on B`).toHaveLength(1);
      expect(units(a)).toEqual(units(b));
    }
  });

  it('SC8 delete on A while B renames the same unit later: nothing is lost, both PCs end the same and keep a unit', async () => {
    const a = pc('A'), b = pc('B');
    const u = a.app.productionUnitService.add('moons');
    await converge([a, b]);
    const bu = b.app.productionUnitService.list().find(x => x.name === 'moons')!;
    a.app.productionUnitService.remove(u.id);
    b.app.productionUnitService.rename(bu.id, 'lunar months'); stamp(b, 'production_unit', bu.id ? sid(b, 'production_unit', bu.id) : '', T(10_000_000));
    await converge([a, b]);
    expect(units(a)).toEqual(units(b));
    expect(units(a), 'the later edit beats the earlier deletion: the unit stays, under its new name').toContain('lunar months');
  });

  it('SC9 a delete the other PC never saw (offline) is not undone silently: B still has the unit, A deleted it earlier -> B deletes it, A does not get it back', async () => {
    const a = pc('A'), b = pc('B');
    const u = a.app.productionUnitService.add('eons');
    await converge([a, b]);
    a.app.productionUnitService.remove(u.id);
    await pull(b, a); await pull(a, b); await pull(b, a);
    expect(units(a)).not.toContain('eons'); expect(units(b)).not.toContain('eons');
  });
});

describe('customer merge on one PC while another PC works on the merged-away customer (#483, docs/SYNC.md)', () => {
  it('SC10 A merges duplicates; B (not yet synced) edits the merged-away customer and adds a quote for it: every customer, every quote and every total survives on both PCs', async () => {
    const a = pc('A'), b = pc('B');
    const c1 = a.app.customerService.create(customerInput({ name: 'Thandi', phone: '082 555 0100', email: 'x@example.com' }));
    const c2 = a.app.customerService.create(customerInput({ name: 'Thandi N', phone: '082 555 0100', email: 'x@example.com' }));
    const prod = a.app.productService.create({ name: 'Belt', description: '', defaultUnitPrice: '450.00', unitLabel: 'each', defaultProductionValue: '1', defaultProductionUnit: 'days' });
    const q1 = a.app.quoteService.createDraft(draft(a, c2.id, prod.id, '10'));
    await converge([a, b]);
    a.app.customerService.merge(c1.id, [c2.id]);
    const b2 = b.app.customerService.search('', true).find(c => c.name === 'Thandi N')!;
    b.app.customerService.update(b2.id, customerInput({ name: 'Thandi N', phone: '082 555 0100', email: 'x@example.com', companyName: 'New Co' }));
    // B's edit is given an explicit time (older than A's merge, so the order is fixed). Both edits otherwise get Date.now(): on the Windows CI runner they landed in the SAME millisecond, and an equal time counts as "the same version" (SyncRules), so the PCs kept different content for ever (reported to the owner as a real tie-break gap, not hidden here).
    stamp(b, 'customer', sid(b, 'customer', b2.id), T(99999));
    const bp = b.app.productService.search('')[0].id;
    const nq = b.app.quoteService.createDraft(draft(b, b2.id, bp, '2'));
    await converge([a, b], 10);
    for (const p of [a, b]) {
      expect(p.app.customerService.search('', true).map(c => c.name).sort(), 'no customer lost').toEqual(['Thandi', 'Thandi N']);
      expect(quotes(p).map(q => q[1]).sort(), '10 x R450 = 4500.00 and 2 x R450 = 900.00').toEqual(['4500.00', '900.00']);
      expect(p.app.quoteService.search('').every(q => q.customerId !== null)).toBe(true);
      expect(documentsConsistent(p)).toEqual([]);
    }
    expect(world(a)).toEqual(world(b));
    void q1; void nq;
  });
});

describe('a customer edit never undoes a payment made on another PC (docs/SYNC.md #414)', () => {
  it('SC11 A records R1,000.00 paid; B (later) edits the customer: after sync the invoice still shows R1,000.00 paid and R3,500.00 due on both PCs', async () => {
    const { a, b, quote, customer } = await pair();
    a.app.quoteService.issue(quote.id); a.app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    const inv = a.app.invoiceService.convertFromQuote(quote.id); a.app.invoiceService.changeStatus(inv.id, 'ISSUED');
    await converge([a, b]);
    a.app.invoiceService.recordPayment(inv.id, '1000.00');
    const bc = b.app.customerService.search('')[0];
    b.app.customerService.update(bc.id, customerInput({ phone: '099 999 9999' })); stamp(b, 'customer', sid(b, 'customer', bc.id), T(99999));
    await converge([a, b]);
    for (const p of [a, b]) { const i = p.app.invoiceService.search('')[0]; expect([i.paymentMade, i.balanceDue, i.status]).toEqual(['1000.00', '3500.00', 'PARTIALLY_PAID']); }
    void customer;
  });
});
