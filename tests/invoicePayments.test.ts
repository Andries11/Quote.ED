// Ticket #178 (owner decision, 26 Dec 2026: "add history"): an invoice keeps a list of payments (date, amount, method, note) that can be
// corrected. The amount paid, the balance and the status always follow the list (spec §12). Invoice used: 10 x R450 = R4,500.00.
//   H1 Adding R1,000 (5 Mar, EFT) gives paid 1000.00, balance 3500.00, PARTIALLY_PAID; adding R3,500 more gives PAID, balance 0.00, two entries.
//   H2 Removing a payment recalculates; removing them all returns the invoice to ISSUED with R0.00 paid and the full R4,500.00 due.
//   H3 Editing a payment from R1,000 to R500 gives paid 500.00, balance 4000.00.
//   H4 An amount of 0 or less, a bad date, or payments adding up to more than the invoice total are refused, and nothing changes.
//   H5 An invoice that already had R1,000 paid before this feature shows it as one "Earlier payments" entry once the list is first changed:
//      adding R500 gives two entries and paid 1500.00.
//   H7 (#562, owner: "Balance please") A payment that would take the total above the invoice is refused with a message that says the payments
//      add up to more than the invoice total and names the balance still due (R4,500 - R1,000 = R3,500.00), not "Payment made cannot exceed".
//   H6 A draft or cancelled invoice takes no payments; an unknown payment id is refused.
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';

function issued() {
  const app = memoryApp();
  const inv = app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id);
  app.invoiceService.changeStatus(inv.id, 'ISSUED');
  return { app, id: inv.id };
}
const pay = (amount: string, date = '2026-03-05', method = 'EFT', note = '') => ({ amount, date, method, note });

describe('invoice payment history (#178)', () => {
  it('H1 payments add up to the amount paid and drive the status', () => {
    const { app, id } = issued();
    const a = app.invoiceService.addPayment(id, pay('1000'));
    expect([a.status, a.paymentMade, a.balanceDue]).toEqual(['PARTIALLY_PAID', '1000.00', '3500.00']);
    expect(a.payments).toHaveLength(1);
    expect(a.payments[0]).toMatchObject({ date: '2026-03-05', amount: '1000.00', method: 'EFT' });
    const b = app.invoiceService.addPayment(id, pay('3500', '2026-03-20', 'Cash', 'final'));
    expect([b.status, b.paymentMade, b.balanceDue, b.payments.length]).toEqual(['PAID', '4500.00', '0.00', 2]);
    expect(app.invoiceService.get(id).payments.map(p => p.note)).toEqual(['', 'final']);
  });
  it('H2 removing payments recalculates, back to ISSUED when none are left', () => {
    const { app, id } = issued();
    app.invoiceService.addPayment(id, pay('1000'));
    const full = app.invoiceService.addPayment(id, pay('3500'));
    const one = app.invoiceService.removePayment(id, full.payments[1].id);
    expect([one.status, one.paymentMade, one.balanceDue]).toEqual(['PARTIALLY_PAID', '1000.00', '3500.00']);
    const none = app.invoiceService.removePayment(id, one.payments[0].id);
    expect([none.status, none.paymentMade, none.balanceDue, none.payments.length]).toEqual(['ISSUED', '0.00', '4500.00', 0]);
  });
  it('H3 editing a payment changes the totals', () => {
    const { app, id } = issued();
    const a = app.invoiceService.addPayment(id, pay('1000'));
    const e = app.invoiceService.editPayment(id, a.payments[0].id, pay('500', '2026-03-06', 'Card', 'corrected'));
    expect([e.paymentMade, e.balanceDue, e.status]).toEqual(['500.00', '4000.00', 'PARTIALLY_PAID']);
    expect(e.payments[0]).toMatchObject({ amount: '500.00', date: '2026-03-06', method: 'Card', note: 'corrected' });
  });
  it('H4 bad input is refused and nothing changes', () => {
    const { app, id } = issued();
    app.invoiceService.addPayment(id, pay('1000'));
    for (const bad of [pay('0'), pay('-5'), pay('abc'), pay('100', 'not a date'), pay('3500.01')]) expect(() => app.invoiceService.addPayment(id, bad)).toThrow();   // 1000 + 3500.01 > 4500
    expect(app.invoiceService.get(id).payments).toHaveLength(1);
    expect(app.invoiceService.get(id).paymentMade).toBe('1000.00');
  });
  it('H5 an amount paid before this feature becomes one "Earlier payments" entry', () => {
    const { app, id } = issued();
    app.invoiceService.recordPayment(id, '1000');
    expect(app.invoiceService.get(id).payments).toEqual([]);          // nothing is rewritten until the list is changed
    const a = app.invoiceService.addPayment(id, pay('500'));
    expect(a.payments.map(p => [p.method, p.amount])).toEqual([['Earlier payments', '1000.00'], ['EFT', '500.00']]);
    expect([a.paymentMade, a.balanceDue]).toEqual(['1500.00', '3000.00']);
  });
  it('H6 draft and cancelled invoices take no payments; an unknown payment id is refused', () => {
    const app = memoryApp();
    const inv = app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id);
    expect(() => app.invoiceService.addPayment(inv.id, pay('100'))).toThrow(/issue/i);
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    expect(() => app.invoiceService.removePayment(inv.id, 'nope')).toThrow();
    app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect(() => app.invoiceService.addPayment(inv.id, pay('100'))).toThrow(/cancel/i);
  });
  it('H7 an over-limit payment says so in words that fit a list of payments, with the balance', () => {
    const { app, id } = issued();
    app.invoiceService.addPayment(id, pay('1000'));
    expect(() => app.invoiceService.addPayment(id, pay('3500.01'))).toThrow(/more than the invoice total/i);
    expect(() => app.invoiceService.addPayment(id, pay('3500.01'))).toThrow(/3\D?500\.00/);
    expect(() => app.invoiceService.addPayment(id, pay('3500.01'))).not.toThrow(/Payment made cannot exceed/);
  });
});
