import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Scenario } from '../lib/types.ts';
import type { AppSession } from '../lib/Session.ts';
import { createCustomer, createProduct, fillQuote, issueQuote, makeInvoice, mainText, recordPayment } from '../lib/ui.ts';
import { assertNoTaxWording, pdfText } from '../lib/pdfText.ts';

type S = Scenario<AppSession>;

export const s05: S = { id: 'S05', title: 'Quote: product fills defaults, the discount calculates (10 x R450 less 10% = R4,050), issue locks it', run: async c => {
  const { win } = c.session;
  await c.step('set up a customer and a product', async () => { await createCustomer(win, 'Quote Customer'); await createProduct(win, 'Quote Belt'); });
  await c.step('picking the product fills price and production time; totals come out right', async () => {
    await fillQuote(win, { customer: 'Quote Customer', item: 'Quote Belt', qty: '10', discountType: 'PERCENT', discountValue: '10', expectTotal: 'R4,050.00' });
    assert.equal(await win.inputValue('.item-row input[aria-label="Unit price"]'), '450.00');
    assert.equal(await win.inputValue('#qb-productionValue'), '14');
    const totals = await win.textContent('.totals-host');
    assert.match(totals!, /R4,500\.00/, 'sub total R4,500.00');
    assert.match(totals!, /R450\.00/, 'discount R450.00');
    await c.session.shot('quote-builder');
  });
  await c.step('zero quantity is refused with a friendly message and the form keeps its data', async () => {
    await win.fill('.item-row input[aria-label=Quantity]', '0');
    await win.click('button:has-text("Save draft")');
    await win.waitForSelector('.toast-err:has-text("greater than zero")');
    assert.equal(await win.inputValue('.item-row input[aria-label=Item]'), 'Quote Belt');
    await win.fill('.item-row input[aria-label=Quantity]', '10');
    await win.waitForSelector('.totals-host:has-text("R4,050.00")');
  });
  await c.step('save as a draft', async () => { await win.click('button:has-text("Save draft")'); await win.waitForSelector('.toast-ok:has-text("Draft QT-")'); });
  await c.step('issue it: the quote is locked and keeps its values', async () => {
    await issueQuote(win);
    const text = await mainText(win);
    assert.match(text, /R4,050\.00/);
    assert.match(text, /14 days/);
    assert.equal(await win.locator('a:has-text("Edit draft")').count(), 0, 'an issued quote cannot be edited');
    assert.match(await win.textContent('h1') ?? '', /Issued/);
    await c.session.shot('quote-issued');
  });
} };

export const s06: S = { id: 'S06', title: 'Quote to invoice: identical values, linked to the quote, no second conversion', run: async c => {
  const { win } = c.session;
  await c.step('build, issue, accept and convert a quote', async () => { await makeInvoice(win, 'Convert Customer', 'Convert Belt'); });
  await c.step('the invoice carries exactly the quote\'s numbers', async () => {
    const text = await mainText(win);
    assert.match(text, /Total\s*R4,050\.00/);
    assert.match(text, /Discount\s*\(-\) R450\.00/);
    assert.match(text, /Balance due\s*R4,050\.00/);
    assert.match(await win.textContent('h1') ?? '', /INV-\d+/);
    await c.session.shot('invoice-from-quote');
  });
  await c.step('the source quote now says Invoiced and no longer offers conversion', async () => {
    await win.click('a:has-text("View source quote")');
    await win.waitForSelector('h1:has-text("QT-")');
    assert.match(await win.textContent('h1') ?? '', /Invoiced/);
    assert.equal(await win.locator('button:has-text("Convert to invoice")').count(), 0);
  });
} };

export const s07: S = { id: 'S07', title: 'Invoice payments: partial, overpayment refused, then paid in full', run: async c => {
  const { win } = c.session;
  await c.step('create an invoice and issue it', async () => {
    await makeInvoice(win, 'Payment Customer', 'Payment Belt');
    await win.click('button:has-text("Issue invoice")');
    await win.waitForSelector('h1:has-text("Issued")');
  });
  await c.step('a partial payment of R1,000 leaves R3,050.00 due and marks it partially paid', async () => {
    await recordPayment(win, '1000');
    await win.waitForSelector('h1:has-text("Partially paid")');
    assert.match(await mainText(win), /Balance due\s*R3,050\.00/);
  });
  await c.step('an overpayment is refused with a friendly message and changes nothing', async () => {
    await recordPayment(win, '99999');
    // Wording since payment history (#178, #562): "The payments would add up to R100,999.00, which is more than the invoice total of R4,050.00. R3,050.00 was still due before this change."
    // The numbers are worked out by hand: R1,000 paid + R99,999 = R100,999; the invoice is R4,050; R4,050 - R1,000 = R3,050 was still due (#594).
    await win.waitForSelector('.toast-err:has-text("more than the invoice total of R4,050.00")');
    assert.match(await win.textContent('.toast-err') ?? '', /R3,050\.00 was still due before this change/);
    await win.click('.modal button:has-text("Cancel")');
    assert.match(await mainText(win), /Balance due\s*R3,050\.00/);
  });
  // Payments add up since payment history (#178): R1,000 is already paid, so the rest is R4,050 - R1,000 = R3,050 (typing R4,050 again would be an overpayment). (#594)
  await c.step('paying the remaining R3,050 marks it paid with nothing due', async () => {
    await recordPayment(win, '3050');
    await win.waitForSelector('h1:has-text("Paid"):not(:has-text("Partially"))');   // has-text("Paid") alone also matches "Partially paid"

    assert.match(await mainText(win), /Balance due\s*R0\.00/);
    await c.session.shot('invoice-paid');
  });
} };

export const s08: S = { id: 'S08', title: 'PDFs: quote and invoice save as real documents with the right content and no VAT or tax', run: async c => {
  const { win } = c.session;
  const invoicePdf = join(c.session.userData, 'smoke-invoice.pdf');
  const quotePdf = join(c.session.userData, 'smoke-quote.pdf');
  await c.step('create an invoice', async () => { await makeInvoice(win, 'Pdf Customer', 'Pdf Belt'); });
  await c.step('download the invoice PDF: a real file with the right content', async () => {
    await c.session.stubSave(invoicePdf);
    await win.click('button:has-text("Download PDF")');
    await win.waitForSelector('.toast-ok:has-text("PDF saved")');
    assert.ok(existsSync(invoicePdf) && statSync(invoicePdf).size > 2000, 'file exists and has real content');
    const { pages, text } = await pdfText(invoicePdf);
    c.note(`invoice PDF: ${pages} page(s), ${text.length} characters`);
    for (const must of ['INVOICE', 'Pdf Customer', 'R4,050.00', 'Balance Due']) assert.ok(text.includes(must), `invoice PDF contains "${must}"`);
    assertNoTaxWording(text, 'the invoice PDF');
  });
  await c.step('download the quote PDF: a real file with the right content', async () => {
    await win.click('a:has-text("View source quote")');
    await win.waitForSelector('h1:has-text("QT-")');
    await c.session.stubSave(quotePdf);
    await win.click('button:has-text("Download PDF")');
    await win.waitForSelector('.toast-ok:has-text("PDF saved")');
    const { text } = await pdfText(quotePdf);
    for (const must of ['QUOTE', 'Pdf Customer', 'R4,050.00', 'Expected production time', '14 days']) assert.ok(text.includes(must), `quote PDF contains "${must}"`);
    assertNoTaxWording(text, 'the quote PDF');
  });
} };
