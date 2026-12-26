import { Money } from '../domain/Money';
import { ValidationError } from '../domain/errors';
import type { DeliveryMethod } from '../domain/types';

/** Small shared input checks used by the services. */
export class Validators {
  /**
   * A value that must be filled in.
   * @param value what was typed
   * @param label the field's name, for the error message
   * @returns the value, trimmed
   * @throws ValidationError when it is empty
   */
  static required(value: string | undefined, label: string): string {
    const v = (value ?? '').trim();
    // Text made only of invisible characters (zero-width spaces, blank braille from a WhatsApp paste) counts as empty.
    if (!v || !v.replace(/[\p{Cf}\u2800\u3164\uFFA0\s]/gu, '')) throw new ValidationError(`${label} is required.`);
    return v;
  }
  /**
   * A required name (material, product or client) with a capital letter on every word. Only the first letter of each word
   * (after a space or hyphen) is raised; the rest is left as typed, so "UV" and "McDonald" survive. Extra spaces are squeezed.
   * @param value what was typed
   * @param label the field's name, for the error message
   * @returns the name, trimmed and capitalised
   * @throws ValidationError when it is empty
   */
  static name(value: string | undefined, label: string): string {
    return Validators.required(value, label).replace(/\s+/g, ' ').replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  }
  /**
   * An optional e-mail address: empty, or something that looks like name@place.tld.
   * @param value what was typed
   * @returns the address, trimmed ('' when none)
   * @throws ValidationError when it is not empty and not an address
   */
  static email(value: string | undefined): string {
    const v = (value ?? '').trim();
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ValidationError('Email address is not valid.', 'email');
    return v;
  }
  /**
   * A required date in the form YYYY-MM-DD.
   * @param value what was typed
   * @param label the field's name, for the error message
   * @returns the date, trimmed
   * @throws ValidationError when it is not a valid date
   */
  static date(value: string | null | undefined, label: string): string {
    const v = (value ?? '').trim();
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
    // Round-trip: Date.parse accepts 2026-02-31 and rolls it into March, so the day must come back unchanged.
    if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== v) throw new ValidationError(`${label} must be a valid date.`);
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
  /**
   * Non-negative amount normalised to two decimals, e.g. "12" -> "12.00". Empty means 0.
   * @param value what was typed
   * @param label the field's name, for the error message
   * @returns the amount with two decimals
   * @throws ValidationError when it is not a number or is negative
   */
  static amount(value: string | undefined, label: string): string {
    const v = (value ?? '').toString().trim() || '0';
    let m: Money;
    try { m = Money.of(v); } catch { throw new ValidationError(`${label} is not a valid number.`); }
    if (m.isNegative()) throw new ValidationError(`${label} cannot be negative.`);
    return m.round().toString();
  }
}
