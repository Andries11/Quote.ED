import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import type { Invoice, Quote } from '../domain/types';

export interface DashboardData {
  quoteCounts: Record<string, number>;
  invoiceCounts: Record<string, number>;
  recentQuotes: Quote[];
  recentInvoices: Invoice[];
}

/** What the Job cards board shows (#346). */
export interface JobBoardData {
  /** Jobs in To do and In production. */
  open: Quote[];
  /** The newest Completed and Invoiced jobs, at most the limit asked for. */
  done: Quote[];
  /** How many Completed and Invoiced jobs there are in all. */
  doneTotal: number;
  /** The invoices made from the jobs in `done` (open jobs have none). */
  invoices: Invoice[];
}

/** How many finished jobs the board shows; the screen's COMPLETED_LIMIT must equal it (tests/jobBoardQuery.test.ts B5). */
export const JOB_BOARD_DONE_LIMIT = 10;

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

  /**
   * The jobs for the Job cards board, so the screen does not load every quote and invoice to show a few cards (#346).
   * @returns every open job, the newest finished jobs with how many there are in all, and only the invoices of the finished jobs shown
   */
  jobBoard(): JobBoardData {
    const { open, done, doneTotal } = this.quotes.jobBoard(JOB_BOARD_DONE_LIMIT);
    return { open, done, doneTotal, invoices: this.invoices.forQuotes(done.map(q => q.id)) };
  }
}
