import { Database } from '../infra/Database';
import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { SequenceRepository } from '../repositories/SequenceRepository';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { QuoteCalculator } from '../domain/QuoteCalculator';
import { StatusRules, INVOICEABLE_QUOTE_STATUSES } from '../domain/StatusRules';
import { Clock, addDays } from '../domain/Clock';
import { Money } from '../domain/Money';
import { MoneyFormatter } from '../domain/MoneyFormatter';
import { NotFoundError, ValidationError } from '../domain/errors';
import { randomUUID } from 'node:crypto';
import { Validators } from './Validators';
import type { Invoice, InvoiceStatus, Payment } from '../domain/types';

/** What the user types for a payment (#178). */
export interface PaymentInput { date: string; amount: string; method?: string; note?: string }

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
    let paid: string;
    try { paid = Money.of(paymentMade || '0').round().toString(); } catch { throw new ValidationError('Amount paid is not a valid number.', 'paymentMade'); }
    const balance = this.calculator.balanceDue(inv.finalTotal, paid); // validates 0 ≤ paid ≤ total
    const status: InvoiceStatus = Money.of(balance).isZero() ? 'PAID' : Money.of(paid).gt(Money.zero()) ? 'PARTIALLY_PAID'
      : inv.status === 'PAID' || inv.status === 'PARTIALLY_PAID' ? 'ISSUED' : inv.status;   // a payment corrected to 0 means nothing is paid
    this.database.transaction(() => { this.invoices.updateStatusAndPayment(id, status, paid, balance); this.invoices.clearSyncCheck(id); });   // the amount is now set by hand: nothing left to check (#513)
    return this.get(id);
  }

  /**
   * Adds one payment to an invoice (#178). The amount paid, the balance and the status follow the list.
   * @param id the invoice
   * @param input the date (YYYY-MM-DD), the amount, and optionally the method and a note
   * @returns the invoice after the change
   * @throws ValidationError for a draft or cancelled invoice, a bad date or amount, or payments adding up to more than the invoice total
   */
  addPayment(id: number, input: PaymentInput): Invoice {
    return this.changePayments(id, list => [...list, this.payment(randomUUID(), input)]);
  }

  /**
   * Corrects one payment of an invoice (#178).
   * @param id the invoice
   * @param paymentId the payment to change
   * @param input the corrected date, amount, method and note
   * @returns the invoice after the change
   * @throws ValidationError as addPayment does, or when the payment is not on this invoice
   */
  editPayment(id: number, paymentId: string, input: PaymentInput): Invoice {
    return this.changePayments(id, list => { this.find(list, paymentId); return list.map(p => p.id === paymentId ? this.payment(paymentId, input) : p); });
  }

  /**
   * Removes one payment from an invoice (#178), for example one entered by mistake.
   * @param id the invoice
   * @param paymentId the payment to remove
   * @returns the invoice after the change
   * @throws ValidationError when the payment is not on this invoice
   */
  removePayment(id: number, paymentId: string): Invoice {
    return this.changePayments(id, list => { this.find(list, paymentId); return list.filter(p => p.id !== paymentId); });
  }

  /**
   * @param list a payment list
   * @param paymentId the payment looked for
   * @returns that payment
   * @throws ValidationError when it is not in the list
   */
  private find(list: Payment[], paymentId: string): Payment {
    const found = list.find(p => p.id === paymentId);
    if (!found) throw new ValidationError('That payment is not on this invoice.');
    return found;
  }

  /**
   * Checks what the user typed for a payment and makes the stored form.
   * @param id the payment's id
   * @param input the typed values
   * @returns the payment, with the amount to two decimals
   * @throws ValidationError for a bad date, or an amount that is not above zero
   */
  private payment(id: string, input: PaymentInput): Payment {
    const date = Validators.date(input.date, 'Payment date');
    let amount: Money;
    try { amount = Money.of(input.amount || '0').round(); } catch { throw new ValidationError('Amount paid is not a valid number.', 'amount'); }
    if (!amount.gt(Money.zero())) throw new ValidationError('The amount of a payment must be above zero.', 'amount');
    return { id, date, amount: amount.toString(), method: (input.method ?? '').trim().slice(0, 40), note: (input.note ?? '').trim().slice(0, 200) };
  }

  /**
   * Applies a change to the payment list and stores the list with the amount paid, balance and status that follow from it, all or nothing.
   * An amount paid entered before the list existed first becomes one "Earlier payments" entry (#178).
   * @param id the invoice
   * @param change makes the new list from the current one
   * @returns the invoice after the change
   * @throws ValidationError for a draft or cancelled invoice, or payments adding up to more than the invoice total
   */
  private changePayments(id: number, change: (list: Payment[]) => Payment[]): Invoice {
    const inv = this.get(id);
    if (inv.status === 'CANCELLED') throw new ValidationError('A cancelled invoice cannot take payments.');
    if (inv.status === 'DRAFT') throw new ValidationError('Issue the invoice before recording payments.');
    const total = (list: Payment[]) => list.reduce((sum, p) => sum.plus(Money.of(p.amount)), Money.zero());
    let current = inv.payments;
    const earlier = Money.of(inv.paymentMade).minus(total(current));
    if (earlier.gt(Money.zero())) current = [{ id: randomUUID(), date: inv.updatedAt.slice(0, 10), amount: earlier.round().toString(), method: 'Earlier payments', note: '' }, ...current];
    const list = change(current);
    const paid = total(list).round().toString();
    if (Money.of(paid).gt(Money.of(inv.finalTotal))) {   // worded for a list of payments (#562); the calculator's own message is about one "total paid" box
      const fmt = new MoneyFormatter(inv.currencyCode);
      throw new ValidationError(`The payments would add up to ${fmt.format(paid)}, which is more than the invoice total of ${fmt.format(inv.finalTotal)}. `
        + `${fmt.format(Money.of(inv.finalTotal).minus(total(current)).round().toString())} was still due before this change.`, 'amount');
    }
    const balance = this.calculator.balanceDue(inv.finalTotal, paid);
    const status: InvoiceStatus = Money.of(balance).isZero() ? 'PAID' : Money.of(paid).gt(Money.zero()) ? 'PARTIALLY_PAID'
      : inv.status === 'PAID' || inv.status === 'PARTIALLY_PAID' ? 'ISSUED' : inv.status;
    this.database.transaction(() => { this.invoices.setPayments(id, list, status, paid, balance); this.invoices.clearSyncCheck(id); });   // set by hand: nothing left to check (#513)
    return this.get(id);
  }

  /**
   * The user pressed "I have checked" (#513): the notice about an amount paid that sync replaced goes away; the amounts stay as they are.
   * @param id the invoice
   * @returns the invoice after the change
   * @throws NotFoundError when there is no such invoice
   */
  dismissSyncCheck(id: number): Invoice {
    this.get(id);
    this.invoices.clearSyncCheck(id);
    return this.get(id);
  }

  /**
   * "Net 30" / "30 days" => +30 days; anything else (e.g. "Due on receipt") => same day.
   * @param invoiceDate the invoice date (YYYY-MM-DD)
   * @param terms the payment terms text
   * @returns the due date (YYYY-MM-DD)
   */
  private dueDate(invoiceDate: string, terms: string): string {
    const m = /\bnet\s*(\d{1,3})\b|\b(\d{1,3})\s*days?\b/i.exec(terms);   // only "net N" or "N days"; other digits (deposit %, account numbers) are not terms
    return m ? addDays(invoiceDate, Number(m[1] ?? m[2])) : invoiceDate;
  }
}
