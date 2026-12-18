import { BaseRepository } from './BaseRepository';

/** One entry of the master list of material units (each, meter, pair, ...). */
export interface MaterialUnit { id: number; name: string }

/** Reads and writes the master list of material units (ticket #387). Separate from the production units (days, weeks, ...). */
export class MaterialUnitRepository extends BaseRepository {
  /**
   * Lists every unit in the order it was added.
   * @returns the units, oldest first
   */
  list(): MaterialUnit[] { return this.db.prepare('SELECT id, name FROM material_unit ORDER BY id').all() as MaterialUnit[]; }

  /**
   * Finds one unit by id.
   * @param id the unit's id
   * @returns the unit, or null when there is none
   */
  get(id: number): MaterialUnit | null { return (this.db.prepare('SELECT id, name FROM material_unit WHERE id = ?').get(id) as MaterialUnit | undefined) ?? null; }

  /**
   * Finds one unit by name, ignoring capital letters (the column is NOCASE).
   * @param name the name to look for
   * @returns the unit with the list's own spelling, or null when there is none
   */
  findByName(name: string): MaterialUnit | null { return (this.db.prepare('SELECT id, name FROM material_unit WHERE name = ?').get(name) as MaterialUnit | undefined) ?? null; }

  /**
   * Adds a unit to the list.
   * @param name the new, already-checked name
   * @returns the saved unit
   */
  add(name: string): MaterialUnit {
    const info = this.db.prepare('INSERT INTO material_unit (name) VALUES (?)').run(name);
    return this.get(Number(info.lastInsertRowid))!;
  }

  /**
   * Changes the name of a unit in the list only; the caller moves the materials that use it.
   * @param id the unit's id
   * @param name the new, already-checked name
   */
  setName(id: number, name: string): void { this.db.prepare('UPDATE material_unit SET name = ? WHERE id = ?').run(name, id); }

  /**
   * Removes a unit from the list.
   * @param id the unit's id
   */
  remove(id: number): void { this.db.prepare('DELETE FROM material_unit WHERE id = ?').run(id); }

  /**
   * Counts the materials (active or not) that use a unit. Capitals and stray spaces are ignored, as the list itself ignores them.
   * @param name the unit's name
   * @returns how many materials use it
   */
  usage(name: string): number { return (this.db.prepare('SELECT COUNT(*) AS n FROM material WHERE TRIM(unitOfMeasure) = ? COLLATE NOCASE').get(name) as { n: number }).n; }

  /**
   * Moves every material from one unit name to another (capitals and stray spaces in the old value are ignored).
   * @param from the old name
   * @param to the new name
   */
  moveUsers(from: string, to: string): void { this.db.prepare('UPDATE material SET unitOfMeasure = ? WHERE TRIM(unitOfMeasure) = ? COLLATE NOCASE').run(to, from); }
}
