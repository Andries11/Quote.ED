// Job cards (ticket #199): what one card on the board says. Expected values are written by hand from the owner's request:
// who/what the job is, the client, the product, created date, start and finish-by dates, price.
//   J1  The title is the quote number and its subject.
//   J2  The client is the name on the quote; an old quote without a copy uses the customer list; with neither it says "No client".
//   J3  Products: all names when 1 or 2, "first, second + 3 more" when more, "No products" when none.
//   J4  The price is the quote total in its currency, formatted as everywhere else (R4,500.00).
//   J5  A card in To do (accepted, not started) has NO start date and NO finish date, only "Not started yet".
//   J6  A started card shows Started and Finish by = start + the production time (started 2026-03-05, 3 weeks -> 2026-03-26).
//   J7  A started card whose unit cannot be turned into a date says so ("not worked out") instead of guessing.
//   J8  A completed card from before start dates were recorded says "not recorded" and shows no finish date.
//   J9  Created is always the quote's own date.
//   J10 A completed job with no invoice yet says "No invoice yet" and offers both invoice buttons.
//   J11 An invoiced job stays in the Completed column, names its invoice and status, and keeps both buttons; it can no longer move.
//   J12 The board column of each status: Accepted -> To do, In production -> In production, Completed and Invoiced -> Completed.
//   J13 A long Completed column shows only the newest cards (highest quote numbers first) and says how many older ones are left out.
import { describe, expect, it } from 'vitest';
import { buildJobCard, columnOf, newestCards, type JobQuote } from '../src/ui/js/views/job-cards/jobCard.js';

const quote = (over: Partial<JobQuote> = {}): JobQuote => ({
  id: 7, quoteNumber: 'QT-000007', subject: 'Saddle repair', status: 'ACCEPTED', quoteDate: '2026-03-01', startedAt: null,
  productionValue: '3', productionUnit: 'weeks', finalTotal: '4500.00', currencyCode: 'ZAR', customerId: 2,
  customerSnapshot: { name: 'Thandi Nkosi' } as JobQuote['customerSnapshot'],
  items: [{ productNameSnapshot: 'Leather belt' }], ...over,
});

describe('job card (#199)', () => {
  it('J1: title is the number and subject', () => {
    expect(buildJobCard(quote(), undefined).title).toBe('QT-000007 · Saddle repair');
    expect(buildJobCard(quote({ subject: '' }), undefined).title).toBe('QT-000007');
  });

  it('J2: client comes from the quote copy, then the customer list, then "No client"', () => {
    expect(buildJobCard(quote(), 'Someone Else').client).toBe('Thandi Nkosi');
    expect(buildJobCard(quote({ customerSnapshot: null }), 'Sipho Dlamini').client).toBe('Sipho Dlamini');
    expect(buildJobCard(quote({ customerSnapshot: null, customerId: null }), undefined).client).toBe('No client');
  });

  it('J3: product names', () => {
    const items = (...names: string[]) => names.map(n => ({ productNameSnapshot: n }));
    expect(buildJobCard(quote({ items: items('Belt', 'Wallet') }), undefined).products).toBe('Belt, Wallet');
    expect(buildJobCard(quote({ items: items('Belt', 'Wallet', 'Strap', 'Holster', 'Bag') }), undefined).products).toBe('Belt, Wallet + 3 more');
    expect(buildJobCard(quote({ items: items('Belt', 'Belt') }), undefined).products).toBe('Belt');        // the same product twice is listed once
    expect(buildJobCard(quote({ items: [] }), undefined).products).toBe('No products');
  });

  it('J4: price', () => {
    expect(buildJobCard(quote(), undefined).price).toBe('R4,500.00');
  });

  it('J5: To do has no start date and no finish date', () => {
    const card = buildJobCard(quote({ status: 'ACCEPTED', startedAt: null }), undefined);
    expect(card.dates).toEqual([]);
    expect(card.note).toBe('Not started yet');
  });

  it('J6: started = the day of the move, finish by = start + production time', () => {
    const card = buildJobCard(quote({ status: 'IN_PRODUCTION', startedAt: '2026-03-05' }), undefined);
    expect(card.dates).toEqual([['Started', '2026-03-05'], ['Finish by', '2026-03-26']]);
    expect(card.note).toBe('');
  });

  it('J7: an unusable unit is not guessed', () => {
    const card = buildJobCard(quote({ status: 'IN_PRODUCTION', startedAt: '2026-03-05', productionUnit: 'fortnights' }), undefined);
    expect(card.dates).toEqual([['Started', '2026-03-05'], ['Finish by', 'not worked out']]);
  });

  it('J8: a completed job from before start dates were recorded', () => {
    const card = buildJobCard(quote({ status: 'COMPLETED', startedAt: null }), undefined);
    expect(card.dates).toEqual([['Started', 'not recorded']]);
  });

  it('J9: Created is the quote date, whatever the column', () => {
    expect(buildJobCard(quote({ status: 'ACCEPTED', quoteDate: '2026-02-11' }), undefined).created).toBe('2026-02-11');
    expect(buildJobCard(quote({ status: 'COMPLETED', quoteDate: '2026-02-11', startedAt: '2026-02-20' }), undefined).created).toBe('2026-02-11');
  });

  it('J10: completed, no invoice yet', () => {
    const card = buildJobCard(quote({ status: 'COMPLETED', startedAt: '2026-03-05' }), undefined);
    expect(card.note).toBe('No invoice yet');
    expect(card.invoice).toBeNull();
    expect(card.invoiceButtons).toBe(true);
  });

  it('J11: an invoiced job stays in Completed, names its invoice, and keeps the buttons', () => {
    const card = buildJobCard(quote({ status: 'INVOICED', startedAt: '2026-03-05' }), undefined, { id: 4, invoiceNumber: 'INV-000004', status: 'PARTIALLY_PAID' });
    expect(card.column).toBe('COMPLETED');
    expect(card.note).toBe('Invoice INV-000004 · Partially paid');
    expect(card.invoice).toEqual({ id: 4 });   // #209 item 1: the screen uses only the id; the number is named in the note above
    expect(card.invoiceButtons).toBe(true);
    expect(card.dates).toEqual([['Started', '2026-03-05'], ['Finish by', '2026-03-26']]);
  });

  it('J10b: To do and In production cards have no invoice buttons', () => {
    expect(buildJobCard(quote({ status: 'ACCEPTED' }), undefined).invoiceButtons).toBe(false);
    expect(buildJobCard(quote({ status: 'IN_PRODUCTION', startedAt: '2026-03-05' }), undefined).invoiceButtons).toBe(false);
  });

  it('J12: which column each status belongs to', () => {
    expect(columnOf('ACCEPTED')).toBe('ACCEPTED');
    expect(columnOf('IN_PRODUCTION')).toBe('IN_PRODUCTION');
    expect(columnOf('COMPLETED')).toBe('COMPLETED');
    expect(columnOf('INVOICED')).toBe('COMPLETED');
    expect(columnOf('DRAFT')).toBeNull();
  });

  it('J13: a long column shows the newest cards first and counts the rest', () => {
    const cards = [3, 9, 1, 7, 5].map(id => buildJobCard(quote({ id, status: 'COMPLETED' }), undefined));
    const { shown, hidden } = newestCards(cards, 3);
    expect(shown.map(c => c.id)).toEqual([9, 7, 5]);
    expect(hidden).toBe(2);
    expect(newestCards(cards, 10)).toMatchObject({ hidden: 0 });
    expect(newestCards([], 3)).toEqual({ shown: [], hidden: 0 });
  });
});
