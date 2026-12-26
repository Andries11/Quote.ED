// #509 sweep BUG (low, not reachable from the normal screen): a discount type other than NONE/FIXED/PERCENT is treated as a FIXED amount by
// QuoteCalculator.discountAmount, and the service only fails later with a raw SqliteError ("Unknown discount type") that the user sees as
// "Something went wrong". Requirement: QuoteService.prepare validates input and "Throws before anything is written" with friendly errors.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';
import { ValidationError } from '../src/domain/errors';

describe('BUG: unknown discount type', () => {
  it('is a ValidationError', () => {
    const app = memoryApp(); const { quote, product } = acceptedQuote(app);
    expect(() => app.quoteService.createDraft({ customerId: quote.customerId, quoteDate: '2026-03-01', discountType: 'BOGUS' as never, discountValue: '5', items: [{ productId: product.id, quantity: '1' }] })).toThrow(ValidationError);
  });
});
