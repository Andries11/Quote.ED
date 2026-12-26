import { Database } from '../infra/Database';
import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { SequenceRepository } from '../repositories/SequenceRepository';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { QuoteCalculator } from '../domain/QuoteCalculator';
import { StatusRules, INVOICEABLE_QUOTE_STATUSES } from '../domain/StatusRules';
import { Clock, addDays } from '../domain/Clock';
import { Money } from '../domain/Money';
import { NotFoundError, ValidationError } from '../domain/errors';
import type { Invoice, InvoiceStatus } from '../domain/types';

/** Invoices: made once from an accepted quote, then issued, paid (in part or in full) or cancelled. Payments are tracked by hand; nothing is sent anywhere. */
export class InvoiceService {
  /**
   * @param database the connection, for all-or-nothing changes
   * @param quotes where quotes are stored
   * @param invoices where invoices are stored
   * @param sequences hands out invoice numbers
   * @param settings the business details (payment terms)
   * @param calculator works out the balance
   * @param clock the date of a new invoice (replaceable in tests)
   */
  constructor(
    private readonly database: Database,
    private readonly quotes: QuoteRepository,
    private readonly invoices: InvoiceRepository,
    private readonly sequences: SequenceRepository,
    private readonly settings: SettingsRepository,
    private readonly calculator: QuoteCalculator,
    private readonly clock: Clock,
  ) {}

  /**
   * One-time, all-or-nothing conversion (NFR-07). Copies the QUOTE's stored snapshot;
   * product and customer master data are never read here (spec §3.2).
   * @param quoteId the accepted quote
   * @returns the new draft invoice
   * @throws ValidationError when the quote is not accepted or was already converted
   */
  convertFromQuote(quoteId: number): Invoice {
    const id = this.database.transaction(() => {
      const q = this.quotes.get(quoteId);
      if (!q) throw new NotFoundError('Quote', quoteId);
      if (!INVOICEABLE_QUOTE_STATUSES.includes(q.status)) {
        throw new ValidationError(q.status === 'INVOICED' ? 'This quote has already been converted to an invoice.' : 'Only an accepted quote can be converted to an invoice.');
      }
      if (this.invoices.getBySourceQuote(quoteId)) throw new ValidationError('This quote has already been converted to an invoice.');
      if (!q.customerSnapshot || !q.sellerSnapshot) throw new ValidationError('The quote has no issued snapshot to copy.');

      const seller = this.settings.get();
      const invoiceDate = this.clock.today();
      const terms = seller.defaultPaymentTerms || 'Due on receipt';
      const newId = this.invoices.insert({
        invoiceNumber: this.sequences.nextNumber('invoice'),
        sourceQuoteId: q.id, customerId: q.customerId, invoiceDate, dueDate: this.dueDate(invoiceDate, terms),
        status: 'DRAFT', paymentTerms: terms, subject: q.subject,
        discountType: q.discountType, discountValue: q.discountValue, discountAmount: q.discountAmount, subtotal: q.subtotal,
        paymentMade: '0.00', finalTotal: q.finalTotal, balanceDue: q.finalTotal, currencyCode: q.currencyCode,
        notes: q.notes, terms: q.terms, customerSnapshot: q.customerSnapshot,
        // The invoice says where to pay, so it takes TODAY's banking details from Settings (#319); the rest of the seller copy stays as the quote had it.
        sellerSnapshot: { ...q.sellerSnapshot, bankingDetails: seller.bankingDetails, bankName: seller.bankName, bankAccountOwner: seller.bankAccountOwner,
          bankAccountNumber: seller.bankAccountNumber, bankAccountType: seller.bankAccountType, bankBranchCode: seller.bankBranchCode },
      }, q.items.map(({ id: _id, ...rest }) => rest));
      this.quotes.setStatus(quoteId, 'INVOICED'); // only reached if everything above succeeded
      return newId;
    });
    return this.get(id);
  }

  /**
   * @param id the invoice
   * @returns that invoice
   * @throws NotFoundError when there is no such invoice
   */
  get(id: number): Invoice {
    const inv = this.invoices.get(id);
    if (!inv) throw new NotFoundError('Invoice', id);
    return inv;
  }

  /**
   * Finds invoices by what was typed in the search box, and optionally by status.
   * @param text what to look for ('' matches every invoice)
   * @param status only invoices with this status, or all when left out
   * @returns the matching invoices, newest first, at most 500
   */
  search(text = '', status?: InvoiceStatus): Invoice[] { return this.invoices.search(text, status); }

  /**
   * Moves an invoice to another status, if the status rules allow it. Paid means everything is paid. Cancelled means nothing more is owed
   * (owner decision on #180): the balance becomes 0.00, while the total and any payment already made are kept, and the quote still shows the price.
   * @param id the invoice
   * @param to the new status
   * @returns the invoice after the change
   */
  changeStatus(id: number, to: InvoiceStatus): Invoice {
    const inv = this.get(id);
    StatusRules.assertInvoiceTransition(inv.status, to);
    if (to === 'PAID') this.invoices.updateStatusAndPayment(id, to, inv.finalTotal, '0.00');
    else if (to === 'CANCELLED') this.invoices.updateStatusAndPayment(id, to, inv.paymentMade, '0.00');
    else this.invoices.updateStatusAndPayment(id, to, inv.paymentMade, inv.balanceDue);
    return this.get(id);
  }

  /**
   * Manual payment tracking only (spec §12). Status follows the amount paid.
   * @param id the invoice
   * @param paymentMade the total paid so far (not just this payment)
   * @returns the invoice after the change
   * @throws ValidationError for a draft or cancelled invoice, or an amount below 0 or above the total
   */
  recordPayment(id: number, paymentMade: string): Invoice {
    const inv = this.get(id);
    if (inv.status === 'CANCELLED') throw new ValidationError('A cancelled invoice cannot take payments.');
    if (inv.status === 'DRAFT') throw new ValidationError('Issue the invoice before recording payments.');
    const paid = Money.of(paymentMade || '0').round().toString();
    const balance = this.calculator.balanceDue(inv.finalTotal, paid); // validates 0 ≤ paid ≤ total
    const status: InvoiceStatus = Money.of(balance).isZero() ? 'PAID' : Money.of(paid).gt(Money.zero()) ? 'PARTIALLY_PAID' : inv.status;
    this.invoices.updateStatusAndPayment(id, status, paid, balance);
    return this.get(id);
  }

  /**
   * "Net 30" / "30 days" => +30 days; anything else (e.g. "Due on receipt") => same day.
   * @param invoiceDate the invoice date (YYYY-MM-DD)
   * @param terms the payment terms text
   * @returns the due date (YYYY-MM-DD)
   */
  private dueDate(invoiceDate: string, terms: string): string {
    const m = /(?:net\s*)?(\d{1,3})\s*(?:days?)?/i.exec(terms);
    return m ? addDays(invoiceDate, Number(m[1])) : invoiceDate;
  }
}
