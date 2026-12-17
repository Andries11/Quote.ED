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
    const heads = this.db.prepare(`SELECT id, invoiceNumber, invoiceDate, status, finalTotal, customerSnapshot FROM invoice
      WHERE status NOT IN ('DRAFT', 'CANCELLED') AND (@from = '' OR invoiceDate >= @from) AND (@to = '' OR invoiceDate <= @to)
      ORDER BY invoiceDate, id`).all({ from, to }) as { id: number; invoiceNumber: string; invoiceDate: string; status: string; finalTotal: string; customerSnapshot: string }[];
    const lines = this.db.prepare('SELECT quantity, unitCost FROM invoice_item WHERE invoiceId = ?');
    return heads.map(h => ({
      invoiceId: h.id, invoiceNumber: h.invoiceNumber, date: h.invoiceDate, status: h.status, total: h.finalTotal,
      customer: (JSON.parse(h.customerSnapshot) as { name?: string } | null)?.name ?? '',
      lines: lines.all(h.id) as SaleLine[],
    }));
  }
}
