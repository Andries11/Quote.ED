// #509 sweep BUG: correcting a payment down to 0 leaves a stale status. Requirement: InvoiceService.recordPayment "Status follows the amount paid" (spec §12).
// 4500 invoice, PAID then corrected to 0 paid: status stays PAID with balance 4500.00 (contradiction, hides a debt). Same for PARTIALLY_PAID with nothing paid.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';

function issued() {
  const app = memoryApp(); const { quote } = acceptedQuote(app);
  const inv = app.invoiceService.convertFromQuote(quote.id); app.invoiceService.changeStatus(inv.id, 'ISSUED');
  return { app, id: inv.id };
}
describe('BUG: payment corrected to zero', () => {
  it('after PAID, paying 0 means nothing is paid: status ISSUED, balance 4500.00', () => {
    const { app, id } = issued(); app.invoiceService.recordPayment(id, '4500');
    const r = app.invoiceService.recordPayment(id, '0');
    expect([r.status, r.paymentMade, r.balanceDue]).toEqual(['ISSUED', '0.00', '4500.00']);
  });
  it('after PARTIALLY_PAID, paying 0 means nothing is paid: status ISSUED', () => {
    const { app, id } = issued(); app.invoiceService.recordPayment(id, '1000');
    expect(app.invoiceService.recordPayment(id, '0').status).toBe('ISSUED');
  });
});
