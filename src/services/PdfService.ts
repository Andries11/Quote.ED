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
    return this.safeLogo(this.builder.forQuote(q, this.settings.get(), live));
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
    return this.safeLogo(this.builder.forInvoice(inv));
  }

  /**
   * Leaves out a logo whose path is not inside the app's logos folder, judged from the text before any file is touched (#320). The frozen copy on
   * an issued document is not changed; the PDF is simply drawn without the logo.
   * @param model the document as built
   * @returns the same document, with the logo path emptied when it lies outside the logos folder
   */
  private safeLogo(model: DocumentViewModel): DocumentViewModel {
    return model.logoPath && !isInsideFolder(model.logoPath, this.logosFolder) ? { ...model, logoPath: '' } : model;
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
