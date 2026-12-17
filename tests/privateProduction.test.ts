// Ticket #241 (owner request): the quote promises the CUSTOMER 14 days (2 weeks) by default. The production time of each item
// (e.g. 4 days) is for the merchant's own tracking and must NEVER be visible to the customer on any document.
//   P1  New quotes start with a 14 days promise (the default is 14 days = 2 weeks)
//   P2  A quote line gets a private production time from its product, which can be overridden per line, and an invalid one is refused
//   P3  The quote and invoice PDFs show the 14 day promise but never a line's private time
//   P4  The job card's Finish by uses the LONGEST line time; with none it falls back to the quote's promised time
//   P5  Picking a product never changes the quote's promised time (service level: the header keeps what it was given)
import { describe, expect, it } from 'vitest';
import { DEFAULT_QUOTE_PRODUCTION } from '../src/domain/types';
import { DocumentModelBuilder } from '../src/pdf/DocumentModelBuilder';
import { buildJobCard, type JobQuote } from '../src/ui/js/views/job-cards/jobCard.js';
import { acceptedQuote, memoryApp, seedQuote, productInput } from './helpers';

const FOUR = { defaultProductionValue: '4', defaultProductionUnit: 'days' };

describe('promise to the customer (#241)', () => {
  it('P1: the default is 14 days', () => { expect(DEFAULT_QUOTE_PRODUCTION).toEqual({ value: '14', unit: 'days' }); });
});

describe('private time on a quote line (#241)', () => {
  it('P2: a line takes its product time, can be overridden, and a bad time is refused', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput(FOUR));
    const { quote } = seedQuote(app, { items: [{ productId: p.id, quantity: '1' }, { productId: p.id, quantity: '1', productionValue: '2', productionUnit: 'weeks' }] });
    const lines = app.quoteService.get(quote.id).items;
    expect([lines[0].productionValue, lines[0].productionUnit]).toEqual(['4', 'days']);
    expect([lines[1].productionValue, lines[1].productionUnit]).toEqual(['2', 'weeks']);
    expect(() => seedQuote(app, { items: [{ productId: p.id, quantity: '1', productionValue: '0', productionUnit: 'days' }] })).toThrow(/whole number/i);
  });
  it('P5: the quote keeps the promise it was given, whatever the product says', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput(FOUR));
    const { quote } = seedQuote(app, { items: [{ productId: p.id, quantity: '1' }], productionValue: '14', productionUnit: 'days' });
    const q = app.quoteService.get(quote.id);
    expect([q.productionValue, q.productionUnit]).toEqual(['14', 'days']);
  });
});

describe('the customer never sees line production time (#241)', () => {
  it('P3: the quote and invoice documents show 14 days but not the 4 days', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput({ ...FOUR, name: 'Wallet' }));
    const { quote } = acceptedQuote(app, { items: [{ productId: p.id, quantity: '1' }], productionValue: '14', productionUnit: 'days' });
    const builder = new DocumentModelBuilder();
    const q = app.quoteService.get(quote.id);
    const quoteDoc = JSON.stringify(builder.forQuote(q, app.settingsService.load(), null));
    expect(quoteDoc).toContain('14 days');
    expect(quoteDoc).not.toMatch(/\b4 days\b/);
    expect(quoteDoc).not.toMatch(/"productionValue":"4"/);
    app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION'); app.quoteService.changeStatus(quote.id, 'COMPLETED');
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect(JSON.stringify(builder.forInvoice(inv))).not.toMatch(/\b4 days\b|productionValue/);
  });
});

describe('job card finish date (#241)', () => {
  const job = (items: { productNameSnapshot: string; productionValue?: string; productionUnit?: string }[]): JobQuote => ({
    id: 7, quoteNumber: 'QT-000007', subject: '', status: 'IN_PRODUCTION', quoteDate: '2026-03-01', startedAt: '2026-03-05',
    productionValue: '14', productionUnit: 'days', finalTotal: '1.00', currencyCode: 'ZAR', customerId: 2, customerSnapshot: null, items,
  });
  const finish = (q: JobQuote) => buildJobCard(q, undefined).dates.find(d => d[0] === 'Finish by')?.[1];
  it('P4: the longest line time decides (4 days vs 1 week from 2026-03-05 = 2026-03-12)', () => {
    expect(finish(job([{ productNameSnapshot: 'A', productionValue: '4', productionUnit: 'days' }, { productNameSnapshot: 'B', productionValue: '1', productionUnit: 'weeks' }]))).toBe('2026-03-12');
  });
  it('P4: with no line times it uses the promised 14 days (2026-03-19)', () => { expect(finish(job([{ productNameSnapshot: 'A' }]))).toBe('2026-03-19'); });
});
