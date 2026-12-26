import { View } from '../core/View.js';
import { h, todayIso } from '../core/dom.js';
import { groupOverdue } from '../core/OverdueGroups.js';

/** The "Overdue quotes" screen (ticket #481): a table of the people the out-of-date jobs are quoted to, with how many each has and a button to see them. */
export class OverdueView extends View {
  readonly title = 'Overdue quotes';

  /**
   * Builds the table: Name, Out of date quotes, and a View quotes button per person.
   * @param root where the screen is drawn
   */
  async render(root: HTMLElement): Promise<void> {
    const quotes = (await this.attempt(() => this.s.quotes.search('', 'IN_PRODUCTION'))) ?? [];
    const groups = groupOverdue(quotes, todayIso());
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Overdue quotes'), h('a', { class: 'btn', href: '#/dashboard' }, 'Back to dashboard')),
      groups.length
        ? h('table', { class: 'table', id: 'overdue-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', { class: 'num' }, 'Out of date quotes'), h('th', {}, ''))),
          h('tbody', {}, ...groups.map(g => h('tr', {}, h('td', {}, g.name), h('td', { class: 'num' }, String(g.quotes.length)),
            h('td', {}, h('a', { class: 'btn', href: `#/overdue/${g.customerId}` }, 'View quotes'))))))
        : h('p', { class: 'muted' }, 'No quotes are out of date.'));
  }
}
