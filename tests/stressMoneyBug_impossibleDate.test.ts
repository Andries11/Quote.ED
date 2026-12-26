// #509 sweep BUG: Validators.date accepts days that do not exist ("2026-02-31", "2026-04-31"), because Date.parse is lenient for ISO text in V8.
// Requirement: Validators.date doc: 'throws ValidationError when it is not a valid date'; "Quote date must be a valid date." The quote then stores 31 Feb and
// the expiry is worked out as 2026-04-02 (a different day than the user can see on a calendar).
import { describe, expect, it } from 'vitest';
import { memoryApp, seedQuote } from './helpers';
import { ValidationError } from '../src/domain/errors';

describe('BUG: non-existent calendar days', () => {
  it.each(['2026-02-31', '2026-04-31', '2027-02-29', '2026-06-31'])('quote date %s is refused', bad => {
    const app = memoryApp(); const { customer, product } = seedQuote(app);
    expect(() => app.quoteService.createDraft({ customerId: customer.id, quoteDate: bad, discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] })).toThrow(ValidationError);
  });
});
