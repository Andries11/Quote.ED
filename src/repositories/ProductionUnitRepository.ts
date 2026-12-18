import { BaseRepository } from './BaseRepository';

/** One entry of the master list of production units (days, weeks, ...). */
export interface ProductionUnit { id: number; name: string }

/** What still uses a unit: products that default to it and draft quotes that carry it. Issued quotes keep their own text and are not counted. */
export interface UnitUse { products: number; draftQuotes: number }

/** Reads and writes the master list of production units (ticket #174). */
export class ProductionUnitRepository extends BaseRepository {
  /**
   * Lists every unit in the order it was added.
   * @returns the units, oldest first
   */
  list(): ProductionUnit[] { return this.db.prepare('SELECT id, name FROM production_unit ORDER BY id').all() as ProductionUnit[]; }

  /**
   * Finds one unit by id.
   * @param id the unit's id
   * @returns the unit, or null when there is none
   */
  get(id: number): ProductionUnit | null { return (this.db.prepare('SELECT id, name FROM production_unit WHERE id = ?').get(id) as ProductionUnit | undefined) ?? null; }

  /**
   * Finds one unit by name, ignoring capital letters.
   * @param name the name to look for
   * @returns the unit with the list's own spelling, or null when there is none
   */
  findByName(name: string): ProductionUnit | null { return (this.db.prepare('SELECT id, name FROM production_unit WHERE name = ?').get(name) as ProductionUnit | undefined) ?? null; }

  /**
   * Adds a unit to the list.
   * @param name the new, already-checked name
   * @returns the saved unit
   */
  add(name: string): ProductionUnit {
    const info = this.db.prepare('INSERT INTO production_unit (name) VALUES (?)').run(name);
    return this.get(Number(info.lastInsertRowid))!;
  }

  /**
   * Changes the name of a unit in the list only; the caller moves the products and drafts that use it.
   * @param id the unit's id
   * @param name the new, already-checked name
   */
  setName(id: number, name: string): void { this.db.prepare('UPDATE production_unit SET name = ? WHERE id = ?').run(name, id); }

  /**
   * Removes a unit from the list.
   * @param id the unit's id
   */
  remove(id: number): void { this.db.prepare('DELETE FROM production_unit WHERE id = ?').run(id); }

  /**
   * Counts what still uses a unit. Capitals and stray spaces are ignored, the same way the list itself ignores them (ticket #207).
   * @param name the unit's name
   * @returns how many products and draft quotes use it
   */
  usage(name: string): UnitUse {
    const products = (this.db.prepare('SELECT COUNT(*) AS n FROM product WHERE TRIM(defaultProductionUnit) = ? COLLATE NOCASE').get(name) as { n: number }).n;
    const draftQuotes = (this.db.prepare("SELECT COUNT(*) AS n FROM quote WHERE status = 'DRAFT' AND TRIM(productionUnit) = ? COLLATE NOCASE").get(name) as { n: number }).n;
    return { products, draftQuotes };
  }

  /**
   * Moves every product and draft quote from one name to another (capitals and stray spaces in the old value are ignored, ticket #207). Issued and later quotes are left exactly as they were issued.
   * @param from the old name
   * @param to the new name
   */
  moveUsers(from: string, to: string): void {
    this.db.prepare('UPDATE product SET defaultProductionUnit = ? WHERE TRIM(defaultProductionUnit) = ? COLLATE NOCASE').run(to, from);
    this.db.prepare("UPDATE quote SET productionUnit = ? WHERE status = 'DRAFT' AND TRIM(productionUnit) = ? COLLATE NOCASE").run(to, from);
  }
}
