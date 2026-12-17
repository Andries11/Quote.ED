import { MaterialRepository } from '../repositories/MaterialRepository';
import { NotFoundError } from '../domain/errors';
import { Validators } from './Validators';
import type { Material, MaterialInput } from '../domain/types';

/** Materials and their unit cost (internal only, never printed): add, change, look up and deactivate. */
export class MaterialService {
  /** @param repo where materials are stored */
  constructor(private readonly repo: MaterialRepository) {}

  /**
   * Adds a material after cleaning and checking the input.
   * @param input the material as the screen sent it
   * @returns the new material
   */
  create(input: MaterialInput): Material { return this.repo.create(this.clean(input)); }
  /**
   * Changes a material after cleaning and checking the input.
   * @param id the material
   * @param input the material as the screen sent it
   * @returns the material after the change
   */
  update(id: number, input: MaterialInput): Material { this.get(id); this.repo.update(id, this.clean(input)); return this.get(id); }
  /**
   * @param id the material
   * @returns that material
   * @throws NotFoundError when there is no such material
   */
  get(id: number): Material { const m = this.repo.get(id); if (!m) throw new NotFoundError('Material', id); return m; }
  /**
   * Finds materials by what was typed in the search box.
   * @param text what to look for ('' matches every material)
   * @param includeInactive true to include deactivated materials
   * @returns the matching materials, alphabetical, at most 500
   */
  search(text = '', includeInactive = false): Material[] { return this.repo.search(text, includeInactive); }
  /**
   * Deactivates a material; it is never deleted, so products that use it keep their link.
   * @param id the material
   */
  deactivate(id: number): void { this.get(id); this.repo.setActive(id, false); }
  /**
   * Makes a deactivated material active again.
   * @param id the material
   */
  reactivate(id: number): void { this.get(id); this.repo.setActive(id, true); }

  /**
   * Trims and checks what the screen sent: the name is required, the unit defaults to "unit" and the cost must be a valid amount.
   * @param i the material as the screen sent it
   * @returns the values to store
   */
  private clean(i: MaterialInput): MaterialInput {
    return {
      name: Validators.required(i.name, 'Material name'), description: (i.description ?? '').trim(),
      unitOfMeasure: (i.unitOfMeasure ?? '').trim() || 'unit', currentUnitCost: Validators.amount(i.currentUnitCost, 'Unit cost'),
    };
  }
}
