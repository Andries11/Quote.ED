import { View, AppContext } from '../core/View.js';
import { h, money, statusBadge, todayIso } from '../core/dom.js';
import type { Payment } from '../types.js';
import { FormBuilder } from '../core/FormBuilder.js';
import { Modal } from '../core/Modal.js';
import { DocumentParts } from './DocumentParts.js';
import { lockForEdit, makeReadOnly } from '../core/EditLock.js';

export class InvoiceDetailView extends View {
  readonly title = 'Invoice';
  constructor(ctx: AppContext, private readonly id: number) { super(ctx); }

  async render(root: HTMLElement): Promise<void> {
    const inv = await this.attempt(() => this.s.invoices.get(this.id));
    if (!inv) return;
    const cur = inv.currencyCode;
    const reload = async () => { root.replaceChildren(); await this.render(root); };
    const act = (label: string, fn: () => Promise<unknown>, primary = false) => h('button', { class: primary ? 'btn btn-primary' : 'btn', onclick: async () => {
      if (await this.attempt(async () => (await fn()) !== false)) await reload();
    } }, label);
    const open = ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status);

    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, inv.invoiceNumber, ' ', statusBadge(inv.status)), h('a', { href: '#/invoices' }, '← All invoices')),
      ...(inv.syncCheck ? [h('section', { class: 'panel warn', role: 'status' },
        h('p', {}, `Another PC saved a different amount paid. This PC had ${money(inv.syncCheck.replacedPaid, cur)} paid, and now shows ${money(inv.syncCheck.keptPaid, cur)}. Please check which is right, then correct the amount paid.`),
        act('I have checked', () => this.s.invoices.dismissSyncCheck(inv.id)))] : []),
      h('section', { class: 'panel' }, DocumentParts.facts([
        ['Customer', inv.customerSnapshot.name], ['From quote', h('a', { href: `#/quotes/${inv.sourceQuoteId}` }, 'View source quote')], ['Subject', inv.subject],
        ['Invoice date', inv.invoiceDate], ['Terms', inv.paymentTerms], ['Due date', inv.dueDate]])),
      h('section', { class: 'panel' }, DocumentParts.items(inv.items, cur), DocumentParts.totals([
        ['Sub total', money(inv.subtotal, cur)], ...(Number(inv.discountAmount) > 0 ? [['Discount', `(-) ${money(inv.discountAmount, cur)}`] as [string, string]] : []),
        ['Total', money(inv.finalTotal, cur)], ...(Number(inv.paymentMade) > 0 ? [['Payment made', `(-) ${money(inv.paymentMade, cur)}`] as [string, string]] : []), ['Balance due', money(inv.balanceDue, cur), true]])),
      this.paymentsPanel(inv.payments, inv.paymentMade, cur, open, inv.balanceDue, reload),
      h('div', { class: 'actions sticky' },
        inv.status === 'DRAFT' ? act('Issue invoice', () => this.s.invoices.setStatus(inv.id, 'ISSUED'), true) : null,
        open ? h('button', { class: 'btn btn-primary', onclick: () => void this.paymentForm(null, inv.balanceDue, cur, reload) }, 'Record payment') : null,
        inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID' ? act('Mark overdue', () => this.s.invoices.setStatus(inv.id, 'OVERDUE')) : null,
        ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status) ? act('Cancel invoice', async () => {
          if (!await Modal.confirm('Cancel this invoice?', 'A cancelled invoice cannot be reopened.', 'Cancel invoice')) return false;
          await this.s.invoices.setStatus(inv.id, 'CANCELLED');
        }) : null,
        h('button', { class: 'btn', onclick: () => void this.attempt(() => this.s.api.pdf('invoice', inv.id, 'preview')) }, 'Preview PDF'),
        h('button', { class: 'btn', onclick: async () => { const p = await this.attempt(() => this.s.api.pdf('invoice', inv.id, 'save')); if (p) this.ctx.notify.success(`PDF saved to ${p}`); } }, 'Download PDF')),
    );
  }

  /**
   * The list of payments with a correction button for each (#178). An amount paid before the list existed shows as one line that can be replaced by recording payments.
   * @param payments the payments on the invoice
   * @param paid the total paid
   * @param cur the currency code
   * @param canEdit whether payments can still be changed (an issued, part-paid or overdue invoice)
   * @param balance the balance due, passed on to the correction form
   * @param reload redraws the screen after a change
   * @returns the panel, or an empty note when nothing has been paid
   */
  private paymentsPanel(payments: Payment[], paid: string, cur: string, canEdit: boolean, balance: string, reload: () => Promise<void>): Node {
    if (!payments.length && !(Number(paid) > 0)) return h('span', {});
    const rows = payments.length ? payments.map(p => h('tr', { 'data-payment': p.id },
      h('td', {}, p.date), h('td', {}, money(p.amount, cur)), h('td', {}, p.method), h('td', {}, p.note),
      h('td', {}, canEdit ? h('span', { class: 'row-actions' },
        h('button', { class: 'btn btn-small', onclick: () => void this.paymentForm(p, balance, cur, reload) }, 'Edit'),
        h('button', { class: 'btn btn-small', onclick: async () => {
          if (!await Modal.confirm('Remove this payment?', `${money(p.amount, cur)} paid on ${p.date} is taken off the invoice. The amount paid and the balance change.`, 'Remove payment')) return;
          if (await this.attempt(() => this.s.invoices.removePayment(this.id, p.id))) { this.ctx.notify.success('Payment removed.'); await reload(); }
        } }, 'Remove')) : null)))
      : [h('tr', {}, h('td', {}, 'Earlier payments'), h('td', {}, money(paid, cur)), h('td', {}), h('td', {}), h('td', {}))];
    return h('section', { class: 'panel', 'data-panel': 'payments' }, h('h3', {}, 'Payments'),
      h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ...['Date', 'Amount', 'Method', 'Note', ''].map(t => h('th', {}, t)))), h('tbody', {}, ...rows)));
  }

  /**
   * The form for one payment: a new one, or a correction of an existing one (#178). The invoice is claimed first so no other PC records or corrects a
   * payment on it at the same time (#546): if another PC has it the user chooses Try again or View only, and View only shows the form read-only with no Save.
   * The payment is read again after the claim, so a correction starts from what the other PCs saved.
   * @param first the payment being corrected, or null for a new one
   * @param balance the balance due, shown so the amount can be checked (#562); a correction can use that plus the payment being corrected
   * @param cur the currency code
   * @param reload redraws the screen after saving
   */
  private async paymentForm(first: Payment | null, balance: string, cur: string, reload: () => Promise<void>): Promise<void> {
    const hold = await lockForEdit(this.ctx, 'invoice', this.id, 'This invoice');
    const now = hold.viewOnly || !first ? null : await this.attempt(() => this.s.invoices.get(this.id));
    const existing = now?.payments.find(p => p.id === first!.id) ?? first;
    const due = now?.balanceDue ?? balance;   // read again after the claim, so it includes what other PCs saved
    const room = existing ? (Number(due) + Number(existing.amount)).toFixed(2) : due;   // the most this payment could be
    const form = new FormBuilder([
      { key: 'date', label: 'Date paid', type: 'date', required: true },
      { key: 'amount', label: `Amount (balance due ${money(room, cur)})`, type: 'number', step: '0.01', required: true },
      { key: 'method', label: 'Method', type: 'select', options: [...new Set(['EFT', 'Cash', 'Card', 'Other', existing?.method ?? ''].filter(Boolean))], placeholder: 'Not stated' },
      { key: 'note', label: 'Note', wide: true },
    ], { date: existing?.date ?? todayIso(), amount: existing?.amount ?? '', method: existing?.method ?? '', note: existing?.note ?? '' });
    const modal = Modal.open(hold.viewOnly ? 'View payment' : existing ? 'Correct payment' : 'Record payment', form.element, hold.viewOnly ? [{ label: 'Close', onClick: () => undefined }] : [
      { label: 'Cancel', onClick: () => undefined },
      { label: 'Save', primary: true, onClick: async () => {
        const v = form.read<{ date: string; amount: string; method: string; note: string }>();
        const r = await this.attempt(() => existing ? this.s.invoices.editPayment(this.id, existing.id, v) : this.s.invoices.addPayment(this.id, v));
        if (!r) return false;
        this.ctx.notify.success(existing ? 'Payment corrected.' : 'Payment recorded.');
        await reload();
      } },
    ]);
    if (hold.viewOnly) makeReadOnly(modal.element);
    modal.onClose = () => hold.release();
  }
}
