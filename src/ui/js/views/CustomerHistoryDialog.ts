import { h, money, statusBadge } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import type { Services } from '../core/Services.js';
import type { Customer, Quote, Invoice } from '../types.js';

/** Quote statuses that can still be edited: draft, To do (Accepted) and In production (owner, #402). */
export const EDITABLE_QUOTE_STATUSES: readonly string[] = ['DRAFT', 'ACCEPTED', 'IN_PRODUCTION'];

/** What the dialog needs from the app: the services, a place to report problems and the success message. */
export interface HistoryDeps {
  services: Services;
  attempt: <R>(fn: () => Promise<R>) => Promise<R | undefined>;
  success: (message: string) => void;
}

/**
 * Read-only history of one customer's quotes and invoices (#400, #402).
 * Each quote has Preview, Download and (only while editable) Edit; each invoice has Preview and Download.
 */
export class CustomerHistoryDialog {
  /**
   * Opens the dialog for a customer.
   * @param customer the customer whose history is shown
   * @param deps the services and helpers the dialog uses
   * @returns nothing; resolves once the dialog is open
   */
  static async open(customer: Customer, deps: HistoryDeps): Promise<void> {
    const hist = await deps.attempt(() => deps.services.customers.history(customer.id));
    if (!hist) return;
    const body = h('div', { class: 'history' });
    if (hist.quotes.length + hist.invoices.length === 0) body.append(h('p', { class: 'muted' }, 'No quotes or invoices yet.'));
    if (hist.quotes.length) body.append(h('h3', {}, 'Quotes'), h('ul', { class: 'history-list' }, ...hist.quotes.map(q => CustomerHistoryDialog.quoteRow(q, deps))));
    if (hist.invoices.length) body.append(h('h3', {}, 'Invoices'), h('ul', { class: 'history-list' }, ...hist.invoices.map(i => CustomerHistoryDialog.invoiceRow(i, deps))));
    Modal.open(`History: ${customer.name}`, body, [{ label: 'Close', primary: true, onClick: () => undefined }], true);
  }

  /**
   * One quote line: number, status, total and its buttons.
   * @param q the quote
   * @param deps the services and helpers
   * @returns the list item
   */
  private static quoteRow(q: Quote, deps: HistoryDeps): HTMLElement {
    return h('li', { 'data-quote': q.quoteNumber }, h('a', { href: `#/quotes/${q.id}` }, q.quoteNumber), ' ', statusBadge(q.status), ' ', h('span', { class: 'muted' }, money(q.finalTotal, q.currencyCode)), ' ',
      ...CustomerHistoryDialog.pdfButtons('quote', q.id, deps),
      EDITABLE_QUOTE_STATUSES.includes(q.status) ? h('a', { class: 'btn btn-small', href: `#/quotes/${q.id}/edit` }, 'Edit') : null);
  }

  /**
   * One invoice line: number, status, total and its buttons (no Edit: invoices are locked).
   * @param i the invoice
   * @param deps the services and helpers
   * @returns the list item
   */
  private static invoiceRow(i: Invoice, deps: HistoryDeps): HTMLElement {
    return h('li', { 'data-invoice': i.invoiceNumber }, h('a', { href: `#/invoices/${i.id}` }, i.invoiceNumber), ' ', statusBadge(i.status), ' ', h('span', { class: 'muted' }, money(i.finalTotal, i.currencyCode)), ' ',
      ...CustomerHistoryDialog.pdfButtons('invoice', i.id, deps));
  }

  /**
   * The Preview and Download buttons for a quote or invoice PDF (same calls as the detail pages).
   * @param kind which document
   * @param id its id
   * @param deps the services and helpers
   * @returns the two buttons
   */
  private static pdfButtons(kind: 'quote' | 'invoice', id: number, deps: HistoryDeps): HTMLElement[] {
    return [
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => void deps.attempt(() => deps.services.api.pdf(kind, id, 'preview')) }, 'Preview'),
      h('button', { class: 'btn btn-small', type: 'button', onclick: async () => { const p = await deps.attempt(() => deps.services.api.pdf(kind, id, 'save')); if (p) deps.success(`PDF saved to ${p}`); } }, 'Download'),
    ];
  }
}
