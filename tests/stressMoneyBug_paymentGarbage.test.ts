// #509 sweep BUG: a payment typed as text ("abc", "Infinity", ".5", "5.") must give the friendly ValidationError that every other money field gives.
// InvoiceService.recordPayment calls Money.of directly, so a RangeError escapes; IpcRouter.fail then shows only "Something went wrong" and logs an error.
// Requirement: spec §12 / QuoteCalculator.balanceDue: invalid payment amounts are validation errors ("Payment made is not a valid number.").
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';
import { ValidationError } from '../src/domain/errors';

describe('BUG: recordPayment with a non-number', () => {
  it.each(['abc', 'Infinity', 'NaN', '1e3', '.5', '5.', '12 rand'])('payment "%s" is a ValidationError', bad => {
    const app = memoryApp(); const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id); app.invoiceService.changeStatus(inv.id, 'ISSUED');
    expect(() => app.invoiceService.recordPayment(inv.id, bad)).toThrow(ValidationError);
  });
});
