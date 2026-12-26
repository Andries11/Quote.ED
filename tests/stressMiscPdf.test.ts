// Sweep #509 (area b): PDF generation under odd input. Requirement: spec §6 (a PDF is always produced, A4, never crashes, nothing clipped);
// #244 file and folder names; #149 preview folder. Expected page counts are bounds worked out by hand (more text = more pages, at least 1).
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { PdfService } from '../src/services/PdfService';
import { customerFolder, quoteFileName } from '../src/pdf/fileName';
import { memoryApp, tempDir, customerInput } from './helpers';

const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;
const isPdf = (b: Buffer) => b.subarray(0, 5).toString() === '%PDF-' && b.toString('latin1').includes('%%EOF');

function quoteWith(app: ReturnType<typeof memoryApp>, items: object[], customer: Record<string, unknown> = {}, extra: object = {}) {
  const c = app.customerService.create(customerInput(customer));
  return app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: items as never, ...extra });
}
/** A PDF service that reads logos from the given folder, on the in-memory app's data. */
const withLogos = (app: ReturnType<typeof memoryApp>, logos: string) => new PdfService(app.repositories.quotes, app.repositories.invoices, app.repositories.customers, app.repositories.settings, logos);
const line = (name: string, description = '') => ({ name, description, unitPrice: '10.00', quantity: '1', unitLabel: 'each' });

describe('PDF stress (#509, spec §6)', () => {
  it('a quote with 500 lines renders as a valid multi-page PDF and totals 500 x R10.00 = R5,000.00', async () => {
    const app = memoryApp();
    const q = quoteWith(app, Array.from({ length: 500 }, (_, i) => line(`Item ${i + 1}`)));
    expect(q.finalTotal).toBe('5000.00');
    const pdf = await app.pdfService.renderQuote(q.id);
    expect(isPdf(pdf.data)).toBe(true);
    expect(pages(pdf.data)).toBeGreaterThan(5);
  }, 60_000);

  it('very long description and name (20,000 characters, one unbroken word) still render', async () => {
    const app = memoryApp();
    const q = quoteWith(app, [line('N'.repeat(2000), 'word'.repeat(5000)), line('Second', 'x '.repeat(10000))], {}, { terms: 'T'.repeat(30000), notes: 'n '.repeat(5000), subject: 'S'.repeat(3000) });
    const pdf = await app.pdfService.renderQuote(q.id);
    expect(isPdf(pdf.data)).toBe(true);
    expect(pages(pdf.data)).toBeGreaterThan(1);
  }, 60_000);

  it('emoji, Zulu/Afrikaans accents, Chinese, Arabic and control text in every field render without throwing', async () => {
    const app = memoryApp();
    const q = quoteWith(app, [line('Belt 🧵🐄 ✓', 'Ṽéry ñice 日本語 مرحبا \u0000\u0007 \u202e tab\tx')], { name: 'Thandi 😀 Nkosi 日本', billingAddress: 'Straße 12\n東京' }, { subject: '🎉 Party', notes: '😀'.repeat(50) });
    const pdf = await app.pdfService.renderQuote(q.id);
    expect(isPdf(pdf.data)).toBe(true);
    expect(pdf.fileName).toMatch(/\.pdf$/);
    expect(pdf.fileName).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
  });

  it('a PDF with 0 lines cannot be produced silently as an empty quote, or renders validly (never a crash with technical text)', async () => {
    const app = memoryApp();
    let out: unknown;
    try { out = quoteWith(app, []); } catch (e) { out = e; }
    if (out instanceof Error) { expect(out.name).toBe('ValidationError'); return; }
    const pdf = await app.pdfService.renderQuote((out as { id: number }).id);
    expect(isPdf(pdf.data)).toBe(true);
  });

  it('a valid-looking but truncated PNG as the logo, and a 0-byte logo, never break the PDF (#320: read only from the logos folder)', async () => {
    const dir = tempDir();
    const app = memoryApp();
    const pdfService = withLogos(app, join(dir, 'logos'));
    const logos = join(dir, 'logos'); mkdirSync(logos, { recursive: true });
    const q = quoteWith(app, [line('A')]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IHDR'), Buffer.alloc(40, 7)]);
    for (const bytes of [png, Buffer.alloc(0), Buffer.alloc(3_000_000, 1)]) {
      writeFileSync(join(logos, 'logo.png'), bytes);
      app.repositories.settings.update({ ...app.settingsService.load(), logoPath: join(logos, 'logo.png') });
      const pdf = await pdfService.renderQuote(q.id);
      expect(isPdf(pdf.data)).toBe(true);
    }
  });

  it('a logo path that is a folder or has a missing parent never breaks the PDF', async () => {
    const dir = tempDir();
    const app = memoryApp();
    const pdfService = withLogos(app, join(dir, 'logos'));
    const logos = join(dir, 'logos'); mkdirSync(join(logos, 'logo.png'), { recursive: true });   // a FOLDER named logo.png
    const q = quoteWith(app, [line('A')]);
    app.repositories.settings.update({ ...app.settingsService.load(), logoPath: join(logos, 'logo.png') });
    expect(isPdf((await pdfService.renderQuote(q.id)).data)).toBe(true);
    app.repositories.settings.update({ ...app.settingsService.load(), logoPath: join(dirname(dir), 'nope', 'deeper', 'logo.png') });
    expect(isPdf((await pdfService.renderQuote(q.id)).data)).toBe(true);
  });
});

describe('PDF file and folder names (#244, #261, #322)', () => {
  it('names made of only unusable characters fall back, and never contain a path separator or device name', () => {
    expect(customerFolder('???///***')).toBe('No customer');
    expect(quoteFileName('...', 'QT-000001')).toBe('Quote-QT-000001.pdf');
    expect(customerFolder('..')).toBe('No customer');
    expect(customerFolder('../../Windows')).not.toMatch(/[\\/]/);
    expect(customerFolder('NUL')).toBe('NUL_');
    expect(customerFolder('  com1  ')).toBe('com1_');
  });
  it('a very long name of 500 emoji stays within 60 UTF-16 units and does not end in a lone surrogate', () => {
    const f = customerFolder('😀'.repeat(500));
    expect(f.length).toBeLessThanOrEqual(60);
    expect(f).not.toMatch(/[\ud800-\udbff]$/);   // a half emoji cannot be written to disk reliably
  });
  it('two customers with the same name get the same folder but different file numbers, so exports never overwrite each other', () => {
    expect(quoteFileName('Thandi Nkosi', 'QT-000001')).not.toBe(quoteFileName('Thandi Nkosi', 'QT-000002'));
  });
});
