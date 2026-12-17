import { Money } from '../domain/Money';
import { ValidationError } from '../domain/errors';
import type { DeliveryMethod } from '../domain/types';

/** Small shared input checks used by the services. */
export class Validators {
  static required(value: string | undefined, label: string): string {
    const v = (value ?? '').trim();
    if (!v) throw new ValidationError(`${label} is required.`);
    return v;
  }
  static email(value: string | undefined): string {
    const v = (value ?? '').trim();
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ValidationError('Email address is not valid.', 'email');
    return v;
  }
  static date(value: string | null | undefined, label: string): string {
    const v = (value ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new ValidationError(`${label} must be a valid date.`);
    return v;
  }
  /**
   * Checks the way an order reaches the customer (ticket #234).
   * @param value "COLLECTION" or "COURIER"; empty or missing means Collection
   * @returns the method, upper case
   */
  static deliveryMethod(value: string | undefined | null): DeliveryMethod {
    const v = (value ?? '').toString().trim().toUpperCase();
    if (v === '') return 'COLLECTION';
    if (v !== 'COLLECTION' && v !== 'COURIER') throw new ValidationError('Delivery must be Collection or Courier.', 'deliveryMethod');
    return v;
  }
  /** Non-negative amount normalised to two decimals, e.g. "12" -> "12.00". */
  static amount(value: string | undefined, label: string): string {
    const v = (value ?? '').toString().trim() || '0';
    let m: Money;
    try { m = Money.of(v); } catch { throw new ValidationError(`${label} is not a valid number.`); }
    if (m.isNegative()) throw new ValidationError(`${label} cannot be negative.`);
    return m.round().toString();
  }
}
