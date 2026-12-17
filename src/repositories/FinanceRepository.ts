import { BaseRepository } from './BaseRepository';

/** One invoice line as the finance tracker needs it. */
export interface SaleLine { quantity: string; unitCost: string }
/** One sale (an issued or paid invoice) with its lines. */
export interface SaleRow { invoiceId: number; invoiceNumber: string; date: string; customer: string; status: string; total: string; lines: SaleLine[] }

/** Reads sales for the finance tracker (ticket #255). Read-only. */
export class FinanceRepository extends BaseRepository {
  /**
   * Lists the invoices that count as sales: every invoice that is not a draft and not cancelled.
   * @param from first day to include (YYYY-MM-DD), or '' for no start
   * @param to last day to include (YYYY-MM-DD), or '' for no end
   * @returns the sales, oldest first, each with its lines
   */
  sales(from: string, to: string): SaleRow[] {
    const where = `status NOT IN ('DRAFT', 'CANCELLED') AND (@from = '' OR invoiceDate >= @from) AND (@to = '' OR invoiceDate <= @to)`;
    const heads = this.db.prepare(`SELECT id, invoiceNumber, invoiceDate, status, finalTotal, customerSnapshot FROM invoice
      WHERE ${where} ORDER BY invoiceDate, id`).all({ from, to }) as { id: number; invoiceNumber: string; invoiceDate: string; status: string; finalTotal: string; customerSnapshot: string }[];
    // One query for every line of the listed invoices (no per-invoice query), grouped here.
    const all = this.db.prepare(`SELECT invoiceId, quantity, unitCost FROM invoice_item
      WHERE invoiceId IN (SELECT id FROM invoice WHERE ${where}) ORDER BY id`).all({ from, to }) as (SaleLine & { invoiceId: number })[];
    const byInvoice = new Map<number, SaleLine[]>();
    for (const l of all) {
      const list = byInvoice.get(l.invoiceId) ?? [];
      list.push({ quantity: l.quantity, unitCost: l.unitCost });
      byInvoice.set(l.invoiceId, list);
    }
    return heads.map(h => ({
      invoiceId: h.id, invoiceNumber: h.invoiceNumber, date: h.invoiceDate, status: h.status, total: h.finalTotal,
      customer: (JSON.parse(h.customerSnapshot) as { name?: string } | null)?.name ?? '',
      lines: byInvoice.get(h.id) ?? [],
    }));
  }
}
