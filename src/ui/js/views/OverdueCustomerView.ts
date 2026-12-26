import { View, type AppContext } from '../core/View.js';
import { h, todayIso } from '../core/dom.js';
import { groupOverdue } from '../core/OverdueGroups.js';
import { warningsFor } from '../core/PromiseWatch.js';

/** One person's out-of-date quotes (ticket #481), opened from the View quotes button on the Overdue quotes screen. Each line opens the quote. */
export class OverdueCustomerView extends View {
  readonly title = 'Overdue quotes';

  /**
   * @param ctx what every screen shares (services, notices, the router)
   * @param customerId the customer whose quotes are listed (0 = quotes with no customer)
   */
  constructor(ctx: AppContext, private readonly customerId: number) { super(ctx); }

  /**
   * Lists that person's overdue quotes, most overdue first.
   * @param root where the screen is drawn
   */
  async render(root: HTMLElement): Promise<void> {
    const quotes = (await this.attempt(() => this.s.quotes.search('', 'IN_PRODUCTION'))) ?? [];
    const today = todayIso();
    const group = groupOverdue(quotes, today).find(g => g.customerId === this.customerId);
    const text = new Map(warningsFor(group?.quotes ?? [], today).map(w => [w.quote.id, w.state.text]));
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, group ? `${group.name} has ${group.quotes.length} overdue ${group.quotes.length === 1 ? 'quote' : 'quotes'}` : 'Overdue quotes'), h('a', { class: 'btn', href: '#/overdue' }, 'Back to all people')),
      group
        ? h('ul', { class: 'promise-list' }, ...group.quotes.map(q => h('li', { class: 'promise promise-overdue' },
          h('a', { href: `#/quotes/${q.id}` }, q.quoteNumber), `: ${text.get(q.id) ?? ''}`)))
        : h('p', { class: 'muted' }, 'This person has no quotes that are out of date.'));
  }
}
