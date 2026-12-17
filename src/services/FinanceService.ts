import { FinanceRepository } from '../repositories/FinanceRepository';
import { Money } from '../domain/Money';
import { ValidationError } from '../domain/errors';

/** One line of the sales history. `cost` and `profit` are '' when a line of the sale has no recorded cost. */
export interface SaleItem { invoiceId: number; invoiceNumber: string; date: string; customer: string; status: string; sales: string; cost: string; profit: string; complete: boolean }
/** The totals over the listed sales. Profit and cost only add up the sales whose cost is fully recorded. */
export interface SalesTotals { sales: string; cost: string; profit: string; count: number; missingCost: number }
export interface SalesReport { rows: SaleItem[]; totals: SalesTotals }

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sales and profit for the "Sales & profit" tab (ticket #255). A sale is an issued or paid invoice.
 * Profit = what the customer pays (after any discount) minus the cost frozen on each line. Private: never printed.
 */
export class FinanceService {
  /** @param repo reads the sales from the database */
  constructor(private readonly repo: FinanceRepository) {}

  /**
   * Builds the sales history and its totals.
   * @param from first day to include, or '' / left out for no start
   * @param to last day to include, or '' / left out for no end
   * @returns the sales (oldest first) and the totals
   */
  sales(from = '', to = ''): SalesReport {
    for (const d of [from, to]) if (d && !DAY.test(d)) throw new ValidationError('Dates must look like 2026-03-01.');
    let sales = Money.zero(), cost = Money.zero(), profit = Money.zero(), missing = 0;
    const rows = this.repo.sales(from, to).map((s): SaleItem => {
      const complete = s.lines.every(l => l.unitCost !== '');
      const lineCost = complete ? s.lines.reduce((sum, l) => sum.plus(Money.of(l.unitCost).times(Money.of(l.quantity))), Money.zero()).round() : null;
      const total = Money.of(s.total);
      const saleProfit = lineCost ? total.minus(lineCost) : null;
      sales = sales.plus(total);
      if (lineCost && saleProfit) { cost = cost.plus(lineCost); profit = profit.plus(saleProfit); } else missing++;
      return {
        invoiceId: s.invoiceId, invoiceNumber: s.invoiceNumber, date: s.date, customer: s.customer, status: s.status, sales: total.toString(),
        cost: lineCost ? lineCost.toString() : '', profit: saleProfit ? saleProfit.toString() : '', complete,
      };
    });
    return { rows, totals: { sales: sales.toString(), cost: cost.toString(), profit: profit.toString(), count: rows.length, missingCost: missing } };
  }
}
