// Ticket #483 (owner request, 26 Dec 2026): find customers with the same cell AND email, and merge them only after the owner confirms.
// Requirements:
//   D1  duplicateGroups lists each set of active customers with the same normalised cell and email (2 or more); others are not listed;
//       each customer comes with how many quotes and invoices they have; the oldest customer is first in its group
//   D2  customers with the same cell but another email (or the reverse) are not duplicates; deactivated customers are not listed
//   D3  merge moves every quote and invoice (any status, draft included) of the merged customers to the one kept: 1 quote + 1 invoice on the
//       kept customer and 1 quote on each of the others gives 3 quotes and 1 invoice on the kept one, none on the others
//   D4  nothing is lost: the merged customers stay in the list (deactivated), with their details; the kept customer stays active; totals unchanged (10 x R450 = R4,500.00)
//   D5  the quotes and invoices show the kept customer's details afterwards (#376)
//   D6  nothing merges on its own: duplicateGroups only reads; merge refuses customers that are not (or no longer) duplicates of the kept one, and
//       then changes nothing
//   D7  merging a customer into itself, or with nobody, is refused
import { describe, expect, it } from 'vitest';
import { acceptedQuote, customerInput, memoryApp } from './helpers';

const dup = (over = {}) => customerInput({ name: 'T Nkosi', phone: '+27 82 555 0100', email: 'THANDI@example.com ', ...over });
const draftFor = (app: ReturnType<typeof memoryApp>, customerId: number, productId: number) => app.quoteService.createDraft({
  customerId, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId, quantity: '10' }], productionValue: '14', productionUnit: 'days',
});

describe('D1 and D2 finding duplicates', () => {
  it('groups only the customers with the same cell and email, oldest first, with their document counts', () => {
    const app = memoryApp();
    const { customer: a } = acceptedQuote(app);                                  // 082 555 0100, thandi@example.com, 1 quote
    const b = app.customerService.create(dup());                                 // same cell and email, written differently
    const sameCellOtherEmail = app.customerService.create(customerInput({ name: 'X', email: 'other@example.com' }));
    const sameEmailOtherCell = app.customerService.create(customerInput({ name: 'Y', phone: '083 111 2222' }));
    const noContact = app.customerService.create(customerInput({ name: 'Z', phone: '', email: '' }));
    const noContact2 = app.customerService.create(customerInput({ name: 'Z2', phone: '', email: '' }));
    const groups = app.customerService.duplicateGroups();
    expect(groups).toHaveLength(1);
    expect(groups[0]!.customers.map(c => c.id)).toEqual([a.id, b.id]);
    expect(groups[0]!.customers.map(c => [c.quoteCount, c.invoiceCount])).toEqual([[1, 0], [0, 0]]);
    const listed = groups.flatMap(g => g.customers.map(c => c.id));
    for (const c of [sameCellOtherEmail, sameEmailOtherCell, noContact, noContact2]) expect(listed).not.toContain(c.id);
  });
  it('does not list a deactivated customer', () => {
    const app = memoryApp();
    app.customerService.create(customerInput());
    const b = app.customerService.create(dup());
    app.customerService.deactivate(b.id);
    expect(app.customerService.duplicateGroups()).toEqual([]);
  });
  it('finds a duplicate past the first 500 customers (the screen list is capped, this is not)', () => {
    const app = memoryApp();
    app.customerService.create(customerInput());
    for (let i = 0; i < 510; i++) app.customerService.create(customerInput({ name: `C${i}`, phone: `07${String(i).padStart(8, '0')}`, email: `c${i}@x.co` }));
    const last = app.customerService.create(dup());
    expect(app.customerService.duplicateGroups()[0]!.customers.map(c => c.id)).toContain(last.id);
  });
});

describe('D3 to D5 merging', () => {
  function scenario() {
    const app = memoryApp();
    const { customer: keep, product } = acceptedQuote(app);
    app.invoiceService.convertFromQuote(app.quoteService.search('')[0]!.id);
    const b = app.customerService.create(dup({ name: 'T Nkosi' }));
    const c = app.customerService.create(dup({ name: 'Thandi N', phone: '0825550100' }));
    const qb = draftFor(app, b.id, product.id);
    draftFor(app, c.id, product.id);
    return { app, keep, b, c, qb };
  }
  it('D3 moves all quotes and invoices to the kept customer', () => {
    const { app, keep, b, c } = scenario();
    app.customerService.merge(keep.id, [b.id, c.id]);
    const h = app.customerService.history(keep.id);
    expect(h.quotes).toHaveLength(3);
    expect(h.invoices).toHaveLength(1);
    expect(app.customerService.history(b.id)).toEqual({ quotes: [], invoices: [] });
    expect(app.customerService.history(c.id)).toEqual({ quotes: [], invoices: [] });
  });
  it('D4 keeps the merged customers (deactivated) and every total', () => {
    const { app, keep, b, c, qb } = scenario();
    app.customerService.merge(keep.id, [b.id, c.id]);
    expect(app.customerService.get(keep.id).active).toBe(true);
    for (const x of [b, c]) { const after = app.customerService.get(x.id); expect(after.active).toBe(false); expect(after.name).toBe(x.name); }
    expect(app.quoteService.get(qb.id).finalTotal, '10 x R450 = R4,500.00').toBe('4500.00');
    expect(app.customerService.duplicateGroups()).toEqual([]);
  });
  it('D5 the issued quote shows the kept customer afterwards', () => {
    const { app, keep, b } = scenario();
    const issued = app.quoteService.issue(draftFor(app, b.id, app.productService.search('')[0]!.id).id);
    expect(issued.customerSnapshot?.name).toBe('T Nkosi');
    app.customerService.merge(keep.id, [b.id]);
    expect(app.quoteService.get(issued.id).customerId).toBe(keep.id);
    expect(app.quoteService.get(issued.id).customerSnapshot?.name).toBe(keep.name);
  });
});

describe('D6 and D7 refusals', () => {
  it('refuses a customer that is not a duplicate of the kept one, and changes nothing', () => {
    const app = memoryApp();
    const { customer: keep, product } = acceptedQuote(app);
    const dupe = app.customerService.create(dup());
    const other = app.customerService.create(customerInput({ name: 'Other', email: 'other@example.com' }));
    const q = draftFor(app, other.id, product.id);
    expect(() => app.customerService.merge(keep.id, [dupe.id, other.id])).toThrow(/no longer|not duplicates/i);
    expect(app.quoteService.get(q.id).customerId).toBe(other.id);
    expect(app.customerService.get(dupe.id).active).toBe(true);
    expect(app.customerService.history(keep.id).quotes).toHaveLength(1);
  });
  it('refuses when the customers stopped being duplicates after the list was shown', () => {
    const app = memoryApp();
    const keep = app.customerService.create(customerInput());
    const b = app.customerService.create(dup());
    app.customerService.update(b.id, { ...b, email: 'changed@example.com' });
    expect(() => app.customerService.merge(keep.id, [b.id])).toThrow(/no longer|not duplicates/i);
  });
  it('refuses merging a customer into itself or with nobody', () => {
    const app = memoryApp();
    const keep = app.customerService.create(customerInput());
    app.customerService.create(dup());
    expect(() => app.customerService.merge(keep.id, [keep.id])).toThrow();
    expect(() => app.customerService.merge(keep.id, [])).toThrow();
    expect(() => app.customerService.merge(keep.id, [1.5 as number])).toThrow();
  });
  it('an unknown customer id is refused', () => {
    const app = memoryApp();
    const keep = app.customerService.create(customerInput());
    expect(() => app.customerService.merge(keep.id, [9999])).toThrow();
  });
});
