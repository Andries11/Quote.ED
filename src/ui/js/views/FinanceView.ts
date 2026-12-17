import { View } from '../core/View.js';
import { h, money } from '../core/dom.js';
import type { SalesReport } from '../types.js';

/** "Sales & profit" tab (ticket #255): every sale (issued or paid invoice) with its cost and profit, and the totals. Private: nothing here is ever printed. */
export class FinanceView extends View {
  readonly title = 'Sales & profit';

  /**
   * Draws the screen: a date range, the totals and the history.
   * @param root the element to draw into
   */
  async render(root: HTMLElement): Promise<void> {
    const from = h('input', { type: 'date', id: 'fin-from' }) as HTMLInputElement, to = h('input', { type: 'date', id: 'fin-to' }) as HTMLInputElement;
    const out = h('div', {});
    const show = async () => {
      const r = await this.attempt(() => this.s.finance.sales(from.value, to.value));
      out.replaceChildren(...(r ? this.report(r) : []));
    };
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Sales & profit')),
      h('p', { class: 'muted' }, 'A sale is an invoice that is issued or paid. Profit is what the customer pays minus the cost of the items when the quote was made. This page is private and never printed.'),
      h('div', { class: 'toolbar' }, h('label', {}, 'From ', from), h('label', {}, 'To ', to), h('button', { class: 'btn', id: 'fin-show', onclick: () => void show() }, 'Show')),
      out);
    await show();
  }

  /**
   * Builds the totals and the table.
   * @param r the report from the service
   * @returns the elements to show
   */
  private report(r: SalesReport): HTMLElement[] {
    const t = r.totals;
    const card = (label: string, v: string) => h('div', { class: 'card' }, h('div', { class: 'card-n' }, money(v)), h('div', { class: 'muted' }, label));
    return [
      h('div', { class: 'cards' }, card('Total sales', t.sales), card('Total cost', t.cost), card('Total profit', t.profit)),
      ...(t.missingCost ? [h('p', { class: 'muted', id: 'fin-missing' }, `${t.missingCost} sale(s) have items with no recorded cost. They are in the total sales but not in the cost or profit.`)] : []),
      r.rows.length
        ? h('table', { class: 'table', id: 'fin-table' },
          h('thead', {}, h('tr', {}, ...['Date', 'Invoice', 'Customer', 'Sales', 'Cost', 'Profit'].map(c => h('th', {}, c)))),
          h('tbody', {}, ...r.rows.map(s => h('tr', {}, h('td', {}, s.date), h('td', {}, s.invoiceNumber), h('td', {}, s.customer),
            h('td', { class: 'num' }, money(s.sales)), h('td', { class: 'num' }, s.complete ? money(s.cost) : 'not recorded'), h('td', { class: 'num' }, s.complete ? money(s.profit) : '—')))))
        : h('p', { class: 'muted' }, 'No sales in this period yet.'),
    ];
  }
}
