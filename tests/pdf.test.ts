import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptedQuote, memoryApp, seedQuote, tempDir } from './helpers';

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe('PDF generation (spec §6)', () => {
  it('renders a valid A4 quote PDF named after its customer (#244)', async () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    const pdf = await app.pdfService.renderQuote(quote.id);
    expect(pdf.fileName).toBe('Thandi-Nkosi-QT-000001.pdf');   // customer name and number (#244; was Quote-QT-000001.pdf)
    expect(pdf.data.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.data.toString('latin1')).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(pageCount(pdf.data)).toBe(1);
  });

  it('renders an invoice PDF named Invoice-INV-000001.pdf', async () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    const pdf = await app.pdfService.renderInvoice(inv.id);
    expect(pdf.fileName).toBe('Thandi-Nkosi-INV-000001.pdf');   // #244; was Invoice-INV-000001.pdf
    expect(pdf.data.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('quote model carries seller, customer, items, production time and totals matching the stored quote', () => {
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), businessName: 'Hide Co', salesPerson: 'Sipho', defaultDepositText: '50% deposit' });
    const { quote } = seedQuote(app, { discountType: 'PERCENT', discountValue: '10', subject: 'Staff belts' });
    const m = app.pdfService.quoteModel(quote.id);
    expect(m.sellerLines[0]).toBe('Hide Co');
    expect(m.billTo[0]).toBe('Thandi Nkosi');
    expect(m.subject).toBe('Staff belts');
    expect(m.highlight).toEqual({ label: 'Expected production time', value: '14 days' });
    expect(m.meta).toContainEqual(['Sales Person', 'Sipho']);
    expect(m.items[0]).toMatchObject({ no: '1', text: 'Leather Belt', qty: '10 each', rate: 'R450.00', amount: 'R4,500.00' });
    expect(m.totals.map(t => [t.label, t.value])).toEqual([['Sub Total', 'R4,500.00'], ['Discount (10%)', '(-) R450.00'], ['Total', 'R4,050.00']]);
    expect(m.sections.map(s => s.heading)).toContain('Deposit');
  });

  it('invoice model shows payment made and balance due', () => {
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), bankingDetails: 'FNB 62000' });
    const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    app.invoiceService.recordPayment(inv.id, '1000');
    const m = app.pdfService.invoiceModel(inv.id);
    expect(m.totals.map(t => [t.label, t.value])).toEqual([['Sub Total', 'R4,500.00'], ['Total', 'R4,500.00'], ['Payment Made', '(-) R1,000.00'], ['Balance Due', 'R3,500.00']]);
    expect(m.meta).toContainEqual(['Terms', 'Due on receipt']);
    expect(m.sections.find(s => s.heading === 'Banking Details')?.text).toBe('FNB 62000');
  });

  it('paginates long quotes onto several pages without crashing', async () => {
    const app = memoryApp();
    const c = app.customerService.create({ name: 'Bulk Buyer', companyName: '', phone: '', email: '', billingAddress: '', shippingAddress: '' });
    const items = Array.from({ length: 70 }, (_, i) => ({ name: `Item ${i + 1}`, description: 'A long description line. '.repeat(i % 7 === 0 ? 12 : 1), unitPrice: '10', quantity: '2' }));
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'FIXED', discountValue: '100', items, terms: 'Long terms. '.repeat(120), notes: 'Notes' });
    const pdf = await app.pdfService.renderQuote(q.id);
    expect(pageCount(pdf.data)).toBeGreaterThan(2);
    if (process.env.WRITE_SAMPLE_PDFS) writeFileSync(join(process.env.WRITE_SAMPLE_PDFS, 'sample-long.pdf'), pdf.data);
  });

  it('survives a missing or corrupt logo', async () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    const bad = join(tempDir(), 'logo.png');
    writeFileSync(bad, 'not really a png');
    app.repositories.settings.update({ ...app.settingsService.load(), logoPath: bad });
    await expect(app.pdfService.renderQuote(quote.id)).resolves.toBeTruthy();
    app.repositories.settings.update({ ...app.settingsService.load(), logoPath: '/gone/logo.png' });
    await expect(app.pdfService.renderQuote(quote.id)).resolves.toBeTruthy();
  });

  it('writes sample PDFs for visual review when asked', async () => {
    const dir = process.env.WRITE_SAMPLE_PDFS;
    if (!dir) return;
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), businessName: 'Hide & Seek Leatherworks', contactName: 'Sipho Dlamini', phone: '021 555 0199', email: 'orders@hideandseek.example', address: '7 Tannery Lane\nWoodstock, Cape Town\n7925', salesPerson: 'Sipho Dlamini', bankingDetails: 'Bank: FNB\nAccount name: Hide & Seek Leatherworks\nAccount no: 6200 0000 000\nBranch: 250655', defaultTerms: 'Prices are final and include everything quoted.\nProduction starts once the deposit is received.', defaultDepositText: 'A 50% deposit is required before production begins.' });
    const c = app.customerService.create({ name: 'Thandi Nkosi', companyName: 'Nkosi Saddlery', phone: '082 555 0100', email: 'thandi@example.com', billingAddress: '12 Tannery Rd\nPaarl\n7646', shippingAddress: '40 Depot Street\nStellenbosch\n7600' });
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', subject: 'Custom saddle bags and belts', productionValue: '3', productionUnit: 'weeks', discountType: 'PERCENT', discountValue: '10',
      items: [{ name: 'Saddle bag', description: 'Full-grain veg-tan, brass hardware, hand stitched', unitPrice: '2850', quantity: '4', unitLabel: 'each' }, { name: 'Leather belt', description: '40mm, solid brass buckle', unitPrice: '450', quantity: '10', unitLabel: 'each' }] });
    app.quoteService.issue(q.id); app.quoteService.changeStatus(q.id, 'ACCEPTED');
    writeFileSync(join(dir, 'sample-quote.pdf'), (await app.pdfService.renderQuote(q.id)).data);
    const inv = app.invoiceService.convertFromQuote(q.id);
    app.invoiceService.changeStatus(inv.id, 'ISSUED'); app.invoiceService.recordPayment(inv.id, '5000');
    writeFileSync(join(dir, 'sample-invoice.pdf'), (await app.pdfService.renderInvoice(inv.id)).data);
  });
});
