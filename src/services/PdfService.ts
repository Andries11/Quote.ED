import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { CustomerRepository } from '../repositories/CustomerRepository';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { DocumentModelBuilder } from '../pdf/DocumentModelBuilder';
import { QuotePdfRenderer } from '../pdf/QuotePdfRenderer';
import { InvoicePdfRenderer } from '../pdf/InvoicePdfRenderer';
import { NotFoundError, ValidationError } from '../domain/errors';
import type { DocumentViewModel } from '../pdf/DocumentViewModel';

/** A rendered document: its default file name, the customer folder it is offered in, whether it is a quote or an invoice, and the PDF bytes. */
export interface PdfResult { fileName: string; folder: string; kind: 'QUOTE' | 'INVOICE'; data: Buffer }

/** Preview and export are the same render; the shell decides whether to show or save the bytes. */
export class PdfService {
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly invoices: InvoiceRepository,
    private readonly customers: CustomerRepository,
    private readonly settings: SettingsRepository,
    private readonly builder = new DocumentModelBuilder(),
    private readonly quoteRenderer = new QuotePdfRenderer(),
    private readonly invoiceRenderer = new InvoicePdfRenderer(),
  ) {}

  quoteModel(quoteId: number): DocumentViewModel {
    const q = this.quotes.get(quoteId);
    if (!q) throw new NotFoundError('Quote', quoteId);
    if (q.customerId == null && !q.customerSnapshot) throw new ValidationError('Select a customer before previewing or saving the PDF.', 'customerId'); // owner decision (#51)
    const live = q.customerId != null ? this.customers.get(q.customerId) : null;
    return this.builder.forQuote(q, this.settings.get(), live);
  }

  invoiceModel(invoiceId: number): DocumentViewModel {
    const inv = this.invoices.get(invoiceId);
    if (!inv) throw new NotFoundError('Invoice', invoiceId);
    return this.builder.forInvoice(inv);
  }

  async renderQuote(quoteId: number): Promise<PdfResult> {
    const model = this.quoteModel(quoteId);
    return { fileName: model.fileName, folder: model.folderName, kind: 'QUOTE', data: await this.quoteRenderer.render(model) };
  }

  async renderInvoice(invoiceId: number): Promise<PdfResult> {
    const model = this.invoiceModel(invoiceId);
    return { fileName: model.fileName, folder: model.folderName, kind: 'INVOICE', data: await this.invoiceRenderer.render(model) };
  }
}
