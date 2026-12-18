// Ticket #180, owner decision (comment on the ticket, 2026-12-17): "A zero balance makes more sense if it's cancelled ... the quote can be
// reference to the price." Requirements:
//   C1  cancelling an issued invoice sets its balance to 0.00; its total stays (10 x R450 = R4,500.00)
//   C2  cancelling a partly paid invoice sets its balance to 0.00 and keeps the record of what was paid (R1,000.00 of R4,500.00)
//   C3  cancelling a draft invoice sets its balance to 0.00
//   C4  the quote still holds the price after its invoice is cancelled
//   C5  a printed cancelled invoice shows a zero balance due
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';
import { DocumentModelBuilder } from '../src/pdf/DocumentModelBuilder';
import { MoneyFormatter } from '../src/domain/MoneyFormatter';

/** An accepted 10 x R450 quote converted to a draft invoice. */
function draftInvoice() {
  const app = memoryApp();
  const { quote } = acceptedQuote(app);
  const inv = app.invoiceService.convertFromQuote(quote.id);
  return { app, quote, inv };
}

describe('a cancelled invoice owes nothing (#180)', () => {
  it('C1: an issued invoice, once cancelled, has a balance of 0.00 and keeps its total', () => {
    const { app, inv } = draftInvoice();
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    expect(app.invoiceService.get(inv.id).balanceDue).toBe('4500.00');   // before: the whole R4,500.00 is owed
    const c = app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect([c.status, c.balanceDue, c.finalTotal, c.paymentMade]).toEqual(['CANCELLED', '0.00', '4500.00', '0.00']);
  });
  it('C2: a partly paid invoice, once cancelled, has a balance of 0.00 and still shows what was paid', () => {
    const { app, inv } = draftInvoice();
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    expect(app.invoiceService.recordPayment(inv.id, '1000').balanceDue).toBe('3500.00');   // 4500 - 1000
    const c = app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect([c.balanceDue, c.paymentMade, c.finalTotal]).toEqual(['0.00', '1000.00', '4500.00']);
  });
  it('C3: a draft invoice, once cancelled, has a balance of 0.00', () => {
    const { app, inv } = draftInvoice();
    expect(app.invoiceService.changeStatus(inv.id, 'CANCELLED').balanceDue).toBe('0.00');
  });
  it('C4: the quote still holds the price after its invoice is cancelled', () => {
    const { app, quote, inv } = draftInvoice();
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect(app.quoteService.get(quote.id).finalTotal).toBe('4500.00');
  });
  it('C5: the printed cancelled invoice shows a zero balance due', () => {
    const { app, inv } = draftInvoice();
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    const model = new DocumentModelBuilder().forInvoice(app.invoiceService.changeStatus(inv.id, 'CANCELLED'));
    const due = model.totals.find(t => t.label === 'Balance Due');
    expect(due?.value).toBe(new MoneyFormatter('ZAR').format('0.00'));
  });
});
