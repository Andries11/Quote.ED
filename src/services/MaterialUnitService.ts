import { MaterialUnitRepository, type MaterialUnit } from '../repositories/MaterialUnitRepository';
import { Database } from '../infra/Database';
import { NotFoundError, ValidationError } from '../domain/errors';

const MAX_NAME = 30;

/** The master list of material units (each, meter, pair, ...), managed in Settings (ticket #387). */
export class MaterialUnitService {
  /**
   * @param repo the unit list in the database
   * @param database used to make a rename atomic
   */
  constructor(private readonly repo: MaterialUnitRepository, private readonly database: Database) {}

  /**
   * Lists the units for the Materials form and the Settings screen.
   * @returns the units, oldest first
   */
  list(): MaterialUnit[] { return this.repo.list(); }

  /**
   * Adds a unit.
   * @param name the unit, for example "roll"
   * @returns the saved unit
   */
  add(name: string): MaterialUnit { return this.repo.add(this.clean(name, null)); }

  /**
   * Renames a unit. Every material that uses it follows the new name.
   * @param id the unit's id
   * @param name the new name
   * @returns the renamed unit
   */
  rename(id: number, name: string): MaterialUnit {
    const unit = this.get(id);
    const next = this.clean(name, id);
    this.database.transaction(() => { this.repo.setName(id, next); this.repo.moveUsers(unit.name, next); });
    return this.get(id);
  }

  /**
   * Removes a unit, but only when no material still uses it.
   * @param id the unit's id
   */
  remove(id: number): void {
    const unit = this.get(id);
    const n = this.repo.usage(unit.name);
    if (n) throw new ValidationError(`"${unit.name}" is still used by ${n} material${n === 1 ? '' : 's'}. Change those first, then remove the unit.`);
    this.repo.remove(id);
  }

  /**
   * Finds one unit or fails.
   * @param id the unit's id
   * @returns the unit
   */
  private get(id: number): MaterialUnit { const u = this.repo.get(id); if (!u) throw new NotFoundError('Material unit', id); return u; }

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
