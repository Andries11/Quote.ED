// Ticket #208 item 1: a production-time or unit error names the field that holds the bad value, so whatever reads the error points at the right input.
// A product keeps them in defaultProductionValue / defaultProductionUnit (ProductService); a quote in productionValue / productionUnit (QuoteService).
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/domain/errors';
import { memoryApp, productInput, seedQuote } from './helpers';

/** The field named by the ValidationError the call throws. */
function fieldOf(call: () => unknown): string | undefined {
  try { call(); } catch (e) { if (e instanceof ValidationError) return e.field; throw e; }
  throw new Error('expected a ValidationError');
}

describe('production errors name the right field (#208)', () => {
  it('a product names its own fields', () => {
    const app = memoryApp();
    expect(fieldOf(() => app.productService.create(productInput({ defaultProductionValue: '0' })))).toBe('defaultProductionValue');
    expect(fieldOf(() => app.productService.create(productInput({ defaultProductionValue: '3', defaultProductionUnit: 'fortnights' })))).toBe('defaultProductionUnit');
  });
  it('a quote keeps naming productionValue and productionUnit', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    const base = { customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ productId: null, name: 'Strap', quantity: '1', unitPrice: '10' }] };
    expect(fieldOf(() => app.quoteService.updateDraft(quote.id, { ...base, productionValue: '1000', productionUnit: 'days' }))).toBe('productionValue');
    expect(fieldOf(() => app.quoteService.updateDraft(quote.id, { ...base, productionValue: '3', productionUnit: 'fortnights' }))).toBe('productionUnit');
  });
});
