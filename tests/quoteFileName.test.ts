// Ticket #244 (owner request): when a quote is downloaded, its default file name is the customer name and the quote number.
//   F1  "<customer name> - <quote number>.pdf", e.g. "Thandi Nkosi - QT-000001.pdf"
//   F2  Characters Windows does not allow in a file name are removed, so a name can never break the save or point to another folder
//   F3  No customer on the quote falls back to "Quote-<number>.pdf"
//   F4  An issued quote uses the customer name frozen on it, not a later edit
//   F5  A very long name is shortened
//   F6  Invoices keep "Invoice-<number>.pdf" (only quotes were asked for)
import { describe, expect, it } from 'vitest';
import { quoteFileName } from '../src/pdf/fileName';
import { acceptedQuote, memoryApp, seedQuote } from './helpers';

describe('quote file name (#244)', () => {
  it('F1: customer name and quote number', () => { expect(quoteFileName('Thandi Nkosi', 'QT-000001')).toBe('Thandi Nkosi - QT-000001.pdf'); });
  it('F2: forbidden characters are removed', () => {
    expect(quoteFileName('A/B\\C:D*E?F"G<H>I|J', 'QT-000001')).toBe('ABCDEFGHIJ - QT-000001.pdf');
    expect(quoteFileName('../../evil', 'QT-000001')).toBe('....evil - QT-000001.pdf');
    expect(quoteFileName('  Spaced   Name  ', 'QT-000001')).toBe('Spaced Name - QT-000001.pdf');
  });
  it('F3: no customer, or a name that is only forbidden characters, falls back', () => {
    expect(quoteFileName('', 'QT-000001')).toBe('Quote-QT-000001.pdf');
    expect(quoteFileName(null, 'QT-000001')).toBe('Quote-QT-000001.pdf');
    expect(quoteFileName('///', 'QT-000001')).toBe('Quote-QT-000001.pdf');
  });
  it('F5: a very long name is shortened to 60 characters', () => { expect(quoteFileName('x'.repeat(200), 'QT-000001')).toBe(`${'x'.repeat(60)} - QT-000001.pdf`); });
});

describe('the real downloads (#244)', () => {
  it('F1: a saved quote PDF is named after its customer', async () => {
    const app = memoryApp(); const { quote } = seedQuote(app);
    expect((await app.pdfService.renderQuote(quote.id)).fileName).toBe('Thandi Nkosi - QT-000001.pdf');
  });
  it('F4: an issued quote keeps the name it was issued with', async () => {
    const app = memoryApp(); const { quote, customer } = acceptedQuote(app);
    app.customerService.update(customer.id, { ...customer, name: 'Renamed Person' });
    expect((await app.pdfService.renderQuote(quote.id)).fileName).toBe('Thandi Nkosi - QT-000001.pdf');
  });
  it('F6: invoices keep their name', async () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app, {});
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect((await app.pdfService.renderInvoice(inv.id)).fileName).toBe('Invoice-INV-000001.pdf');
  });
});
