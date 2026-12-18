import { describe, expect, it } from 'vitest';
import { StatusRules } from '../src/domain/StatusRules';
import { memoryApp, seedQuote } from './helpers';
import type { QuoteStatus } from '../src/domain/types';

describe('quote workflow', () => {
  it('walks the happy path DRAFT → ISSUED → ACCEPTED → IN_PRODUCTION → COMPLETED → (convert) INVOICED', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    for (const s of ['ISSUED', 'ACCEPTED', 'IN_PRODUCTION', 'COMPLETED'] as QuoteStatus[]) expect(app.quoteService.changeStatus(quote.id, s).status).toBe(s);
    expect(app.invoiceService.convertFromQuote(quote.id).sourceQuoteId).toBe(quote.id);
    expect(app.quoteService.get(quote.id).status).toBe('INVOICED');
  });
  it.each([
    ['DRAFT', 'ACCEPTED'], ['ISSUED', 'COMPLETED'], ['REJECTED', 'ACCEPTED'], ['INVOICED', 'DRAFT'], ['ACCEPTED', 'ISSUED'], ['COMPLETED', 'IN_PRODUCTION'],
  ] as [QuoteStatus, QuoteStatus][])('blocks %s → %s', (from, to) => {
    expect(() => StatusRules.assertQuoteTransition(from, to)).toThrow();
  });
  it('INVOICED can only come from conversion', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    app.quoteService.issue(quote.id);
    app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    expect(() => app.quoteService.changeStatus(quote.id, 'INVOICED')).toThrow(/converting/i);
  });
  it('cannot issue without a customer or items', () => {
    const app = memoryApp();
    const q = app.quoteService.createDraft({ customerId: null, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'Thing', unitPrice: '10', quantity: '1' }] });
    expect(() => app.quoteService.issue(q.id)).toThrow(/customer/i);
  });
  it('rejects bad dates (an item-less draft is allowed since #393; issuing one is refused, see draftAutosave.test.ts)', () => {
    const app = memoryApp();
    expect(() => app.quoteService.createDraft({ customerId: null, quoteDate: 'nope', discountType: 'NONE', items: [{ name: 'a', unitPrice: '1', quantity: '1' }] })).toThrow(/date/i);
    expect(() => app.quoteService.createDraft({ customerId: null, quoteDate: '2026-03-10', expiryDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'a', unitPrice: '1', quantity: '1' }] })).toThrow(/expiry/i);
  });
  it('invoice transitions are enforced', () => {
    expect(() => StatusRules.assertInvoiceTransition('PAID', 'ISSUED')).toThrow();
    expect(() => StatusRules.assertInvoiceTransition('DRAFT', 'ISSUED')).not.toThrow();
  });
  it('applies the default expiry from settings, and none when explicitly cleared', () => {
    const app = memoryApp();
    const base = { customerId: null, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ name: 'a', unitPrice: '1', quantity: '1' }] };
    expect(app.quoteService.createDraft(base).expiryDate).toBe('2026-03-31');
    expect(app.quoteService.createDraft({ ...base, expiryDate: null }).expiryDate).toBeNull();
  });
});
