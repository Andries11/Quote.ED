import { BaseRepository } from './BaseRepository';
import { finishBy } from '../domain/FinishDate';
import { parseJson, toJson } from './DocumentRows';
import type { CustomerSnapshot, DocumentItem, Quote, QuoteStatus, SellerSettings } from '../domain/types';

type Row = Omit<Quote, 'items' | 'customerSnapshot' | 'sellerSnapshot' | 'promisedDate'> & { customerSnapshot: string | null; sellerSnapshot: string | null };
export type NewQuoteItem = Omit<DocumentItem, 'id'>;
/** The item columns every quote read returns, in this order. */
const ITEM_COLUMNS = 'id, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, productionValue, productionUnit, unitCost';
export type QuoteHeader = Omit<Quote, 'id' | 'startedAt' | 'promisedDate' | 'items' | 'createdAt' | 'updatedAt' | 'customerSnapshot' | 'sellerSnapshot'>;

export class QuoteRepository extends BaseRepository {
  insert(header: QuoteHeader, items: NewQuoteItem[]): number {
    const now = this.now();
    const info = this.db.prepare(`INSERT INTO quote (quoteNumber, customerId, quoteDate, expiryDate, status, subject, productionValue, productionUnit, deliveryMethod,
      discountType, discountValue, discountAmount, subtotal, finalTotal, currencyCode, notes, terms, createdAt, updatedAt)
      VALUES (@quoteNumber, @customerId, @quoteDate, @expiryDate, @status, @subject, @productionValue, @productionUnit, @deliveryMethod,
      @discountType, @discountValue, @discountAmount, @subtotal, @finalTotal, @currencyCode, @notes, @terms, @now, @now)`).run({ ...header, now });
    const id = Number(info.lastInsertRowid);
    this.replaceItems(id, items);
    return id;
  }

  /** Rewrites a draft's editable fields. The service guarantees status is DRAFT. */
  updateDraft(id: number, h: Omit<QuoteHeader, 'quoteNumber' | 'status'>, items: NewQuoteItem[]): void {
    this.db.prepare(`UPDATE quote SET customerId=@customerId, quoteDate=@quoteDate, expiryDate=@expiryDate, subject=@subject,
      productionValue=@productionValue, productionUnit=@productionUnit, deliveryMethod=@deliveryMethod, discountType=@discountType, discountValue=@discountValue,
      discountAmount=@discountAmount, subtotal=@subtotal, finalTotal=@finalTotal, currencyCode=@currencyCode, notes=@notes, terms=@terms,
      updatedAt=@now WHERE id=@id`).run({ ...h, id, now: this.now() });
    this.replaceItems(id, items);
  }

  private replaceItems(quoteId: number, items: NewQuoteItem[]): void {
    this.db.prepare('DELETE FROM quote_item WHERE quoteId = ?').run(quoteId);
    const ins = this.db.prepare(`INSERT INTO quote_item (quoteId, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, productionValue, productionUnit, unitCost)
      VALUES (@quoteId, @position, @productId, @productNameSnapshot, @descriptionSnapshot, @unitLabelSnapshot, @quantity, @unitPrice, @lineTotal, @productionValue, @productionUnit, @unitCost)`);
    for (const it of items) ins.run({ ...it, quoteId });
  }

  /**
   * Changes the status of a quote.
   * @param id the quote
   * @param status the new status
   * @param startedAt the day the job was started, given only when the quote moves to In production; otherwise the stored start day is left alone
   */
  setStatus(id: number, status: QuoteStatus, startedAt?: string): void {
    this.db.prepare('UPDATE quote SET status = ?, startedAt = COALESCE(?, startedAt), updatedAt = ? WHERE id = ?').run(status, startedAt ?? null, this.now(), id);
  }

  /**
   * Marks issued quotes whose expiry day has passed as expired (#179).
   * @param today today's date, YYYY-MM-DD
   * @returns how many quotes were changed
   */
  expireIssued(today: string): number {
    return this.db.prepare("UPDATE quote SET status = 'EXPIRED', updatedAt = ? WHERE status = 'ISSUED' AND expiryDate IS NOT NULL AND expiryDate < ?").run(this.now(), today).changes;
  }

  setSnapshots(id: number, customer: CustomerSnapshot, seller: SellerSettings): void {
    this.db.prepare('UPDATE quote SET customerSnapshot = ?, sellerSnapshot = ? WHERE id = ?').run(toJson(customer), toJson(seller), id);
  }

  /**
   * Stores the notes and terms text of one quote (used to freeze the defaults a draft was showing when it is issued, #396).
   * @param id the quote
   * @param notes the notes to store
   * @param terms the terms and conditions to store
   */
  setText(id: number, notes: string, terms: string): void {
    this.db.prepare('UPDATE quote SET notes = ?, terms = ? WHERE id = ?').run(notes, terms, id);
  }

  /**
   * Replaces only the customer snapshot of one quote (the seller snapshot and the prices stay as issued).
   * @param id the quote
   * @param customer the customer details to store
   */
  setCustomerSnapshot(id: number, customer: CustomerSnapshot): void {
    this.db.prepare('UPDATE quote SET customerSnapshot = ? WHERE id = ?').run(toJson(customer), id);
  }

  /**
   * Moves every quote of one customer to another, whatever its status (#483, merging duplicate customers).
   * @param fromId the customer being merged away
   * @param toId the customer that is kept
   */
  reassignCustomer(fromId: number, toId: number): void {
    this.db.prepare('UPDATE quote SET customerId = ? WHERE customerId = ?').run(toId, fromId);
  }

  get(id: number): Quote | null {
    const r = this.db.prepare('SELECT * FROM quote WHERE id = ?').get(id) as Row | undefined;
    return r ? this.hydrate(r) : null;
  }

  /**
   * Finds quotes by number, subject, customer name or company (live or frozen on the quote), and optionally by status (spec §7).
   * @param text what to look for ('' matches every quote)
   * @param status only quotes with this status, or all when left out
   * @returns the matching quotes with their items, newest first, at most 500; except the list of every job in production (no text), which the Overdue
   *          screens count and which must never leave out the oldest, most overdue jobs (#519)
   */
  search(text = '', status?: QuoteStatus): Quote[] {
    const lim = status === 'IN_PRODUCTION' && text.trim() === '' ? -1 : 500;
    const rows = this.db.prepare(`SELECT q.* FROM quote q LEFT JOIN customer c ON c.id = q.customerId
      WHERE (q.quoteNumber LIKE @q ESCAPE '\\' OR c.name LIKE @q ESCAPE '\\' OR c.companyName LIKE @q ESCAPE '\\' OR q.subject LIKE @q ESCAPE '\\'
        OR q.customerSnapshot LIKE @q ESCAPE '\\')
      AND (@status IS NULL OR q.status = @status) ORDER BY q.id DESC LIMIT @lim`).all({ q: this.like(text), status: status ?? null, lim }) as Row[];
    return this.hydrateAll(rows);
  }

  /**
   * The quotes the Job cards board shows (#346): every job still to do or in production, and only the newest `doneLimit` finished ones.
   * @param doneLimit how many Completed and Invoiced jobs to return (newest first)
   * @returns the open jobs (newest first), the newest finished jobs, and how many finished jobs there are in all
   */
  jobBoard(doneLimit: number): { open: Quote[]; done: Quote[]; doneTotal: number } {
    const open = this.db.prepare(`SELECT * FROM quote WHERE status IN ('ACCEPTED', 'IN_PRODUCTION') ORDER BY id DESC`).all() as Row[];
    const done = this.db.prepare(`SELECT * FROM quote WHERE status IN ('COMPLETED', 'INVOICED') ORDER BY id DESC LIMIT ?`).all(doneLimit) as Row[];
    const total = this.db.prepare(`SELECT COUNT(*) AS n FROM quote WHERE status IN ('COMPLETED', 'INVOICED')`).get() as { n: number };
    return { open: this.hydrateAll(open), done: this.hydrateAll(done), doneTotal: total.n };
  }

  /**
   * Every quote of one customer, for the customer's history (no list limit).
   * @param customerId the customer
   * @returns the customer's quotes with their items, newest first
   */
  forCustomer(customerId: number): Quote[] {
    return this.hydrateAll(this.db.prepare('SELECT * FROM quote WHERE customerId = ? ORDER BY id DESC').all(customerId) as Row[]);
  }

  countByStatus(): Record<string, number> {
    const rows = this.db.prepare('SELECT status, COUNT(*) AS n FROM quote GROUP BY status').all() as { status: string; n: number }[];
    return Object.fromEntries(rows.map(r => [r.status, r.n]));
  }

  /**
   * Turns one stored quote row into a quote with its items (one query for the items).
   * @param r the stored row
   * @returns the quote
   */
  private hydrate(r: Row): Quote {
    const items = this.db.prepare(`SELECT ${ITEM_COLUMNS} FROM quote_item WHERE quoteId = ? ORDER BY position`).all(r.id) as DocumentItem[];
    return this.toQuote(r, items);
  }

  /**
   * Turns a list of stored quote rows into quotes, reading the items of all of them in ONE query instead of one per quote (#299).
   * @param rows the stored rows, in the order the list wants
   * @returns the quotes, in the same order, each exactly as `hydrate` would give it
   */
  private hydrateAll(rows: Row[]): Quote[] {
    if (!rows.length) return [];
    const all = this.db.prepare(`SELECT quoteId, ${ITEM_COLUMNS} FROM quote_item WHERE quoteId IN (SELECT value FROM json_each(?)) ORDER BY quoteId, position`)
      .all(JSON.stringify(rows.map(r => r.id))) as (DocumentItem & { quoteId: number })[];
    const byQuote = new Map<number, DocumentItem[]>();
    for (const { quoteId, ...item } of all) {
      const list = byQuote.get(quoteId) ?? [];
      list.push(item);
      byQuote.set(quoteId, list);
    }
    return rows.map(r => this.toQuote(r, byQuote.get(r.id) ?? []));
  }

  /**
   * Builds the quote the rest of the app sees from a stored row and its items.
   * @param r the stored row
   * @param items its items, in position order
   * @returns the quote, with its promised date worked out and its snapshots read
   */
  private toQuote(r: Row, items: DocumentItem[]): Quote {
    return { ...r, promisedDate: r.startedAt ? finishBy(r.startedAt, r.productionValue, r.productionUnit) : null, customerSnapshot: parseJson<CustomerSnapshot>(r.customerSnapshot), sellerSnapshot: parseJson<SellerSettings>(r.sellerSnapshot), items };
  }
}
