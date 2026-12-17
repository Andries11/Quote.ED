import { ValidationError } from '../domain/errors';
import { ADDRESS_PARTS, PROVINCES, type AddressFields } from '../domain/types';

/** The rules for a structured address, shared by Business settings and the customer's billing and shipping address (tickets #238 and #253). */
export class AddressRules {
  /**
   * Trims the five address fields of a prefix and checks them: the province must be one of the nine in the list and the postal code 4 digits (both may be empty).
   * @param input an object holding fields such as billingStreet, billingSuburb ... (anything missing counts as empty)
   * @param prefix "billing", "shipping" or "address"
   * @returns the five cleaned fields, named with the prefix
   */
  static clean<P extends string>(input: object, prefix: P): AddressFields<P> {
    const given = input as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const part of ADDRESS_PARTS) out[prefix + part] = String(given[prefix + part] ?? '').trim();
    if (out[`${prefix}Province`] && !(PROVINCES as readonly string[]).includes(out[`${prefix}Province`])) throw new ValidationError('Choose a province from the list.', `${prefix}Province`);
    if (out[`${prefix}PostalCode`] && !/^\d{4}$/.test(out[`${prefix}PostalCode`])) throw new ValidationError('Postal code must be 4 digits.', `${prefix}PostalCode`);
    return out as AddressFields<P>;
  }

  /**
   * @param value an object holding address fields
   * @param prefix "billing", "shipping" or "address"
   * @returns true when at least one of the five fields has text
   */
  static has(value: object, prefix: string): boolean {
    return ADDRESS_PARTS.some(part => String((value as Record<string, unknown>)[prefix + part] ?? '').trim() !== '');
  }
}
