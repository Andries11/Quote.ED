// Ticket #418: an issued quote or invoice keeps the business details as they were when it was issued, including the full path of the logo on
// the PC that issued it, for example C:\Users\<name>\AppData\Roaming\...\data\logos\logo.png. Since #320 a PDF reads a logo only from this
// PC's own logos folder, so on every other PC of a sync group the same document printed without a logo. Fix with no data change: an issued
// document uses the logo file of the same name in this PC's own logos folder. Requirements:
//   L1 a quote and its invoice issued on PC A and synced to PC B print B's own logo file of the same name on B, and A's on A; the copy frozen
//      at issue is not changed. "Choose logo" names a PC's copy logo.png, logo.jpg or logo.jpeg (FileActions.pickLogo: "logo" plus the
//      picked file's extension, and the picker offers png, jpg and jpeg), so each of those names counts
//   L2 a PC with no logo prints none, as before
//   L3 #320 still holds: a frozen network or device path is never followed, not even to this PC's file of the same name, and a name that
//      "Choose logo" never gives prints no logo, so nothing outside this PC's logos folder is ever read
//   L4 a draft still prints this PC's own live logo
//   L5 (#428) a frozen logo name this PC does not have (PC A chose a PNG, this PC only has logo.jpg, or the main PC changed its logo type and
//      the old file was removed) prints this PC's own logo instead of none; a PC with no logo still prints none; a frozen name this PC
//      does have still wins over another file; #320 still holds (a network or odd name never falls back to anything)
// Two real data folders, each with its own logos folder, so this file runs in the database-file pool (tests/db-file-tests.json, #311).
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { DATABASE_FILE, logosFolderOf } from '../src/main/dataFolder';
import { SyncRepository } from '../src/repositories/SyncRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { acceptedQuote, fileApp, seedQuote, tempDir } from './helpers';

/** A real 1 x 1 pixel PNG, so a PDF that finds the file really draws it. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/**
 * Whether a PDF draws a picture. The logo is the only picture a quote or invoice has (DocumentPdfRenderer).
 * @param pdf the PDF bytes
 * @returns true when the PDF holds an image
 */
const drawsLogo = (pdf: Buffer): boolean => pdf.toString('latin1').includes('/Subtype /Image');

/**
 * The logo path frozen on a document issued on another PC, written as that Windows PC wrote it (the ticket's example).
 * @param name the logo's file name
 * @returns the full path on that PC
 */
const elsewhere = (name: string): string => `C:\\Users\\Andries\\AppData\\Roaming\\Leather Quoting System\\data\\logos\\${name}`;

/**
 * One shop PC: its database in its own data folder, so its logos folder is <data folder>/logos, as in the installed app.
 * @param logo the file "Choose logo" stored in that folder, which the settings point at; null for a PC with no logo
 * @returns the app, its logos folder and its side of the sync exchange
 */
function pc(logo: string | null) {
  const app = fileApp(join(tempDir(), DATABASE_FILE));
  const logos = logosFolderOf(app.database.path);
  mkdirSync(logos, { recursive: true });
  if (logo) {
    writeFileSync(join(logos, logo), PNG);
    app.settingsService.update({ ...app.settingsService.load(), logoPath: join(logos, logo) });
  }
  const repo = new SyncRepository(app.database);
  return { app, logos, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0') };
}

/**
 * PC A (its logo is logo.png) issues the 10 x R450 quote, invoices it and starts a draft. PC B joins the group (its own data cleared, as Join
 * does) and pulls them as over the wire, where only JSON travels.
 * @param bLogo the logo B has, or null
 * @returns both PCs, the documents on A, and their row numbers on B
 */
async function syncedToB(bLogo: string | null) {
  const a = pc('logo.png');
  const { quote, customer, product } = acceptedQuote(a.app);
  const invoice = a.app.invoiceService.convertFromQuote(quote.id);
  const draft = a.app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }] });
  const b = pc(bLogo);
  b.repo.prepareForJoin();
  expect(await b.ex.pullFrom(async q => JSON.parse(JSON.stringify(a.ex.answer(q))))).toMatchObject({ problems: [], waiting: 0 });
  const quoteOnB = (n: string) => b.app.quoteService.search('').find(x => x.quoteNumber === n)!.id;
  const invoiceOnB = b.app.invoiceService.search('').find(x => x.invoiceNumber === invoice.invoiceNumber)!.id;
  return { a, b, quote, invoice, onB: { quote: quoteOnB(quote.quoteNumber), draft: quoteOnB(draft.quoteNumber), invoice: invoiceOnB } };
}

/** @param p a logo path as the model carries it @returns true when it names a file that exists */
const drawsLogoModel = (p: string): boolean => p !== '' && existsSync(p);

describe('a document issued on another PC prints this PC\'s own logo (#418)', () => {
  it('L1 the quote and invoice issued on A print B\'s own logo.png on B and A\'s on A; the frozen copies are not changed', async () => {
    const { a, b, quote, invoice, onB } = await syncedToB('logo.png');
    const aLogo = join(a.logos, 'logo.png'), bLogo = join(b.logos, 'logo.png');
    expect(b.app.pdfService.quoteModel(onB.quote).logoPath).toBe(bLogo);
    expect(b.app.pdfService.invoiceModel(onB.invoice).logoPath).toBe(bLogo);
    expect(drawsLogo((await b.app.pdfService.renderQuote(onB.quote)).data)).toBe(true);
    expect(drawsLogo((await b.app.pdfService.renderInvoice(onB.invoice)).data)).toBe(true);
    expect(a.app.pdfService.quoteModel(quote.id).logoPath).toBe(aLogo);
    expect(a.app.pdfService.invoiceModel(invoice.id).logoPath).toBe(aLogo);
    expect(b.app.quoteService.get(onB.quote).sellerSnapshot?.logoPath, 'no data change: B keeps the path frozen on A').toBe(aLogo);
    expect(b.app.invoiceService.get(onB.invoice).sellerSnapshot.logoPath).toBe(aLogo);
  });

  it.each(['logo.png', 'logo.jpg', 'logo.jpeg'])('L1 a document frozen with another PC\'s %s uses the file of that name here', name => {
    const b = pc(name);
    const { quote } = seedQuote(b.app);
    b.app.repositories.settings.update({ ...b.app.settingsService.load(), logoPath: elsewhere(name) });   // the details as Andries's PC froze them
    b.app.quoteService.issue(quote.id);
    expect(b.app.pdfService.quoteModel(quote.id).logoPath).toBe(join(b.logos, name));
  });

  it('L2 a PC with no logo prints none, as before', async () => {
    const { a, b, quote, onB } = await syncedToB(null);
    expect(drawsLogo((await a.app.pdfService.renderQuote(quote.id)).data), 'A draws its own logo').toBe(true);
    expect(drawsLogo((await b.app.pdfService.renderQuote(onB.quote)).data)).toBe(false);
    expect(drawsLogo((await b.app.pdfService.renderInvoice(onB.invoice)).data)).toBe(false);
  });

  it.each([
    ['a network share', '\\\\server\\share\\logos\\logo.png'],
    ['a network share written with forward slashes', '//server/share/logos/logo.png'],
    ['a long-path device prefix', `\\\\?\\${elsewhere('logo.png')}`],
    ['a device path', '\\\\.\\pipe\\logos\\logo.png'],
    ['a name "Choose logo" never gives', elsewhere('company.png')],
    ['a ".." step as the name', elsewhere('..')],
  ])('L3 a frozen logo path that is %s prints no logo, even with logo.png here (#320)', (_name, frozen) => {
    const b = pc('logo.png');
    const { quote } = seedQuote(b.app);
    b.app.repositories.settings.update({ ...b.app.settingsService.load(), logoPath: frozen });   // as a hand-made backup could hold it
    b.app.quoteService.issue(quote.id);
    expect(b.app.quoteService.get(quote.id).sellerSnapshot?.logoPath).toBe(frozen);
    expect(b.app.pdfService.quoteModel(quote.id).logoPath).toBe('');
  });

  it('L4 a draft synced from A prints B\'s own live logo', async () => {
    const { b, onB } = await syncedToB('logo.jpg');
    expect(b.app.pdfService.quoteModel(onB.draft).logoPath).toBe(join(b.logos, 'logo.jpg'));
  });

  it.each([['logo.png', 'logo.jpg'], ['logo.jpg', 'logo.png'], ['logo.jpeg', 'logo.png']])('L5 a document frozen with %s prints this PC\'s %s when it has no file of that name (#428)', (frozenName, ownName) => {
    const b = pc(ownName);
    const { quote } = seedQuote(b.app);
    b.app.repositories.settings.update({ ...b.app.settingsService.load(), logoPath: elsewhere(frozenName) });
    b.app.quoteService.issue(quote.id);
    expect(b.app.pdfService.quoteModel(quote.id).logoPath).toBe(join(b.logos, ownName));
  });

  it('L5 a frozen name this PC does have wins over any other file, and a PC with no logo file still prints none', () => {
    const b = pc('logo.png');
    writeFileSync(join(b.logos, 'logo.jpg'), PNG);
    const { quote } = seedQuote(b.app);
    b.app.repositories.settings.update({ ...b.app.settingsService.load(), logoPath: elsewhere('logo.jpg') });
    b.app.quoteService.issue(quote.id);
    expect(b.app.pdfService.quoteModel(quote.id).logoPath).toBe(join(b.logos, 'logo.jpg'));
    const none = pc(null);
    const q2 = seedQuote(none.app).quote;
    none.app.repositories.settings.update({ ...none.app.settingsService.load(), logoPath: elsewhere('logo.png') });
    none.app.quoteService.issue(q2.id);
    expect(drawsLogoModel(none.app.pdfService.quoteModel(q2.id).logoPath)).toBe(false);
  });
});
