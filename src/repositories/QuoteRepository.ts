import { BaseRepository } from './BaseRepository';
import { finishBy } from '../domain/FinishDate';
import { parseJson, toJson } from './DocumentRows';
import type { CustomerSnapshot, DocumentItem, Quote, QuoteStatus, SellerSettings } from '../domain/types';

type Row = Omit<Quote, 'items' | 'customerSnapshot' | 'sellerSnapshot' | 'promisedDate'> & { customerSnapshot: string | null; sellerSnapshot: string | null };
export type NewQuoteItem = Omit<DocumentItem, 'id'>;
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

  setSnapshots(id: number, customer: CustomerSnapshot, seller: SellerSettings): void {
    this.db.prepare('UPDATE quote SET customerSnapshot = ?, sellerSnapshot = ? WHERE id = ?').run(toJson(customer), toJson(seller), id);
  }

  get(id: number): Quote | null {
    const r = this.db.prepare('SELECT * FROM quote WHERE id = ?').get(id) as Row | undefined;
    return r ? this.hydrate(r) : null;
  }

  /** Search by number, customer name/company and status (spec §7). */
  search(text = '', status?: QuoteStatus): Quote[] {
    const rows = this.db.prepare(`SELECT q.* FROM quote q LEFT JOIN customer c ON c.id = q.customerId
      WHERE (q.quoteNumber LIKE @q ESCAPE '\\' OR c.name LIKE @q ESCAPE '\\' OR c.companyName LIKE @q ESCAPE '\\' OR q.subject LIKE @q ESCAPE '\\'
        OR q.customerSnapshot LIKE @q ESCAPE '\\')
      AND (@status IS NULL OR q.status = @status) ORDER BY q.id DESC LIMIT 500`).all({ q: this.like(text), status: status ?? null }) as Row[];
    return rows.map(r => this.hydrate(r));
  }

  forCustomer(customerId: number): Quote[] {
    return (this.db.prepare('SELECT * FROM quote WHERE customerId = ? ORDER BY id DESC').all(customerId) as Row[]).map(r => this.hydrate(r));
  }

  countByStatus(): Record<string, number> {
    const rows = this.db.prepare('SELECT status, COUNT(*) AS n FROM quote GROUP BY status').all() as { status: string; n: number }[];
    return Object.fromEntries(rows.map(r => [r.status, r.n]));
  }

  private hydrate(r: Row): Quote {
    const items = this.db.prepare('SELECT id, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, productionValue, productionUnit, unitCost FROM quote_item WHERE quoteId = ? ORDER BY position').all(r.id) as DocumentItem[];
    return { ...r, promisedDate: r.startedAt ? finishBy(r.startedAt, r.productionValue, r.productionUnit) : null, customerSnapshot: parseJson<CustomerSnapshot>(r.customerSnapshot), sellerSnapshot: parseJson<SellerSettings>(r.sellerSnapshot), items };
  }
}
