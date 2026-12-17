import { h, todayIso } from '../core/dom.js';
import { warningsFor } from '../core/PromiseWatch.js';
import type { AppContext } from '../core/View.js';
import type { Quote } from '../types.js';

/**
 * Finds the jobs in production that are nearing, or past, the date promised to the customer (ticket #248) and lists them.
 * Used by the Dashboard banner and by the popup shown when the app opens.
 * @param ctx the application services
 * @returns the list element (one linked line per job, most urgent first), or null when no job needs a warning or the jobs could not be loaded
 */
export async function promiseList(ctx: AppContext): Promise<HTMLElement | null> {
  let quotes: Quote[];
  try { quotes = await ctx.services.quotes.search('', 'IN_PRODUCTION'); } catch { return null; }   // never let this get in the way of using the app
  const warned = warningsFor(quotes, todayIso());
  if (!warned.length) return null;
  return h('ul', { class: 'promise-list' }, ...warned.map(({ quote: q, state }) => h('li', { class: `promise promise-${state.stage.toLowerCase()}` },
    h('a', { href: `#/quotes/${q.id}` }, `${q.quoteNumber} · ${q.customerSnapshot?.name ?? 'No customer'}`), `: ${state.text}`)));
}
