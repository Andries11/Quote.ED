// Shared fixtures for the PDF layout tests (ticket #71): the quotes and invoice that are rendered once per test file.
import { acceptedQuote, memoryApp } from './helpers';
import { PageText, readPdf } from './pdfLayoutHelpers';

export const A4 = { w: 595.28, h: 841.89 };
export const SAFE = 36; // 0.5 inch printable-area margin: nothing may be closer to a page edge than this, or it can be clipped when printed

// ---- fixtures ----
export const ITEMS = 70, LONG_DESC_EVERY = 7, TERMS_REPEATS = 120;
export const LONG_DESC = 'A long description line. ';

export async function longQuote() {
  const app = memoryApp();
  const c = app.customerService.create({ name: 'Bulk Buyer', companyName: '', phone: '', email: '', billingAddress: '1 Road', shippingAddress: '' });
  const items = Array.from({ length: ITEMS }, (_, i) => ({ name: `Item ${i + 1}`, description: LONG_DESC.repeat(i % LONG_DESC_EVERY === 0 ? 12 : 1).trim(), unitPrice: '10', quantity: '2' }));
  const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'FIXED', discountValue: '100', items, terms: 'Long terms. '.repeat(TERMS_REPEATS).trim(), notes: 'Please read the notes.' });
  return readPdf((await app.pdfService.renderQuote(q.id)).data);
}

export async function longAddressQuote() {
  const app = memoryApp();
  app.settingsService.update({ ...app.settingsService.load(), businessName: 'Hide & Seek Leatherworks', address: Array.from({ length: 6 }, (_, i) => `Seller address line ${i + 1}`).join('\n') });
  const billing = Array.from({ length: 10 }, (_, i) => `Billing address line number ${i + 1} with extra words to force wrapping across the column`).join('\n');
  const shipping = Array.from({ length: 8 }, (_, i) => `Shipping address line number ${i + 1} also quite long and wordy`).join('\n');
  const c = app.customerService.create({ name: 'Long Address Customer', companyName: 'Very Long Company Name (Pty) Ltd t/a Something Else Entirely', phone: '', email: '', billingAddress: billing, shippingAddress: shipping, deliveryMethod: 'COURIER' });
  const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', subject: 'A rather long subject line that goes on and on to test wrapping of the subject', discountType: 'NONE',
    items: [{ name: 'Saddle bag with a deliberately long product name to test wrapping in the item column', description: 'Describe '.repeat(60).trim(), unitPrice: '2850', quantity: '4' }], notes: 'Note '.repeat(80).trim() });
  return { pages: await readPdf((await app.pdfService.renderQuote(q.id)).data) };
}

/** Notes long enough to run right down to the bottom margin and flow onto further pages (spec 6.3(d): long notes, no clipping). */
export const NOTE_REPEATS = 500;
export async function overflowingNotesQuote() {
  const app = memoryApp();
  const c = app.customerService.create({ name: 'Notes Customer', companyName: '', phone: '', email: '', billingAddress: '1 Road', shippingAddress: '' });
  const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'One item', unitPrice: '10', quantity: '1' }], notes: 'Overflowing note text. '.repeat(NOTE_REPEATS).trim() });
  return readPdf((await app.pdfService.renderQuote(q.id)).data);
}

export async function invoicePdf() {
  const app = memoryApp();
  app.settingsService.update({ ...app.settingsService.load(), businessName: 'Hide & Seek Leatherworks', bankingDetails: 'FNB 6200 0000 000' });
  const { quote } = acceptedQuote(app, { discountType: 'PERCENT', discountValue: '10' });
  const inv = app.invoiceService.convertFromQuote(quote.id);
  app.invoiceService.changeStatus(inv.id, 'ISSUED');
  app.invoiceService.recordPayment(inv.id, '1000');
  return readPdf((await app.pdfService.renderInvoice(inv.id)).data);
}


export interface LayoutFixtures { long: PageText[]; addr: PageText[]; invoice: PageText[]; overflow: PageText[] }
/** Renders every fixture document.
 * @returns the text boxes of each page of the four documents */
export async function loadFixtures(): Promise<LayoutFixtures> {
  return { long: await longQuote(), addr: (await longAddressQuote()).pages, invoice: await invoicePdf(), overflow: await overflowingNotesQuote() };
}
