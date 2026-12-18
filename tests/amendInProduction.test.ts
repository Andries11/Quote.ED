import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp, seedQuote } from './helpers';

/** Requirement: ticket #378 (owner): a quote that is IN PRODUCTION can be amended; every other issued state stays locked (spec §3.2). */
function inProduction() {
  const app = memoryApp();
  const seeded = acceptedQuote(app);
  app.quoteService.changeStatus(seeded.quote.id, 'IN_PRODUCTION');
  const q = app.quoteService.get(seeded.quote.id);
  const input = { customerId: seeded.customer.id, quoteDate: q.quoteDate, discountType: 'NONE' as const, productionValue: '14', productionUnit: 'days' };
  return { app, ...seeded, q, input };
}

describe('amend a quote in production (#378)', () => {
  it('changes the items and total: 3 x R450 = R1,350.00; status, number and start day stay', () => {
    const { app, product, q, input } = inProduction();
    const after = app.quoteService.amendInProduction(q.id, { ...input, items: [{ productId: product.id, quantity: '3' }] });
    expect(after.finalTotal).toBe('1350.00');
    expect(after.items).toHaveLength(1);
    expect(after.status).toBe('IN_PRODUCTION');
    expect(after.quoteNumber).toBe(q.quoteNumber);
    expect(after.startedAt).toBe(q.startedAt);
  });

  it('the promised date follows the new production time (start day + 7 days)', () => {
    const { app, product, q, input } = inProduction();
    const after = app.quoteService.amendInProduction(q.id, { ...input, productionValue: '7', items: [{ productId: product.id, quantity: '3' }] });
    const start = new Date(`${q.startedAt}T00:00:00Z`); start.setUTCDate(start.getUTCDate() + 7);
    expect(after.promisedDate).toBe(start.toISOString().slice(0, 10));
  });

  it('amending does not touch the customer details; they follow the customer (#378, owner decision #376)', () => {
    const { app, product, customer, q, input } = inProduction();
    app.customerService.update(customer.id, { ...customer, name: 'Someone Else' });
    const refreshed = app.quoteService.get(q.id).customerSnapshot;
    expect(refreshed).toMatchObject({ name: 'Someone Else' });
    const after = app.quoteService.amendInProduction(q.id, { ...input, items: [{ productId: product.id, quantity: '3' }] });
    expect(after.customerSnapshot).toEqual(refreshed);
  });

  it.each(['DRAFT', 'ISSUED', 'COMPLETED'] as const)('is refused when the quote is %s', (status) => {
    const app = memoryApp();
    const { quote, customer, product } = seedQuote(app);
    if (status !== 'DRAFT') app.quoteService.issue(quote.id);
    if (status === 'COMPLETED') app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    if (status === 'COMPLETED') { app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION'); app.quoteService.changeStatus(quote.id, 'COMPLETED'); }
    expect(() => app.quoteService.amendInProduction(quote.id, { customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] })).toThrow(/in production/i);
  });

  it('a quote in To do (ACCEPTED) can be amended too: 3 x R450 = R1,350.00, status and number stay (owner, #402: To do = Accepted)', () => {
    const app = memoryApp();
    const { quote, customer, product } = acceptedQuote(app);
    const after = app.quoteService.amendInProduction(quote.id, { customerId: customer.id, quoteDate: quote.quoteDate, discountType: 'NONE', items: [{ productId: product.id, quantity: '3' }] });
    expect(after.finalTotal).toBe('1350.00');
    expect(after.status).toBe('ACCEPTED');
    expect(after.quoteNumber).toBe(quote.quoteNumber);
  });

  it('a draft still cannot use the draft-only route once issued (unchanged lock)', () => {
    const { app, q, input } = inProduction();
    expect(() => app.quoteService.updateDraft(q.id, { ...input, items: [] })).toThrow(/locked|draft/i);
  });
});
