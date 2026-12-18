/** The few facts about a quote that the draft check needs. */
export interface DraftInfo { id: number; quoteNumber: string; customerId: number | null; status: string; subject: string; quoteDate: string }

/**
 * Finds the draft quotes of one customer, so the quote form can ask before a second draft is started (ticket #242).
 * @param quotes the quotes to look through
 * @param customerId the customer being quoted; null (none chosen yet) never matches
 * @param exceptId a quote to leave out (the draft being edited), if any
 * @returns that customer's drafts, newest first
 */
export function draftsFor<T extends DraftInfo>(quotes: T[], customerId: number | null, exceptId?: number | null): T[] {
  if (customerId == null) return [];
  return quotes.filter(q => q.status === 'DRAFT' && q.customerId === customerId && q.id !== exceptId).sort((a, b) => b.id - a.id);
}

/**
 * Whether a form holds enough to be saved as a draft when the user leaves it: at least one line with an item name AND a price,
 * or (ticket #393) a client AND a subject, so a quote that was only just started is not lost.
 * @param items the lines as typed
 * @param customerId the customer chosen, or null/undefined for none
 * @param subject the subject typed, if any
 * @returns true if saving would succeed and keep something worth keeping
 */
export function worthSaving(items: { name: string; unitPrice: string }[], customerId?: number | null, subject?: string): boolean {
  if (customerId != null && (subject ?? '').trim() !== '') return true;
  return items.some(i => i.name.trim() !== '' && i.unitPrice.trim() !== '');
}

/**
 * Leaves out the lines nobody typed in, such as the empty line "+ Add item" makes: nothing in the item, description, price or private
 * production time and its unit. Quantity and unit start filled in (1, each), so they alone do not count. A half-filled line is kept,
 * so saving still says what it needs (ticket #336).
 * @param items the lines as typed
 * @returns the lines that have something typed in them, in the same order
 */
export function withoutEmptyLines<T extends { name: string; description: string; unitPrice: string; productionValue?: string; productionUnit?: string }>(items: T[]): T[] {
  return items.filter(i => [i.name, i.description, i.unitPrice, i.productionValue ?? '', i.productionUnit ?? ''].some(v => v.trim() !== ''));
}

/**
 * The question shown when the customer already has draft quotes.
 * @param customerName the customer's name
 * @param drafts that customer's drafts, newest first (at least one)
 * @returns the sentence to show
 */
export function draftQuestion(customerName: string, drafts: DraftInfo[]): string {
  const [latest] = drafts;
  if (drafts.length === 1) return `${customerName} already has a draft quote: ${latest.quoteNumber}${latest.subject ? ` (${latest.subject})` : ''}. Carry on with that draft, or start a brand new quote and leave the draft alone?`;
  return `${customerName} already has ${drafts.length} draft quotes: ${drafts.map(d => d.quoteNumber).join(', ')}. Carry on with the latest (${latest.quoteNumber}), or start a brand new quote and leave the drafts alone?`;
}
