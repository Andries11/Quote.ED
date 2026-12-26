// #509 sweep BUG: the invoice due date is worked out from ANY digits in the payment terms text.
// Requirement (doc comment on InvoiceService.dueDate): '"Net 30" / "30 days" => +30 days; anything else (e.g. "Due on receipt") => same day.'
// Invoice date is 2026-03-01 (FixedClock). "50% deposit..." gives 2026-04-20 and "EFT to account 1234567" gives 2026-07-02.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';

const dueFor = (terms: string) => {
  const app = memoryApp(); app.settingsService.update({ ...app.settingsService.load(), defaultPaymentTerms: terms } as never);
  return app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id).dueDate;
};
describe('BUG: due date from payment terms that only contain other numbers', () => {
  it.each(['50% deposit, balance on delivery', 'EFT to account 1234567', 'Due on 1st of the month', 'Quote ref 77, due on receipt'])('"%s" is due the same day', t => {
    expect(dueFor(t)).toBe('2026-03-01');
  });
});
