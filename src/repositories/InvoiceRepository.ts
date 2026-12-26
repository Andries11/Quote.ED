import { BaseRepository } from './BaseRepository';
import { parseJson, toJson } from './DocumentRows';
import type { CustomerSnapshot, DocumentItem, Invoice, InvoiceStatus, Payment, SellerSettings, SyncCheck } from '../domain/types';

type Row = Omit<Invoice, 'items' | 'customerSnapshot' | 'sellerSnapshot' | 'payments'> & { customerSnapshot: string; sellerSnapshot: string; payments?: string };
export type NewInvoice = Omit<Invoice, 'id' | 'items' | 'createdAt' | 'updatedAt' | 'payments'>;

export class InvoiceRepository extends BaseRepository {
  private flagTable: boolean | undefined;

  insert(inv: NewInvoice, items: Omit<DocumentItem, 'id'>[]): number {
    const now = this.now();
    const info = this.db.prepare(`INSERT INTO invoice (invoiceNumber, sourceQuoteId, customerId, invoiceDate, dueDate, status, paymentTerms, subject,
      discountType, discountValue, discountAmount, subtotal, paymentMade, finalTotal, balanceDue, currencyCode, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
      VALUES (@invoiceNumber, @sourceQuoteId, @customerId, @invoiceDate, @dueDate, @status, @paymentTerms, @subject,
      @discountType, @discountValue, @discountAmount, @subtotal, @paymentMade, @finalTotal, @balanceDue, @currencyCode, @notes, @terms, @customerSnapshot, @sellerSnapshot, @now, @now)`)
      .run({ ...inv, customerSnapshot: toJson(inv.customerSnapshot), sellerSnapshot: toJson(inv.sellerSnapshot), now });
    const id = Number(info.lastInsertRowid);
    const ins = this.db.prepare(`INSERT INTO invoice_item (invoiceId, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, unitCost)
      VALUES (@invoiceId, @position, @productId, @productNameSnapshot, @descriptionSnapshot, @unitLabelSnapshot, @quantity, @unitPrice, @lineTotal, @unitCost)`);
    for (const it of items) ins.run({ ...it, invoiceId: id });
    return id;
  }

  get(id: number): Invoice | null {
    const r = this.db.prepare('SELECT * FROM invoice WHERE id = ?').get(id) as Row | undefined;
    return r ? this.hydrate(r) : null;
  }

  getBySourceQuote(quoteId: number): Invoice | null {
    const r = this.db.prepare('SELECT * FROM invoice WHERE sourceQuoteId = ?').get(quoteId) as Row | undefined;
    return r ? this.hydrate(r) : null;
  }

  /** Search by number, customer, status and source quote number (spec §7). */
  search(text = '', status?: InvoiceStatus): Invoice[] {
    const rows = this.db.prepare(`SELECT i.* FROM invoice i JOIN quote q ON q.id = i.sourceQuoteId
      WHERE (i.invoiceNumber LIKE @q ESCAPE '\\' OR q.quoteNumber LIKE @q ESCAPE '\\' OR i.customerSnapshot LIKE @q ESCAPE '\\')
      AND (@status IS NULL OR i.status = @status) ORDER BY i.id DESC LIMIT 500`).all({ q: this.like(text), status: status ?? null }) as Row[];
    return rows.map(r => this.hydrate(r));
  }

  /**
   * Moves every invoice of one customer to another, whatever its status (#483, merging duplicate customers).
   * @param fromId the customer being merged away
   * @param toId the customer that is kept
   */
  reassignCustomer(fromId: number, toId: number): void {
    this.db.prepare('UPDATE invoice SET customerId = ? WHERE customerId = ?').run(toId, fromId);
  }

  /**
   * The invoices made from the given quotes (for the Job cards board, #346).
   * @param quoteIds the source quotes
   * @returns their invoices, newest first
   */
  forQuotes(quoteIds: number[]): Invoice[] {
    if (!quoteIds.length) return [];
    const rows = this.db.prepare('SELECT * FROM invoice WHERE sourceQuoteId IN (SELECT value FROM json_each(?)) ORDER BY id DESC').all(JSON.stringify(quoteIds)) as Row[];
    return rows.map(r => this.hydrate(r));
  }

  forCustomer(customerId: number): Invoice[] {
    return (this.db.prepare('SELECT * FROM invoice WHERE customerId = ? ORDER BY id DESC').all(customerId) as Row[]).map(r => this.hydrate(r));
  }

  /**
   * Replaces only the customer snapshot of one invoice (the seller snapshot and the amounts stay as issued).
   * @param id the invoice
   * @param customer the customer details to store
   */
  setCustomerSnapshot(id: number, customer: CustomerSnapshot): void {
    this.db.prepare('UPDATE invoice SET customerSnapshot = ? WHERE id = ?').run(toJson(customer), id);
  }

  /**
   * Saves status and payment.
   * @param id the invoice
   * @param status its new status
   * @param paymentMade the total paid
   * @param balanceDue what is still owed
   */
  updateStatusAndPayment(id: number, status: InvoiceStatus, paymentMade: string, balanceDue: string): void {
    this.db.prepare('UPDATE invoice SET status=?, paymentMade=?, balanceDue=?, updatedAt=? WHERE id=?').run(status, paymentMade, balanceDue, this.now(), id);
  }

  /**
   * Marks unpaid or part-paid invoices whose due day has passed as overdue (#179). Amounts are not touched.
   * @param today today's date, YYYY-MM-DD
   * @returns how many invoices were changed
   */
  markOverdue(today: string): number {
    return this.db.prepare("UPDATE invoice SET status = 'OVERDUE', updatedAt = ? WHERE status IN ('ISSUED','PARTIALLY_PAID') AND dueDate < ?").run(this.now(), today).changes;
  }

  /**
   * Stores the payment list of an invoice together with the amount paid, the balance and the status that follow from it (#178).
   * @param id the invoice
   * @param payments the whole new list
   * @param status the new status
   * @param paymentMade the total of the list
   * @param balanceDue the total less the amount paid
   */
  setPayments(id: number, payments: Payment[], status: InvoiceStatus, paymentMade: string, balanceDue: string): void {
    this.db.prepare('UPDATE invoice SET payments=?, status=?, paymentMade=?, balanceDue=?, updatedAt=? WHERE id=?').run(JSON.stringify(payments), status, paymentMade, balanceDue, this.now(), id);
  }

  countByStatus(): Record<string, number> {
    const rows = this.db.prepare('SELECT status, COUNT(*) AS n FROM invoice GROUP BY status').all() as { status: string; n: number }[];
    return Object.fromEntries(rows.map(r => [r.status, r.n]));
  }

  /**
   * @returns false only for a file still in a layout from before the flag table (migration 18): the old-layout migration tests run this code on such files; a real file is always migrated first
   */
  private hasFlagTable(): boolean {
    this.flagTable ??= !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'invoice_sync_check'").get();
    return this.flagTable;
  }

  /**
   * Takes away the "check the amount paid" flag of one invoice (#513); nothing happens when there is none.
   * @param id the invoice
   */
  clearSyncCheck(id: number): void {
    if (!this.hasFlagTable()) return;
    this.db.prepare('DELETE FROM invoice_sync_check WHERE invoiceId = ?').run(id);
  }

  /**
   * @param r an invoice row as stored
   * @returns the invoice with its lines, its snapshots and, when sync replaced a higher amount paid, the flag to check it (#513)
   */
  private hydrate(r: Row): Invoice {
    const items = this.db.prepare('SELECT id, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal, unitCost FROM invoice_item WHERE invoiceId = ? ORDER BY position').all(r.id) as DocumentItem[];
    const syncCheck = !this.hasFlagTable() ? null : (this.db.prepare('SELECT keptPaid, replacedPaid FROM invoice_sync_check WHERE invoiceId = ?').get(r.id) as SyncCheck | undefined) ?? null;
    return { ...r, customerSnapshot: parseJson<CustomerSnapshot>(r.customerSnapshot)!, sellerSnapshot: parseJson<SellerSettings>(r.sellerSnapshot)!, items, syncCheck, payments: parseJson<Payment[]>(r.payments ?? '[]') ?? [] };
  }
}
