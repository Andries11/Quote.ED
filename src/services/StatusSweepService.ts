import type { QuoteRepository } from '../repositories/QuoteRepository';
import type { InvoiceRepository } from '../repositories/InvoiceRepository';
import type { Clock } from '../domain/Clock';

/** How many documents a sweep changed. */
export interface SweepResult { quotesExpired: number; invoicesOverdue: number }

/** Keeps the Expired and Overdue statuses up to date by itself (ticket #179, owner decision): run at start-up and from time to time. */
export class StatusSweepService {
  /**
   * @param quotes where quotes are stored
   * @param invoices where invoices are stored
   * @param clock the time source (replaceable in tests)
   */
  constructor(private readonly quotes: QuoteRepository, private readonly invoices: InvoiceRepository, private readonly clock: Clock) {}

  /**
   * Expires issued quotes past their expiry day and marks unpaid invoices past their due day overdue. Running it again changes nothing.
   * @returns how many quotes and invoices were changed
   */
  run(): SweepResult {
    const today = this.clock.today();
    return { quotesExpired: this.quotes.expireIssued(today), invoicesOverdue: this.invoices.markOverdue(today) };
  }
}
