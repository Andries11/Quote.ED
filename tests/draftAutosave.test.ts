// Ticket #393 (owner request): any NEW quote that has a client AND a subject must be kept as a Draft when the user leaves the screen,
// even before an item is priced. (Before, it was lost and "New quote" opened blank.)
//   A1  A form is worth saving with a client and a subject and no items at all
//   A2  A client alone, or a subject alone (or a blank subject), is not enough; an item with a name and price still is
//   S1  The quote service keeps a draft with no items, and a later save of that draft with items works
//   S2  A quote with no items still cannot be issued (spec: issuing needs at least one item)
//   S3  A draft with a half-filled line still says what is missing (unchanged from #336)
import { describe, expect, it } from 'vitest';
import { worthSaving } from '../src/ui/js/core/DraftCheck.js';
import { customerInput, memoryApp, productInput } from './helpers.js';

const none: { name: string; unitPrice: string }[] = [];

describe('a started quote is worth saving (#393)', () => {
  it('A1: client + subject, no items', () => { expect(worthSaving(none, 5, 'Wallet order')).toBe(true); });
  it('A2: one of them alone is not enough; a priced item still is', () => {
    expect(worthSaving(none, 5, '')).toBe(false);
    expect(worthSaving(none, 5, '   ')).toBe(false);
    expect(worthSaving(none, null, 'Wallet order')).toBe(false);
    expect(worthSaving(none)).toBe(false);
    expect(worthSaving([{ name: 'Belt', unitPrice: '450' }])).toBe(true);
  });
});

describe('the quote service keeps a draft without items (#393)', () => {
  const base = { quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [] };
  it('S1: saves with no items, then updates with items', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput());
    const p = app.productService.create(productInput());
    const d = app.quoteService.createDraft({ ...base, customerId: c.id, subject: 'Wallet order' });
    expect(d.status).toBe('DRAFT'); expect(d.items).toHaveLength(0); expect(d.subject).toBe('Wallet order');
    const u = app.quoteService.updateDraft(d.id, { ...base, customerId: c.id, subject: 'Wallet order', items: [{ productId: p.id, quantity: '10' }] });
    expect(u.items).toHaveLength(1);
    expect(u.finalTotal).toBe('4500.00'); // 10 x R450
  });
  it('S2: an empty quote cannot be issued', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput());
    const d = app.quoteService.createDraft({ ...base, customerId: c.id, subject: 'x', productionValue: '14', productionUnit: 'days' }); // production time given, so only the missing items can refuse
    expect(() => app.quoteService.issue(d.id)).toThrow(/at least one item/);
  });
  it('S3: a half-filled line is still refused with a clear message', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput());
    expect(() => app.quoteService.createDraft({ ...base, customerId: c.id, items: [{ productId: null, name: 'Belt', quantity: '1' }] })).toThrow(/needs a unit price/);
  });
});
