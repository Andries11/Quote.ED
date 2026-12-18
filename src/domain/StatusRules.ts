import { ValidationError } from './errors';
import type { InvoiceStatus, QuoteStatus } from './types';

/** Quote states in which the customer has agreed, so an invoice may be raised (spec §4.6). */
export const INVOICEABLE_QUOTE_STATUSES: QuoteStatus[] = ['ACCEPTED', 'IN_PRODUCTION', 'COMPLETED'];

const QUOTE_TRANSITIONS: Record<QuoteStatus, QuoteStatus[]> = {
  DRAFT: ['ISSUED'],
  ISSUED: ['ACCEPTED', 'REJECTED', 'EXPIRED'],
  EXPIRED: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: ['IN_PRODUCTION'],        // INVOICED is set only by InvoiceService.convertFromQuote
  IN_PRODUCTION: ['COMPLETED', 'ACCEPTED'],   // ACCEPTED = back to To do on the Job cards board (#199, owner request); the stored start date is kept, a new start sets a new one
  COMPLETED: [],
  REJECTED: [],
  INVOICED: [],
};

const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  DRAFT: ['ISSUED', 'CANCELLED'],
  ISSUED: ['PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED'],
  PARTIALLY_PAID: ['PAID', 'OVERDUE', 'CANCELLED'],
  OVERDUE: ['PAID', 'PARTIALLY_PAID', 'CANCELLED'],
  PAID: [],
  CANCELLED: [],
};

export class StatusRules {
  static allowedQuoteTransitions(from: QuoteStatus): QuoteStatus[] { return QUOTE_TRANSITIONS[from]; }
  static allowedInvoiceTransitions(from: InvoiceStatus): InvoiceStatus[] { return INVOICE_TRANSITIONS[from]; }

  static assertQuoteTransition(from: QuoteStatus, to: QuoteStatus): void {
    if (!QUOTE_TRANSITIONS[from].includes(to)) throw new ValidationError(`A quote cannot move from ${from} to ${to}.`, 'status');
  }
  static assertInvoiceTransition(from: InvoiceStatus, to: InvoiceStatus): void {
    if (!INVOICE_TRANSITIONS[from].includes(to)) throw new ValidationError(`An invoice cannot move from ${from} to ${to}.`, 'status');
  }
}
