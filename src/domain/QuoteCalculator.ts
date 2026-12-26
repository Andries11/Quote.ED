import { Money } from './Money';
import { ValidationError } from './errors';
import type { DiscountType, Totals } from './types';

export interface CalcLine { quantity: string; unitPrice: string }
export interface CalcDiscount { type: DiscountType; value: string }

/**
 * Pure commercial calculations (spec §5). Used by QuoteService before every save/issue
 * (NFR-04) so the UI is never trusted for totals. No tax branch exists by design.
 */
export class QuoteCalculator {
  calculate(lines: CalcLine[], discount: CalcDiscount): Totals {
    const lineTotals = lines.map((l, i) => this.lineTotal(l, i));
    const subtotal = lineTotals.reduce((s, t) => s.plus(t), Money.zero()).round();
    const discountAmount = this.discountAmount(subtotal, discount);
    const finalTotal = subtotal.minus(discountAmount).round();
    if (finalTotal.isNegative()) throw new ValidationError('Final total cannot be below zero.');
    return {
      subtotal: subtotal.toString(),
      discountAmount: discountAmount.toString(),
      finalTotal: finalTotal.toString(),
      lineTotals: lineTotals.map(String),
    };
  }

  lineTotal(line: CalcLine, index = 0): Money {
    const qty = this.parse(line.quantity, `Quantity (line ${index + 1})`);
    const price = this.parse(line.unitPrice, `Unit price (line ${index + 1})`);
    if (!qty.gt(Money.zero())) throw new ValidationError(`Quantity must be greater than zero (line ${index + 1}).`, 'quantity');
    if (price.isNegative()) throw new ValidationError(`Unit price cannot be negative (line ${index + 1}).`, 'unitPrice');
    return qty.times(price).round();
  }

  discountAmount(subtotal: Money, d: CalcDiscount): Money {
    if (d.type === 'NONE') return Money.zero();
    const value = this.parse(d.value || '0', 'Discount');
    if (value.isNegative()) throw new ValidationError('Discount cannot be negative.', 'discountValue');
    let amount: Money;
    if (d.type === 'PERCENT') {
      if (value.gt(Money.of(100))) throw new ValidationError('Percentage discount cannot exceed 100%.', 'discountValue');
      amount = subtotal.times(value).dividedBy(100).round();
    } else if (d.type === 'FIXED') {
      amount = value.round();
    } else {
      throw new ValidationError('Discount must be a percentage or a fixed amount.', 'discountType');
    }
    if (amount.gt(subtotal)) throw new ValidationError('Discount cannot exceed the subtotal.', 'discountValue');
    return amount;
  }

  /** Invoice balance (spec §5): finalTotal − paymentMade, validated. */
  balanceDue(finalTotal: string, paymentMade: string): string {
    const total = Money.of(finalTotal);
    const paid = this.parse(paymentMade || '0', 'Payment made');
    if (paid.isNegative()) throw new ValidationError('Payment made cannot be negative.', 'paymentMade');
    if (paid.gt(total)) throw new ValidationError('Payment made cannot exceed the final total.', 'paymentMade');
    return total.minus(paid).round().toString();
  }

  private parse(text: string, label: string): Money {
    try { return Money.of(text); } catch { throw new ValidationError(`${label} is not a valid number.`); }
  }
}
