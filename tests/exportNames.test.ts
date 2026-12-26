// Tickets #244 (owner request): a downloaded quote or invoice is saved in its own customer folder with a dash-delimited name:
//   Documents\QuoteED\Exports\Quotes\Anandi Richter\Anandi-Richter-QT-000001.pdf
//   Documents\QuoteED\Exports\Invoices\Anandi Richter\Anandi-Richter-INV-000001.pdf
//   F1  File name = customer name with dashes for spaces, then the number
//   F2  Characters Windows does not allow are removed, so a name can never break the save or point to another folder
//   F3  No usable customer name: "Quote-<number>.pdf" / "Invoice-<number>.pdf" and the folder "No customer"
//   F4  An issued document uses the customer name frozen on it, not a later edit
//   F5  A very long name is shortened to 60 characters
//   F6  The folder keeps the customer's name as written (spaces kept), the same clean-up applies
//   F7  The save location is <exports>\Quotes|Invoices\<folder>
//   F8  Windows device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9; also with an extension) are not usable folder names (ticket #261)
//   F9  Also COM¹-³ and LPT¹-³, CONIN$ and CONOUT$, and spaces before the dot ("Con .Smith"), as CPython's ntpath.isreserved() lists them
//       from Microsoft's "Naming Files, Paths, and Namespaces" (ticket #322; COM0 and LPT0 stay allowed)
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { customerFolder, invoiceFileName, quoteFileName } from '../src/pdf/fileName';
import { exportFolder } from '../src/main/exportPath';
import { acceptedQuote, memoryApp, seedQuote } from './helpers';

describe('file and folder names (#244)', () => {
  it('F8: Windows reserved device names get a suffix in the folder name (#261)', () => {
    for (const n of ['Con', 'PRN', 'aux', 'Nul', 'COM1', 'com9', 'LPT1', 'lpt9']) expect(customerFolder(n)).toBe(`${n}_`);
    expect(customerFolder('Con.Smith')).toBe('Con_.Smith');   // owner decision on #530: the underscore goes after the device name, or the folder is still a device on Windows
  });
  it('F8: names that merely contain or resemble a device name are left alone (#261)', () => {
    for (const n of ['Connie', 'Aux Trading', 'COM10', 'COM0', 'Nulla', 'Anandi Richter']) expect(customerFolder(n)).toBe(n);
  });
  it('F9: the other device names CPython lists, and spaces before the dot, get the suffix too (#322)', () => {
    for (const n of ['COM¹', 'com²', 'COM³', 'LPT¹', 'lpt²', 'LPT³', 'CONIN$', 'conout$']) expect(customerFolder(n), n).toBe(`${n}_`);
    for (const [n, want] of [['Con .Smith', 'Con_ .Smith'], ['nul  .txt', 'nul_ .txt'], ['LPT³.doc', 'LPT³_.doc']]) expect(customerFolder(n), n).toBe(want);   // #530
  });
  it('F9: COM0, LPT0 and names that only start like a device name are still left alone (#322)', () => {
    for (const n of ['COM0', 'LPT0', 'CONIN', 'Conout Saddles', 'Con Smith', 'COM¹0', 'LPT⁴']) expect(customerFolder(n), n).toBe(n);
  });
  it('F1: dashes for spaces, then the number', () => {
    expect(quoteFileName('Anandi Richter', 'QT-000001')).toBe('Anandi-Richter-QT-000001.pdf');
    expect(invoiceFileName('Anandi Richter', 'INV-000001')).toBe('Anandi-Richter-INV-000001.pdf');
  });
  it('F2: forbidden characters are removed', () => {
    expect(quoteFileName('A/B\\C:D*E?F"G<H>I|J', 'QT-000001')).toBe('ABCDEFGHIJ-QT-000001.pdf');
    expect(quoteFileName('../../evil', 'QT-000001')).toBe('....evil-QT-000001.pdf');
    expect(quoteFileName('  Spaced   Name  ', 'QT-000001')).toBe('Spaced-Name-QT-000001.pdf');
    expect(customerFolder('../..')).toBe('No customer');
  });
  it('F3: no usable customer falls back', () => {
    for (const n of ['', null, undefined, '///']) {
      expect(quoteFileName(n, 'QT-000001')).toBe('Quote-QT-000001.pdf');
      expect(invoiceFileName(n, 'INV-000001')).toBe('Invoice-INV-000001.pdf');
      expect(customerFolder(n)).toBe('No customer');
    }
  });
  it('F5: a very long name is shortened to 60 characters', () => { expect(quoteFileName('x'.repeat(200), 'QT-000001')).toBe(`${'x'.repeat(60)}-QT-000001.pdf`); });
  it('F6: the folder keeps the name as written', () => {
    expect(customerFolder('Anandi Richter')).toBe('Anandi Richter');
    expect(customerFolder('  A/B  C ')).toBe('AB C');
    expect(customerFolder('Trailing dot.')).toBe('Trailing dot');
  });
  it('F7: quotes and invoices go to their own folder inside Exports', () => {
    expect(exportFolder('C:\\Docs\\QuoteED\\Exports', 'QUOTE', 'Anandi Richter')).toBe(join('C:\\Docs\\QuoteED\\Exports', 'Quotes', 'Anandi Richter'));
    expect(exportFolder('C:\\Docs\\QuoteED\\Exports', 'INVOICE', 'Anandi Richter')).toBe(join('C:\\Docs\\QuoteED\\Exports', 'Invoices', 'Anandi Richter'));
  });
});

describe('the real downloads (#244)', () => {
  it('F1: a quote PDF carries its name, folder and kind', async () => {
    const app = memoryApp(); const { quote } = seedQuote(app);
    const pdf = await app.pdfService.renderQuote(quote.id);
    expect([pdf.fileName, pdf.folder, pdf.kind]).toEqual(['Thandi-Nkosi-QT-000001.pdf', 'Thandi Nkosi', 'QUOTE']);
  });
  it('F4: the file name of an issued quote follows a later customer rename (owner decision #376)', async () => {
    const app = memoryApp(); const { quote, customer } = acceptedQuote(app);
    app.customerService.update(customer.id, { ...customer, name: 'Renamed Person' });
    const pdf = await app.pdfService.renderQuote(quote.id);
    expect([pdf.fileName, pdf.folder]).toEqual(['Renamed-Person-QT-000001.pdf', 'Renamed Person']);
  });
  it('F1: an invoice PDF is named the same way', async () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app);
    const pdf = await app.pdfService.renderInvoice(app.invoiceService.convertFromQuote(quote.id).id);
    expect([pdf.fileName, pdf.folder, pdf.kind]).toEqual(['Thandi-Nkosi-INV-000001.pdf', 'Thandi Nkosi', 'INVOICE']);
  });
});
