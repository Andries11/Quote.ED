import { money } from '../../core/MoneyFormat.js';
import { finishBy } from '../../core/FinishDate.js';
import { promiseState, type PromiseStage } from '../../core/PromiseWatch.js';
import type { Quote } from '../../types.js';

/** The parts of a quote a job card needs. */
export type JobQuote = Pick<Quote, 'id' | 'quoteNumber' | 'subject' | 'status' | 'quoteDate' | 'startedAt' | 'productionValue' | 'productionUnit' | 'finalTotal' | 'currencyCode' | 'customerId' | 'customerSnapshot'>
  & { promisedDate?: string | null; items: { productNameSnapshot: string; productionValue?: string; productionUnit?: string }[] };

/** The three columns of the board, in order. Each is a quote status. */
export const JOB_COLUMNS = [
  { status: 'ACCEPTED', title: 'To do', next: 'IN_PRODUCTION', nextLabel: 'Start production', back: null, backLabel: '' },
  { status: 'IN_PRODUCTION', title: 'In production', next: 'COMPLETED', nextLabel: 'Mark completed', back: 'ACCEPTED', backLabel: 'Back to To do' },
  { status: 'COMPLETED', title: 'Completed', next: null, nextLabel: '', back: null, backLabel: '' },
] as const;

/** One column of the board, as listed in JOB_COLUMNS. */
export type JobColumn = (typeof JOB_COLUMNS)[number];

/**
 * The column with this status (ticket #208: one helper instead of repeating JOB_COLUMNS.find).
 * @param status a column's status: "ACCEPTED", "IN_PRODUCTION" or "COMPLETED"
 * @returns that column, with its title and its next and back moves
 */
export function columnFor(status: JobColumn['status']): JobColumn {
  return JOB_COLUMNS.find(c => c.status === status)!;
}

/** Every quote status that is shown on the board, in the order they are loaded. Invoiced jobs stay in Completed so their invoice buttons stay reachable. */
export const BOARD_STATUSES = ['ACCEPTED', 'IN_PRODUCTION', 'COMPLETED', 'INVOICED'] as const;

/**
 * The day a started job should be finished (ticket #241): the LATEST finish day of the line production times the merchant recorded;
 * when no line has a time that can be worked out, the time promised to the customer on the quote.
 * @param startedAt the day the job was started, as yyyy-mm-dd
 * @param q the quote (its promised time and its lines)
 * @returns the finish day as yyyy-mm-dd, or null when it cannot be worked out
 */
function jobFinishBy(startedAt: string, q: JobQuote): string | null {
  const lines = q.items.map(i => finishBy(startedAt, i.productionValue ?? '', i.productionUnit ?? '')).filter((d): d is string => d !== null);
  return lines.length ? lines.sort().at(-1) ?? null : finishBy(startedAt, q.productionValue, q.productionUnit);
}

/**
 * The board column a quote status belongs to.
 * @param status a quote status
 * @returns "ACCEPTED" (To do), "IN_PRODUCTION" or "COMPLETED" (which also holds Invoiced jobs), or null when the quote is not a job at all
 */
export function columnOf(status: string): 'ACCEPTED' | 'IN_PRODUCTION' | 'COMPLETED' | null {
  return status === 'ACCEPTED' || status === 'IN_PRODUCTION' || status === 'COMPLETED' ? status : status === 'INVOICED' ? 'COMPLETED' : null;
}

/** The invoice of a job, as far as the card needs it. */
export interface JobInvoice { id: number; invoiceNumber: string; status: string }

/** What one card shows (ticket #199). */
export interface JobCard {
  id: number; status: string;
  /** Which column it sits in (an invoiced job sits in Completed). */
  column: 'ACCEPTED' | 'IN_PRODUCTION' | 'COMPLETED';
  /** The job: quote number and subject. */
  title: string;
  client: string;
  products: string;
  /** The quote's own date, shown as "Created". */
  created: string;
  /** Label and value pairs for Started and Finish by; empty while the job is in To do. */
  dates: [label: string, value: string][];
  /** How a started job stands against the date promised to the customer; null before it starts (ticket #248). */
  promise: { stage: PromiseStage; text: string } | null;
  /** A one-line note instead of dates, e.g. "Not started yet". */
  note: string;
  price: string;
  /** The invoice made from this job, or null if there is none yet. */
  invoice: { id: number; number: string } | null;
  /** True on completed and invoiced jobs: they show "Preview invoice" and "Download invoice PDF". */
  invoiceButtons: boolean;
}

/**
 * Turns a quote into the words on its card.
 * @param q the quote (an accepted, started or completed one)
 * @param listedName the customer's name from the customer list, used only when the quote has no copy of it
 * @param invoice the invoice already made from this quote, if any
 * @param today today as yyyy-mm-dd (the promise check compares against it); defaults to the current day
 * @returns the card
 */
export function buildJobCard(q: JobQuote, listedName: string | undefined, invoice?: JobInvoice, today = new Date().toISOString().slice(0, 10)): JobCard {
  const names = [...new Set(q.items.map(i => i.productNameSnapshot).filter(Boolean))];
  const products = names.length === 0 ? 'No products' : names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} + ${names.length - 2} more`;
  const dates: JobCard['dates'] = [];
  let note = '';
  if (q.status === 'ACCEPTED') note = 'Not started yet';
  else if (!q.startedAt) dates.push(['Started', 'not recorded']);
  else dates.push(['Started', q.startedAt], ['Finish by', jobFinishBy(q.startedAt, q) ?? 'not worked out']);
  const column = columnOf(q.status) ?? 'COMPLETED';
  const invoiceButtons = column === 'COMPLETED';
  if (invoiceButtons) note = invoice ? `Invoice ${invoice.invoiceNumber} · ${statusWords(invoice.status)}` : 'No invoice yet';
  return {
    id: q.id, status: q.status, column, invoice: invoice ? { id: invoice.id, number: invoice.invoiceNumber } : null, invoiceButtons, title: q.subject ? `${q.quoteNumber} · ${q.subject}` : q.quoteNumber,
    client: q.customerSnapshot?.name ?? listedName ?? 'No client', products, created: q.quoteDate, dates, note, price: money(q.finalTotal, q.currencyCode),
    promise: column === 'IN_PRODUCTION' && q.startedAt && q.promisedDate ? (({ stage, text }) => ({ stage, text }))(promiseState(q.startedAt, q.promisedDate, today)) : null,
  };
}

/**
 * A status written for people: PARTIALLY_PAID becomes "Partially paid".
 * @param status the status code
 * @returns the words
 */
function statusWords(status: string): string {
  const words = status.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** How many cards the Completed column shows; invoiced jobs pile up over time, and every job is still on the Quotes page. */
export const COMPLETED_LIMIT = 10;

/**
 * The newest cards first, cut to a limit, for a column that would otherwise grow for ever.
 * @param cards the cards of one column
 * @param limit how many to keep
 * @returns the newest `limit` cards (the highest quote ids), and how many were left out
 */
export function newestCards(cards: JobCard[], limit: number): { shown: JobCard[]; hidden: number } {
  const sorted = [...cards].sort((a, b) => b.id - a.id);
  return { shown: sorted.slice(0, limit), hidden: Math.max(0, sorted.length - limit) };
}
