import { View, AppContext } from '../core/View.js';
import { liveCustomerNames } from '../core/CustomerNames.js';
import { h, todayIso } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import { COMPLETED_LIMIT, JOB_COLUMNS, buildJobCard, columnFor, newestCards, type JobCard, type JobColumn, type JobInvoice, type JobQuote } from './job-cards/jobCard.js';

/**
 * The Job cards screen (ticket #199): a Kanban board of accepted quotes in three columns, To do, In production and Completed.
 * A card moves forward one column at a time, by dragging it or with its button; a job in production can also go back to To do. Both use the normal status change, so the quote rules still apply.
 * Clicking a card opens its quote.
 * Moving a card into In production records that day as its start date, and the finish date is worked out from it.
 * A completed job offers "Preview invoice" and "Download invoice PDF"; if its invoice does not exist yet the person is asked first, then it is made.
 */
export class JobCardsView extends View {
  readonly title = 'Job cards';
  private board!: HTMLElement;
  private dragging: JobCard | null = null;
  /** How many Completed and Invoiced jobs there are in all (the board only loads the newest ones). */
  private doneTotal = 0;

  /** @param ctx what every screen shares (services, notices, the router) */
  constructor(ctx: AppContext) { super(ctx); }

  /**
   * Builds the screen and fills the board.
   * @param root where the screen is drawn
   */
  async render(root: HTMLElement): Promise<void> {
    this.board = h('div', { class: 'board', id: 'job-board' });
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Job cards'), h('a', { class: 'btn', href: '#/quotes' }, 'All quotes')),
      h('p', { class: 'muted' }, 'Accepted quotes as jobs. Click a card to open its quote. Drag a card to the next column, or use its button; a job in production can go back to To do. Starting a job records today as its start date.'),
      this.board);
    await this.reload();
  }

  /** Loads the jobs and draws the three columns again. */
  private async reload(): Promise<void> {
    // One call returns what the board shows: the open jobs, the newest finished jobs and only their invoices (#346).
    const data = await this.attempt(() => this.s.dashboard.jobBoard());
    if (!data) return;
    const quotes = [...data.open, ...data.done] as unknown as JobQuote[];
    this.doneTotal = data.doneTotal;
    const invoices = new Map<number, JobInvoice>(data.invoices.map(i => [i.sourceQuoteId, i]));   // by the quote each came from
    // Accepted quotes carry their own copy of the customer; for old data without one the live name is read by id (the customer list stops at 500, #316).
    const names = (await this.attempt(() => liveCustomerNames(id => this.s.customers.get(id), quotes))) ?? new Map<number, string>();
    const cards = quotes.map(q => buildJobCard(q, q.customerId != null ? names.get(q.customerId) : undefined, invoices.get(q.id), todayIso()));
    this.board.replaceChildren(...JOB_COLUMNS.map(col => this.column(col, cards.filter(c => c.column === col.status))));
  }

  /**
   * One column of the board.
   * @param col which column this is
   * @param cards the cards that belong in it
   * @returns the column element, which accepts a dropped card when that card may move here
   */
  private column(col: JobColumn, cards: JobCard[]): HTMLElement {
    const allows = (): boolean => {   // a card may go to the next column, or In production may go back to To do
      const from = this.dragging && columnFor(this.dragging.column);
      return !!from && (from.next === col.status || from.back === col.status);
    };
    const total = col.status === 'COMPLETED' ? this.doneTotal : cards.length;   // the Completed column loads only its newest cards
    const { shown } = col.status === 'COMPLETED' ? newestCards(cards, COMPLETED_LIMIT) : { shown: cards };
    const hidden = Math.max(0, total - shown.length);
    const el = h('section', { class: 'board-col', 'data-status': col.status, 'aria-label': `${col.title}, ${total} jobs` },
      h('h2', {}, col.title, ' ', h('span', { class: 'board-count' }, String(total))),
      ...(shown.length ? shown.map(c => this.card(c)) : [h('p', { class: 'muted board-empty' }, 'Nothing here.')]),
      hidden ? h('p', { class: 'muted board-more' }, `Showing the newest ${shown.length}. ${hidden} older ${hidden === 1 ? 'job is' : 'jobs are'} on the Quotes page.`) : null);
    el.addEventListener('dragover', e => { if (allows()) { e.preventDefault(); el.classList.add('drop-ok'); } });
    el.addEventListener('dragleave', () => el.classList.remove('drop-ok'));
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('drop-ok'); if (allows()) void this.move(this.dragging!, col.status, col.title); });
    return el;
  }

  /**
   * One job card.
   * @param c what the card says
   * @returns the card element: draggable, with a button for the next step when there is one
   */
  private card(c: JobCard): HTMLElement {
    const col = columnFor(c.column);
    const row = (label: string, value: string) => h('div', { class: 'job-row' }, h('dt', {}, label), h('dd', {}, value));
    const card = h('article', { class: 'job-card', draggable: col.next || col.back ? 'true' : 'false', 'data-id': c.id },
      h('h3', {}, h('a', { href: `#/quotes/${c.id}` }, c.title)),
      h('dl', { class: 'job-facts' }, row('Client', c.client), row('Product', c.products), row('Created', c.created), ...c.dates.map(([l, v]) => row(l, v))),
      c.promise ? h('p', { class: `promise promise-${c.promise.stage.toLowerCase()}`, role: c.promise.stage === 'OK' ? undefined : 'alert' }, c.promise.text) : null,
      c.note ? h('p', { class: 'muted job-note' }, c.note) : null,
      h('p', { class: 'job-price' }, c.price),
      col.next || col.back ? h('div', { class: 'job-move-actions' },
        col.next ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.move(c, col.next, columnFor(col.next).title) }, col.nextLabel) : null,
        col.back ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.move(c, col.back, columnFor(col.back).title) }, col.backLabel) : null) : null,
      c.invoiceButtons ? h('div', { class: 'job-invoice-actions' },
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.invoicePdf(c, 'preview') }, 'Preview invoice'),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.invoicePdf(c, 'save') }, 'Download invoice PDF')) : null);
    // Clicking anywhere on the card (not on a button or link, which do their own thing) opens the whole quote.
    card.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('button, a')) this.ctx.router.go(`/quotes/${c.id}`); });
    card.addEventListener('dragstart', e => { this.dragging = c; e.dataTransfer?.setData('text/plain', String(c.id)); card.classList.add('dragging'); });
    card.addEventListener('dragend', () => { this.dragging = null; card.classList.remove('dragging'); });
    return card;
  }

  /**
   * Opens or saves the invoice of a completed job. If the invoice has not been made yet, asks first (making it takes the next invoice number and cannot be undone),
   * then makes it through the normal quote-to-invoice conversion.
   * @param c the card
   * @param action "preview" opens the PDF in the viewer; "save" asks where to save it
   */
  private async invoicePdf(c: JobCard, action: 'preview' | 'save'): Promise<void> {
    let invoiceId = c.invoice?.id;
    if (invoiceId === undefined) {
      if (!await Modal.confirm('Create the invoice now?', `${c.title} has no invoice yet. Creating it takes the next invoice number and cannot be undone. The quote then counts as invoiced.`, 'Create invoice')) return;
      const made = await this.attempt(() => this.s.invoices.convert(c.id));
      if (!made) return;
      invoiceId = made.id;
      this.ctx.notify.success(`${made.invoiceNumber} created.`);
      await this.reload();
    }
    const id = invoiceId;
    const path = await this.attempt(() => this.s.api.pdf('invoice', id, action));
    if (action === 'save' && path) this.ctx.notify.success(`PDF saved to ${path}`);
  }

  /**
   * Moves a job to the next column through the normal status change, then redraws the board.
   * @param c the card
   * @param to the status to move it to
   * @param toTitle the column's name, for the confirmation notice
   */
  private async move(c: JobCard, to: string, toTitle: string): Promise<void> {
    this.dragging = null;
    const done = await this.attempt(() => this.s.quotes.setStatus(c.id, to));
    if (done) this.ctx.notify.success(`${done.quoteNumber} moved to ${toTitle}.`);
    await this.reload();
  }
}
