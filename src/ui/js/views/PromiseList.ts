import { h, todayIso } from '../core/dom.js';
import { warningsFor } from '../core/PromiseWatch.js';
import { OVERDUE_PREVIEW } from '../core/OverdueGroups.js';
import type { AppContext } from '../core/View.js';
import type { Quote } from '../types.js';

/**
 * Finds the jobs in production that are nearing, or past, the date promised to the customer (ticket #248) and lists them.
 * Used by the Dashboard banner and by the popup shown when the app opens.
 * @param ctx the application services
 * When more than 5 jobs are overdue only the first 5 are listed, followed by a "View more" button to the Overdue quotes screen (#481).
 * @returns the list element (one linked line per job, most urgent first), or null when no job needs a warning or the jobs could not be loaded
 */
export async function promiseList(ctx: AppContext): Promise<HTMLElement | null> {
  let quotes: Quote[];
  try { quotes = await ctx.services.quotes.search('', 'IN_PRODUCTION'); } catch { return null; }   // never let this get in the way of using the app
  const warned = warningsFor(quotes, todayIso());
  if (!warned.length) return null;
  const overdue = warned.filter(w => w.state.stage === 'OVERDUE').length;
  const more = overdue > OVERDUE_PREVIEW;
  const shown = more ? warned.slice(0, OVERDUE_PREVIEW) : warned;
  const list = h('ul', { class: 'promise-list' }, ...shown.map(({ quote: q, state }) => h('li', { class: `promise promise-${state.stage.toLowerCase()}` },
    h('a', { href: `#/quotes/${q.id}` }, `${q.quoteNumber} · ${q.customerSnapshot?.name ?? 'No customer'}`), `: ${state.text}`)));
  if (!more) return list;
  return h('div', {}, list, h('p', {}, h('a', { class: 'btn', href: '#/overdue' }, `View more (${overdue} overdue in all)`)));
}
