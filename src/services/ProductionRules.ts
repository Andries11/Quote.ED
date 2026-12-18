import { ValidationError } from '../domain/errors';
import type { ProductionUnitRepository } from '../repositories/ProductionUnitRepository';

/** The rules for the expected production time and unit on a quote or a product (ticket #174). */
export class ProductionRules {
  /**
   * Checks the production time. Empty is allowed (a draft may be saved without it; issuing requires it).
   * @param value the text typed or sent
   * @param field the field that holds it, named in the error: a quote's `productionValue` (default) or a product's `defaultProductionValue` (#208)
   * @returns the trimmed value
   */
  static time(value: string | undefined, field = 'productionValue'): string {
    const v = (value ?? '').trim();
    if (v && !/^[1-9]\d{0,2}$/.test(v)) throw new ValidationError('Production time must be a whole number from 1 to 999.', field);
    return v;
  }

  /**
   * Checks the production unit against the master list. Empty is allowed.
   * @param units the master list
   * @param value the text typed or sent
   * @param field the field that holds it, named in the error: a quote's `productionUnit` (default) or a product's `defaultProductionUnit` (#208)
   * @returns the unit written exactly as the list spells it, or an empty string
   */
  static unit(units: ProductionUnitRepository, value: string | undefined, field = 'productionUnit'): string {
    const v = (value ?? '').trim();
    if (!v) return '';
    const known = units.findByName(v);
    if (!known) throw new ValidationError('Choose the production unit from the list. The list is managed in Settings.', field);
    return known.name;
  }
}
