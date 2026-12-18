import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import type { Invoice, Quote } from '../domain/types';

export interface DashboardData {
  quoteCounts: Record<string, number>;
  invoiceCounts: Record<string, number>;
  recentQuotes: Quote[];
  recentInvoices: Invoice[];
}

/** The counts and recent documents shown on the Dashboard. */
export class DashboardService {
  /**
   * @param quotes where quotes are stored
   * @param invoices where invoices are stored
   */
  constructor(private readonly quotes: QuoteRepository, private readonly invoices: InvoiceRepository) {}

  /** @returns the number of quotes and invoices per status, and the five most recent of each */
  load(): DashboardData {
    return {
      quoteCounts: this.quotes.countByStatus(),
      invoiceCounts: this.invoices.countByStatus(),
      recentQuotes: this.quotes.search().slice(0, 5),
      recentInvoices: this.invoices.search().slice(0, 5),
    };
  }
}
