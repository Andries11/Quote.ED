import { warningsFor, type Watched } from './PromiseWatch.js';

/** How many overdue jobs the Dashboard banner and the start-up window list before they offer "View more" (ticket #481). */
export const OVERDUE_PREVIEW = 5;

/** The customer id used for overdue quotes that have no customer, so they still get a row and a route. */
export const NO_CUSTOMER = 0;

/** One row of the "Overdue quotes" table: a customer and how many of their jobs are past the promised date. */
export interface OverdueGroup<T extends Watched> { customerId: number; name: string; quotes: T[] }

/**
 * The jobs that are past the date promised to the customer, most overdue first.
 * @param quotes the quotes to look through
 * @param today today, as yyyy-mm-dd
 * @returns only the OVERDUE jobs
 */
export function overdueQuotes<T extends Watched>(quotes: T[], today: string): T[] {
  return warningsFor(quotes, today).filter(w => w.state.stage === 'OVERDUE').map(w => w.quote);
}

/**
 * Groups overdue jobs by the person they are quoted to (the customer). Customers with the most overdue jobs come first, then by name.
 * @param quotes the quotes to look through
 * @param today today, as yyyy-mm-dd
 * @returns one group per customer, each holding that customer's overdue quotes (most overdue first)
 */
export function groupOverdue<T extends Watched>(quotes: T[], today: string): OverdueGroup<T>[] {
  const groups = new Map<number, OverdueGroup<T>>();
  for (const q of overdueQuotes(quotes, today)) {
    const id = q.customerId ?? NO_CUSTOMER;
    const g = groups.get(id) ?? { customerId: id, name: q.customerSnapshot?.name ?? 'No customer', quotes: [] };
    g.quotes.push(q);
    groups.set(id, g);
  }
  return [...groups.values()].sort((a, b) => b.quotes.length - a.quotes.length || a.name.localeCompare(b.name));
}
