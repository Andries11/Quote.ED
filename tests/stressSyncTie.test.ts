// #536: two PCs edit the same record and get the SAME time stamp (same millisecond). Requirement (docs/SYNC.md, "newest edit wins", #380): every PC must
// end with the same data. Equal times cannot say which edit is newer, so every PC must pick the same winner by a rule that does not depend on which
// PC asks (the content). Expected values are worked out by hand: the two phone numbers below, and one customer left on each PC.
import { describe, expect, it } from 'vitest';
import { customerInput, seedQuote } from './helpers';
import { converge, documentsConsistent, pc, pull, quotes, sid, stamp, T, world, type Pc } from './stressSyncKit';

/** Two synced PCs; A and B each edit the one customer, both stamped with the identical time T(50). Returns the phone each PC holds after sync. */
async function tie(first: 'A' | 'B') {
  const a = pc('A'), b = pc('B');
  seedQuote(a.app);
  await pull(b, a);
  const bid = b.app.customerService.search('')[0].id, aid = a.app.customerService.search('')[0].id;
  a.app.customerService.update(aid, customerInput({ phone: '011 111 1111' })); stamp(a, 'customer', sid(a, 'customer', aid), T(50));
  b.app.customerService.update(bid, customerInput({ phone: '022 222 2222' })); stamp(b, 'customer', sid(b, 'customer', bid), T(50));
  const order: Pc[] = first === 'A' ? [a, b] : [b, a];
  await converge(order, 10);
  return { a, b };
}

describe('equal edit times on two PCs (#536, docs/SYNC.md: PCs must converge)', () => {
  it('ST1 the same customer edited on both PCs in the same millisecond: both end with the same one customer, whichever PC pulls first', async () => {
    for (const { a, b } of [await tie('A'), await tie('B')]) {
      expect(a.app.customerService.search('')).toHaveLength(1);
      expect(b.app.customerService.search('')).toHaveLength(1);
      expect(b.app.customerService.search('')[0].phone).toBe(a.app.customerService.search('')[0].phone);
      expect(['011 111 1111', '022 222 2222']).toContain(a.app.customerService.search('')[0].phone);
      expect(world(a)).toEqual(world(b));
    }
  });

  it('ST2 a quote changed to 3 items on A and to 7 on B in the same millisecond: both end with one whole version (3 x R450 = R1,350.00 or 7 x R450 = R3,150.00)', async () => {
    const a = pc('A'), b = pc('B');
    const s = seedQuote(a.app);
    await pull(b, a);
    const mk = (p: Pc, c: number, pr: number, q: string) => ({ customerId: c, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ productId: pr, quantity: q }], productionValue: '14', productionUnit: 'days' });
    a.app.quoteService.updateDraft(s.quote.id, mk(a, s.customer.id, s.product.id, '3')); stamp(a, 'quote', sid(a, 'quote', s.quote.id), T(50));
    const bq = b.app.quoteService.search('')[0].id, bc = b.app.customerService.search('')[0].id, bp = b.app.productService.search('')[0].id;
    b.app.quoteService.updateDraft(bq, mk(b, bc, bp, '7')); stamp(b, 'quote', sid(b, 'quote', bq), T(50));
    await converge([a, b], 10);
    const total = (p: Pc) => quotes(p)[0][1];
    expect(total(a)).toBe(total(b));
    expect(['1350.00', '3150.00']).toContain(total(a));
    for (const p of [a, b]) expect(documentsConsistent(p)).toEqual([]);
    expect(world(a)).toEqual(world(b));
  });
});
