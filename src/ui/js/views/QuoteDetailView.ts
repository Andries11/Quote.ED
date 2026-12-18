import { View, AppContext } from '../core/View.js';
import { h, money, statusBadge, todayIso } from '../core/dom.js';
import { promiseState } from '../core/PromiseWatch.js';
import { Modal } from '../core/Modal.js';
import { DocumentParts } from './DocumentParts.js';
import type { Customer } from '../types.js';

/** Which status buttons make sense from each state (the service enforces the real rules). */
const NEXT: Record<string, [status: string, label: string][]> = {
  ISSUED: [['ACCEPTED', 'Mark accepted'], ['REJECTED', 'Mark rejected'], ['EXPIRED', 'Mark expired']],
  EXPIRED: [['ACCEPTED', 'Mark accepted'], ['REJECTED', 'Mark rejected']],
  ACCEPTED: [['IN_PRODUCTION', 'Start production']],
  IN_PRODUCTION: [['COMPLETED', 'Mark completed']],
};

export class QuoteDetailView extends View {
  readonly title = 'Quote';
  constructor(ctx: AppContext, private readonly id: number) { super(ctx); }

  async render(root: HTMLElement): Promise<void> {
    const q = await this.attempt(() => this.s.quotes.get(this.id));
    if (!q) return;
    // A draft has no frozen customer copy: its customer is read by id, because the customer list stops at 500 (#316).
    const customer: Pick<Customer, 'name' | 'companyName'> | null = q.customerSnapshot ?? (q.customerId ? await this.s.customers.get(q.customerId) : null);
    const cur = q.currencyCode;
    const canConvert = ['ACCEPTED', 'IN_PRODUCTION', 'COMPLETED'].includes(q.status);
    const reload = async () => { root.replaceChildren(); await this.render(root); };
    // An action returning `false` means the user cancelled: do nothing, show nothing.
    const act = (label: string, fn: () => Promise<unknown>, primary = false) => h('button', { class: primary ? 'btn btn-primary' : 'btn', onclick: async () => {
      const done = await this.attempt(async () => (await fn()) !== false);
      if (done) await reload();
    } }, label);

    const promise = q.status === 'IN_PRODUCTION' && q.startedAt && q.promisedDate ? promiseState(q.startedAt, q.promisedDate, todayIso()) : null;
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, q.quoteNumber, ' ', statusBadge(q.status)), h('a', { href: '#/quotes' }, '← All quotes')),
      ...(promise ? [h('p', { class: `promise promise-${promise.stage.toLowerCase()}`, role: 'alert' }, promise.text)] : []),
      h('section', { class: 'panel' }, DocumentParts.facts([
        ['Customer', customer ? `${customer.name}${customer.companyName ? ' — ' + customer.companyName : ''}` : '—'], ['Subject', q.subject], ['Quote date', q.quoteDate], ['Valid until', q.expiryDate],
        ['Expected production', [q.productionValue, q.productionUnit].filter(Boolean).join(' ')],
        ['Delivery', q.deliveryMethod === 'COURIER' ? 'Deliver by courier' : 'Collection'],
        ['Promised completion', q.promisedDate ?? (q.status === 'IN_PRODUCTION' ? 'could not be worked out' : 'Set when production starts')]])),
      h('section', { class: 'panel' }, DocumentParts.items(q.items, cur), DocumentParts.totals([
        ['Sub total', money(q.subtotal, cur)], ...(Number(q.discountAmount) > 0 ? [['Discount', `(-) ${money(q.discountAmount, cur)}`] as [string, string]] : []), ['Total', money(q.finalTotal, cur), true]])),
      ...(q.items.some(i => i.productionValue) ? [h('section', { class: 'panel' }, h('h2', {}, 'Our production time (private, not on any PDF)'), DocumentParts.facts(q.items.map((i): [string, string] => [i.productNameSnapshot, `${i.productionValue ?? ''} ${i.productionUnit ?? ''}`.trim()])))] : []),
      ...(q.notes || q.terms ? [h('section', { class: 'panel' }, q.notes ? h('p', { class: 'pre' }, q.notes) : null, q.terms ? h('p', { class: 'pre muted' }, q.terms) : null)] : []),
      h('div', { class: 'actions sticky' },
        q.status === 'DRAFT' ? h('a', { class: 'btn', href: `#/quotes/${q.id}/edit` }, 'Edit draft') : null,
        q.status === 'IN_PRODUCTION' || q.status === 'ACCEPTED' ? h('a', { class: 'btn', href: `#/quotes/${q.id}/edit` }, 'Edit quote') : null, // amend in To do or in production (#378, #402)
        q.status === 'DRAFT' ? act('Issue quote', async () => { if (!await Modal.confirm('Issue this quote?', 'Prices and customer details will be locked.', 'Issue quote')) return false; await this.s.quotes.issue(q.id); }, true) : null,
        ...(NEXT[q.status] ?? []).map(([s, label]) => act(label, () => this.s.quotes.setStatus(q.id, s))),
        canConvert ? act('Convert to invoice', async () => { const inv = await this.s.invoices.convert(q.id); this.ctx.notify.success(`${inv.invoiceNumber} created.`); this.ctx.router.go(`/invoices/${inv.id}`); }, true) : null,
        h('button', { class: 'btn', onclick: () => void this.attempt(() => this.s.api.pdf('quote', q.id, 'preview')) }, 'Preview PDF'),
        h('button', { class: 'btn', onclick: async () => { const p = await this.attempt(() => this.s.api.pdf('quote', q.id, 'save')); if (p) this.ctx.notify.success(`PDF saved to ${p}`); } }, 'Download PDF')),
    );
  }
}

