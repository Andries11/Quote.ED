import { ProductionUnitRepository, type ProductionUnit } from '../repositories/ProductionUnitRepository';
import { Database } from '../infra/Database';
import { NotFoundError, ValidationError } from '../domain/errors';

const MAX_NAME = 30;

/** The master list of production units, managed in Settings (ticket #174). */
export class ProductionUnitService {
  /**
   * @param repo the unit list in the database
   * @param database used to make a rename atomic
   */
  constructor(private readonly repo: ProductionUnitRepository, private readonly database: Database) {}

  /**
   * Lists the units for the drop-downs and the Settings screen.
   * @returns the units, oldest first
   */
  list(): ProductionUnit[] { return this.repo.list(); }

  /**
   * Adds a unit.
   * @param name the unit, for example "fortnights"
   * @returns the saved unit
   */
  add(name: string): ProductionUnit { return this.repo.add(this.clean(name, null)); }

  /**
   * Renames a unit. Products and draft quotes follow the new name; issued quotes keep the text they were issued with.
   * @param id the unit's id
   * @param name the new name
   * @returns the renamed unit
   */
  rename(id: number, name: string): ProductionUnit {
    const unit = this.get(id);
    const next = this.clean(name, id);
    this.database.transaction(() => { this.repo.setName(id, next); this.repo.moveUsers(unit.name, next); });
    return this.get(id);
  }

  /**
   * Removes a unit, but only when no product and no draft quote still uses it.
   * @param id the unit's id
   */
  remove(id: number): void {
    const unit = this.get(id);
    const use = this.repo.usage(unit.name);
    if (use.products || use.draftQuotes) {
      const parts = [use.products ? `${use.products} product${use.products === 1 ? '' : 's'}` : '', use.draftQuotes ? `${use.draftQuotes} draft quote${use.draftQuotes === 1 ? '' : 's'}` : ''].filter(Boolean);
      throw new ValidationError(`"${unit.name}" is still used by ${parts.join(' and ')}. Change those first, then remove the unit.`);
    }
    this.repo.remove(id);
  }

  /**
   * Finds one unit or fails.
   * @param id the unit's id
   * @returns the unit
   */
  private get(id: number): ProductionUnit { const u = this.repo.get(id); if (!u) throw new NotFoundError('Production unit', id); return u; }

  /**
   * Checks a new name.
   * @param name what the user typed
   * @param ownId the unit being renamed, so it may keep its own name with different capitals; null when adding
   * @returns the trimmed name
   */
  private clean(name: string, ownId: number | null): string {
    const v = (name ?? '').trim();
    if (!v) throw new ValidationError('Unit name is required.');
    if (v.length > MAX_NAME) throw new ValidationError(`Unit name can be at most ${MAX_NAME} characters.`);
    const same = this.repo.findByName(v);
    if (same && same.id !== ownId) throw new ValidationError(`"${same.name}" is already in the list.`);
    return v;
  }
}
