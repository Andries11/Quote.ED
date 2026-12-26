import { View, AppContext } from '../core/View.js';
import { h, money, statusBadge } from '../core/dom.js';
import { FormBuilder } from '../core/FormBuilder.js';
import { Modal } from '../core/Modal.js';
import { DocumentParts } from './DocumentParts.js';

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
      h('div', { class: 'actions sticky' },
        inv.status === 'DRAFT' ? act('Issue invoice', () => this.s.invoices.setStatus(inv.id, 'ISSUED'), true) : null,
        open ? h('button', { class: 'btn btn-primary', onclick: () => this.payment(inv.paymentMade, inv.finalTotal, reload) }, 'Record payment') : null,
        inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID' ? act('Mark overdue', () => this.s.invoices.setStatus(inv.id, 'OVERDUE')) : null,
        ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status) ? act('Cancel invoice', async () => {
          if (!await Modal.confirm('Cancel this invoice?', 'A cancelled invoice cannot be reopened.', 'Cancel invoice')) return false;
          await this.s.invoices.setStatus(inv.id, 'CANCELLED');
        }) : null,
        h('button', { class: 'btn', onclick: () => void this.attempt(() => this.s.api.pdf('invoice', inv.id, 'preview')) }, 'Preview PDF'),
        h('button', { class: 'btn', onclick: async () => { const p = await this.attempt(() => this.s.api.pdf('invoice', inv.id, 'save')); if (p) this.ctx.notify.success(`PDF saved to ${p}`); } }, 'Download PDF')),
    );
  }

  private payment(paid: string, total: string, reload: () => Promise<void>): void {
    const form = new FormBuilder([{ key: 'amount', label: `Total paid so far (invoice total ${money(total)})`, type: 'number', step: '0.01' }], { amount: paid });
    Modal.open('Record payment', form.element, [
      { label: 'Cancel', onClick: () => undefined },
      { label: 'Save', primary: true, onClick: async () => {
        const r = await this.attempt(() => this.s.invoices.recordPayment(this.id, form.read<{ amount: string }>().amount));
        if (!r) return false;
        this.ctx.notify.success('Payment recorded.');
        await reload();
      } },
    ]);
  }
}
