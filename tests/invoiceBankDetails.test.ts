// Ticket #319 (owner decision, 26 Dec 2026: "use today's details from Settings"). Requirements:
//   K1 A new invoice prints the banking details from Settings AT THE MOMENT IT IS CREATED, even when the quote was issued before they were filled in.
//   K2 Only the banking details change: the invoice keeps the quote's other seller details (business name) and the customer copy.
//   K3 The invoice then keeps what it was created with: a later change in Settings does not reach it (documents are frozen once made).
//   K4 The quote itself still prints the details it was issued with (here: none).
import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp } from './helpers';

describe('invoice banking details (#319)', () => {
  it('K1-K4 an invoice made after the bank details were added shows them; the quote and later changes do not', () => {
    const app = memoryApp();
    const s0 = app.settingsService.load();
    app.settingsService.update({ ...s0, businessName: 'Old Name Leather', bankName: '', bankAccountOwner: '', bankAccountNumber: '', bankAccountType: '', bankBranchCode: '', bankingDetails: '' });
    const { quote } = acceptedQuote(app);                                       // issued while no bank details were set
    app.settingsService.update({ ...app.settingsService.load(), businessName: 'New Name Leather', bankName: 'Example Bank', bankAccountOwner: 'Mrs E Example', bankAccountNumber: '1234567890', bankAccountType: 'Savings', bankBranchCode: '123456' });
    const inv = app.invoiceService.convertFromQuote(quote.id);
    const banking = (m: { sections: { heading?: string; title?: string; text?: string; body?: string }[] }) => JSON.stringify(m.sections);
    expect(banking(app.pdfService.invoiceModel(inv.id) as never)).toContain('Example Bank');       // K1
    expect(banking(app.pdfService.invoiceModel(inv.id) as never)).toContain('1234567890');
    expect(app.invoiceService.get(inv.id).sellerSnapshot.businessName).toBe('Old Name Leather');   // K2
    app.settingsService.update({ ...app.settingsService.load(), bankName: 'Changed Bank' });
    expect(banking(app.pdfService.invoiceModel(inv.id) as never)).not.toContain('Changed Bank');   // K3
    expect(banking(app.pdfService.quoteModel(quote.id) as never)).not.toContain('Example Bank');   // K4
  });
});
