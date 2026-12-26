import { View } from '../core/View.js';
import { h, money, statusBadge } from '../core/dom.js';
import { promiseList } from './PromiseList.js';
import { liveCustomerNames, quoteCustomerName } from '../core/CustomerNames.js';
import type { Invoice, Quote } from '../types.js';

/** Home screen: opens straight here with no login. New Quote is the primary action (NFR-01). */
export class DashboardView extends View {
  readonly title = 'Dashboard';

  async render(root: HTMLElement): Promise<void> {
    const data = await this.attempt(() => this.s.dashboard.load());
    const count = (c: Record<string, number>, ...keys: string[]) => keys.reduce((n, k) => n + (c[k] ?? 0), 0);
    // A draft has no frozen customer copy, so its name is read live by id, as on the Quotes list (#564).
    const names = await liveCustomerNames(id => this.s.customers.get(id), data?.recentQuotes ?? []).catch(() => new Map<number, string>());
    const nearing = await promiseList(this.ctx);
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Dashboard'), h('a', { class: 'btn btn-primary btn-large', href: '#/quotes/new' }, '+ New Quote')),
      ...(nearing ? [h('section', { class: 'panel', role: 'alert' }, h('h2', {}, 'Jobs nearing the promised date'), nearing)] : []),
      h('div', { class: 'cards' },
        this.card('Draft quotes', count(data?.quoteCounts ?? {}, 'DRAFT')),
        this.card('Awaiting customer', count(data?.quoteCounts ?? {}, 'ISSUED')),
        // Separate tiles (#88): a quote can be accepted but not started, and that has to be visible. Completed quotes are in neither.
        this.card('Accepted (not started)', count(data?.quoteCounts ?? {}, 'ACCEPTED')),
        this.card('In production', count(data?.quoteCounts ?? {}, 'IN_PRODUCTION')),
        this.card('Unpaid invoices', count(data?.invoiceCounts ?? {}, 'ISSUED', 'PARTIALLY_PAID', 'OVERDUE'))),
      h('div', { class: 'two-col' },
        this.recent('Recent quotes', (data?.recentQuotes ?? []).map((q: Quote) => this.row(`/quotes/${q.id}`, q.quoteNumber, quoteCustomerName(q, names) || '—', q.status, q.finalTotal, q.currencyCode))),
        this.recent('Recent invoices', (data?.recentInvoices ?? []).map((i: Invoice) => this.row(`/invoices/${i.id}`, i.invoiceNumber, i.customerSnapshot.name, i.status, i.finalTotal, i.currencyCode)))),
    );
  }

  private card(label: string, n: number) { return h('div', { class: 'card' }, h('div', { class: 'card-n' }, String(n)), h('div', { class: 'muted' }, label)); }
  private recent(title: string, rows: HTMLElement[]) {
    return h('section', { class: 'panel' }, h('h2', {}, title), rows.length ? h('ul', { class: 'list' }, ...rows) : h('p', { class: 'muted' }, 'Nothing yet.'));
  }
  private row(href: string, number: string, who: string, status: string, total: string, cur: string) {
    return h('li', {}, h('a', { href: `#${href}` }, h('strong', {}, number), ' ', who), statusBadge(status), h('span', { class: 'num' }, money(total, cur)));
  }
}
