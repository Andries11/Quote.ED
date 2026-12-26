import type { Customer, Quote } from '../types.js';

/**
 * The live names of the customers of quotes that carry no frozen customer copy (drafts, #56). Each customer is read by its id, because the
 * customer list stops at 500 and a customer past it would show no name (#316). Each customer is read once, however many quotes it has.
 * @param get reads one customer by id
 * @param quotes the quotes being shown
 * @returns customer id to name, for the quotes without a frozen copy
 */
export async function liveCustomerNames(get: (id: number) => Promise<Customer>, quotes: Pick<Quote, 'customerId' | 'customerSnapshot'>[]): Promise<Map<number, string>> {
  const ids = [...new Set(quotes.filter(q => !q.customerSnapshot && q.customerId != null).map(q => q.customerId as number))];
  const found = await Promise.all(ids.map(id => get(id)));
  return new Map(found.map(c => [c.id, c.name]));
}

/**
 * The customer name a quote row shows: the frozen copy if the quote has one, otherwise the customer's live name (#56, #564).
 * @param q the quote being shown
 * @param names the live names from `liveCustomerNames`
 * @returns the name, or an empty string when the quote has no customer
 */
export function quoteCustomerName(q: Pick<Quote, 'customerId' | 'customerSnapshot'>, names: Map<number, string>): string {
  return q.customerSnapshot?.name ?? (q.customerId != null ? names.get(q.customerId) : undefined) ?? '';
}
