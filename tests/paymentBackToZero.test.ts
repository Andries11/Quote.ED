// Ticket #318 (owner decision, 26 Dec 2026: "Issued"). Spec §12: the status follows the amount paid. Requirements:
//   Z1 Setting the total paid back to 0 on a PARTIALLY_PAID invoice makes it ISSUED again, with balance = the full total (R4,500.00).
//   Z2 If the invoice was OVERDUE (nothing paid yet) and is set to 0, it stays OVERDUE.
//   Z3 A part payment still makes it PARTIALLY_PAID (R1,000 of R4,500), and the full amount makes it PAID.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';

function issued() {
  const app = memoryApp();
  const inv = app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id);   // 10 x R450 = R4,500
  if (inv.status === 'DRAFT') app.invoiceService.changeStatus(inv.id, 'ISSUED');
  return { app, id: inv.id };
}

describe('payment set back to zero (#318)', () => {
  it('Z3 part payment is PARTIALLY_PAID, full payment is PAID', () => {
    const { app, id } = issued();
    const part = app.invoiceService.recordPayment(id, '1000');
    expect([part.status, part.balanceDue]).toEqual(['PARTIALLY_PAID', '3500.00']);
    expect(app.invoiceService.recordPayment(id, '4500').status).toBe('PAID');
  });
  it('Z1 back to 0 makes a part-paid invoice ISSUED with the full balance', () => {
    const { app, id } = issued();
    app.invoiceService.recordPayment(id, '1000');
    const back = app.invoiceService.recordPayment(id, '0');
    expect([back.status, back.paymentMade, back.balanceDue]).toEqual(['ISSUED', '0.00', '4500.00']);
  });
  it('Z2 an overdue invoice with nothing paid stays OVERDUE when set to 0', () => {
    const { app, id } = issued();
    app.invoiceService.changeStatus(id, 'OVERDUE');
    expect(app.invoiceService.recordPayment(id, '0').status).toBe('OVERDUE');
  });
});
