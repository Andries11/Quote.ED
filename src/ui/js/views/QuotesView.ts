import { View } from '../core/View.js';
import { liveCustomerNames } from '../core/CustomerNames.js';
import { h, clear, debounce, money, statusBadge } from '../core/dom.js';

const STATUSES = ['DRAFT', 'ISSUED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'IN_PRODUCTION', 'COMPLETED', 'INVOICED'];

export class QuotesView extends View {
  readonly title = 'Quotes';
  private tbody!: HTMLElement;
  private query = '';
  private status = '';

  async render(root: HTMLElement): Promise<void> {
    const search = h('input', { type: 'search', placeholder: 'Search by number, customer or subject…', 'aria-label': 'Search quotes', oninput: debounce(() => { this.query = (search as HTMLInputElement).value; void this.reload(); }, 200) });
    const status = h('select', { 'aria-label': 'Filter by status', onchange: () => { this.status = (status as HTMLSelectElement).value; void this.reload(); } },
      h('option', { value: '' }, 'All statuses'), ...STATUSES.map(s => h('option', { value: s }, s.replace('_', ' ').toLowerCase())));
    this.tbody = h('tbody');
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Quotes'), h('a', { class: 'btn btn-primary', href: '#/quotes/new' }, 'New quote')),
      h('div', { class: 'toolbar' }, search, status),
      h('table', { class: 'table clickable' }, h('thead', {}, h('tr', {}, ...['Number', 'Customer', 'Subject', 'Date', 'Status'].map(t => h('th', {}, t)), h('th', { class: 'num' }, 'Total'))), this.tbody));
    await this.reload();
  }

  private async reload(): Promise<void> {
    const quotes = await this.attempt(() => this.s.quotes.search(this.query, this.status));
    if (!quotes) return;
    // Only issued quotes carry a frozen customer copy; a draft shows its live customer's name (#56), read by id: the customer list stops at 500 (#316).
    const names = (await this.attempt(() => liveCustomerNames(id => this.s.customers.get(id), quotes))) ?? new Map<number, string>();
    clear(this.tbody);
    if (!quotes.length) this.tbody.append(h('tr', {}, h('td', { colspan: 6, class: 'empty' }, 'No quotes found.')));
    for (const q of quotes) {
      this.tbody.append(h('tr', { tabindex: 0, onclick: () => this.ctx.router.go(`/quotes/${q.id}`), onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') this.ctx.router.go(`/quotes/${q.id}`); } },
        h('td', {}, h('strong', {}, q.quoteNumber)), h('td', {}, q.customerSnapshot?.name ?? (q.customerId != null ? names.get(q.customerId) : undefined) ?? ''), h('td', {}, q.subject), h('td', {}, q.quoteDate), h('td', {}, statusBadge(q.status)), h('td', { class: 'num' }, money(q.finalTotal, q.currencyCode))));
    }
  }
}
