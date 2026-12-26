import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { CustomerRepository } from '../repositories/CustomerRepository';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { DocumentModelBuilder } from '../pdf/DocumentModelBuilder';
import { QuotePdfRenderer } from '../pdf/QuotePdfRenderer';
import { InvoicePdfRenderer } from '../pdf/InvoicePdfRenderer';
import { NotFoundError, ValidationError } from '../domain/errors';
import type { DocumentViewModel } from '../pdf/DocumentViewModel';
import { isInsideFolder } from '../infra/insideFolder';
import { STORED_LOGOS } from './LogoSharing';
import { existsSync } from 'node:fs';
import { join, win32 } from 'node:path';


/** A rendered document: its default file name, the customer folder it is offered in, whether it is a quote or an invoice, and the PDF bytes. */
export interface PdfResult { fileName: string; folder: string; kind: 'QUOTE' | 'INVOICE'; data: Buffer }

/** Preview and export are the same render; the shell decides whether to show or save the bytes. */
export class PdfService {
  /**
   * @param quotes where quotes are stored
   * @param invoices where invoices are stored
   * @param customers where customers are stored (a draft quote prints the live customer)
   * @param settings the business details printed on every document
   * @param logosFolder the app's own logos folder: a logo path outside it (live or frozen on a document) is never read (#320)
   * @param builder turns a quote or invoice into what the page shows (replaceable in tests)
   * @param quoteRenderer draws a quote PDF (replaceable in tests)
   * @param invoiceRenderer draws an invoice PDF (replaceable in tests)
   */
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly invoices: InvoiceRepository,
    private readonly customers: CustomerRepository,
    private readonly settings: SettingsRepository,
    private readonly logosFolder: string,
    private readonly builder = new DocumentModelBuilder(),
    private readonly quoteRenderer = new QuotePdfRenderer(),
    private readonly invoiceRenderer = new InvoicePdfRenderer(),
  ) {}

  /**
   * What a quote's PDF shows. A quote needs a customer before it can be previewed or saved (owner decision, #51).
   * @param quoteId the quote
   * @returns the document view model
   * @throws NotFoundError when there is no such quote
   */
  quoteModel(quoteId: number): DocumentViewModel {
    const q = this.quotes.get(quoteId);
    if (!q) throw new NotFoundError('Quote', quoteId);
    if (q.customerId == null && !q.customerSnapshot) throw new ValidationError('Select a customer before previewing or saving the PDF.', 'customerId'); // owner decision (#51)
    const live = q.customerId != null ? this.customers.get(q.customerId) : null;
    return this.safeLogo(this.builder.forQuote(q, this.settings.get(), live), q.sellerSnapshot != null);   // the builder prints the frozen copy when there is one
  }

  /**
   * What an invoice's PDF shows.
   * @param invoiceId the invoice
   * @returns the document view model
   * @throws NotFoundError when there is no such invoice
   */
  invoiceModel(invoiceId: number): DocumentViewModel {
    const inv = this.invoices.get(invoiceId);
    if (!inv) throw new NotFoundError('Invoice', invoiceId);
    return this.safeLogo(this.builder.forInvoice(inv), true);   // an invoice always prints the copy frozen at issue
  }

  /**
   * Chooses the logo file the PDF reads, judged from the path text before any file is touched: only a file in this PC's logos folder (#320).
   * An issued document keeps the logo path of the PC that issued it, so one issued on another PC of the group uses this PC's file of the same
   * name (#418); when this PC has no file of that name it prints its own logo of another type (#428). A network or device path, or a name "Choose logo" never gives, means no logo. The frozen copy is not changed.
   * @param model the document as built
   * @param frozen true when the logo path is the copy frozen on an issued document, false when it is this PC's live setting (a draft)
   * @returns the same document, with the logo path this PC reads, or an empty one when it prints without a logo
   */
  private safeLogo(model: DocumentViewModel, frozen: boolean): DocumentViewModel {
    const file = model.logoPath;
    if (!file || isInsideFolder(file, this.logosFolder)) return model;
    const name = win32.basename(file);   // Windows rules, as the issuing PC wrote it (they split on / too)
    const same = frozen && !/^[\\/]{2}/.test(file) && STORED_LOGOS.includes(name);   // \\server\share, \\?\ and \\.\ are never followed (#320)
    if (!same) return { ...model, logoPath: '' };
    const own = [name, ...STORED_LOGOS].find(n => existsSync(join(this.logosFolder, n)));   // #428: the PCs chose different file types, so print this PC's own logo rather than none
    return { ...model, logoPath: join(this.logosFolder, own ?? name) };
  }

  /**
   * Draws a quote as a PDF.
   * @param quoteId the quote
   * @returns the file name, customer folder and PDF bytes
   */
  async renderQuote(quoteId: number): Promise<PdfResult> {
    const model = this.quoteModel(quoteId);
    return { fileName: model.fileName, folder: model.folderName, kind: 'QUOTE', data: await this.quoteRenderer.render(model) };
  }

  /**
   * Draws an invoice as a PDF.
   * @param invoiceId the invoice
   * @returns the file name, customer folder and PDF bytes
   */
  async renderInvoice(invoiceId: number): Promise<PdfResult> {
    const model = this.invoiceModel(invoiceId);
    return { fileName: model.fileName, folder: model.folderName, kind: 'INVOICE', data: await this.invoiceRenderer.render(model) };
  }
}
