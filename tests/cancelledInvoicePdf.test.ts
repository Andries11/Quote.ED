// Ticket #317 (owner decision, 26 Dec 2026: "print CANCELLED, drop the Balance Due line"). Requirements:
//   X1 A cancelled invoice prints with the title "CANCELLED INVOICE" and has NO "Balance Due" line (its stored balance is R0.00 since #305,
//      which would read as settled).
//   X2 The amounts it was issued with still print: 10 x R450 = Total R4,500.00, and the R1,000.00 that was paid is still shown.
//   X3 Any other status prints exactly as before: title "INVOICE" with a Balance Due line (R4,500 - R1,000 = R3,500.00).
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';

function invoiceWithPayment() {
  const app = memoryApp();
  const q = acceptedQuote(app).quote;       // 10 x R450.00 = R4,500.00
  const inv = app.invoiceService.convertFromQuote(q.id);
  if (inv.status === 'DRAFT') app.invoiceService.changeStatus(inv.id, 'ISSUED');
  app.invoiceService.recordPayment(inv.id, '1000');
  return { app, id: inv.id };
}

describe('cancelled invoice PDF (#317)', () => {
  it('X3 an unpaid-in-full invoice prints as INVOICE with the balance due', () => {
    const { app, id } = invoiceWithPayment();
    const m = app.pdfService.invoiceModel(id);
    expect(m.title).toBe('INVOICE');
    expect(m.totals.find(t => t.label === 'Balance Due')?.value).toMatch(/3\D?500/);      // R4,500 - R1,000 = R3,500
  });
  it('X1/X2 a cancelled invoice says CANCELLED, has no Balance Due, and still shows the total and the payment', () => {
    const { app, id } = invoiceWithPayment();
    app.invoiceService.changeStatus(id, 'CANCELLED');
    const m = app.pdfService.invoiceModel(id);
    expect(m.title).toBe('CANCELLED INVOICE');
    expect(m.totals.map(t => t.label)).not.toContain('Balance Due');
    expect(m.totals.map(t => t.label)).toContain('Payment Made');
    expect(m.totals.find(t => t.label === 'Payment Made')?.value).toMatch(/1\D?000/);
    expect(m.totals.some(t => /4\D?500/.test(t.value))).toBe(true);
  });
});
