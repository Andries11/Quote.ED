import { MasterDataView, Column } from './MasterDataView.js';
import { FieldDef } from '../core/FormBuilder.js';
import { money } from '../core/dom.js';
import type { Material } from '../types.js';

export class MaterialsView extends MasterDataView<Material> {
  readonly title = 'Materials';
  protected readonly noun = 'material';
  protected readonly lockKind = 'material';
  /** The material units from the Settings list; the form's drop-down reads this array each time it opens. */
  private readonly unitChoices: string[] = [];
  protected readonly fields: FieldDef[] = [
    { key: 'name', label: 'Name', required: true }, { key: 'unitOfMeasure', label: 'Unit of measure', type: 'select', options: this.unitChoices, placeholder: 'Choose a unit…' },
    { key: 'currentUnitCost', label: 'Current unit cost', type: 'number', step: '0.01' }, { key: 'description', label: 'Description', type: 'textarea', wide: true },
  ];
  protected readonly columns: Column<Material>[] = [
    { header: 'Name', cell: m => m.name }, { header: 'Unit', cell: m => m.unitOfMeasure }, { header: 'Unit cost (internal)', cell: m => money(m.currentUnitCost), align: 'right' },
  ];
  protected override blank() { return { unitOfMeasure: 'each', currentUnitCost: '0.00' }; }
  /**
   * Loads the materials and, at the same time, refreshes the unit drop-down from the Settings list.
   * @param q the search text
   * @param all true to include deactivated materials
   * @returns the matching materials
   */
  protected async load(q: string, all: boolean) {
    const units = await this.s.materialUnits.list();
    this.unitChoices.splice(0, this.unitChoices.length, ...units.map(u => u.name));
    return this.s.materials.search(q, all);
  }
  protected create(v: Record<string, unknown>) { return this.s.materials.create(v); }
  protected update(id: number, v: Record<string, unknown>) { return this.s.materials.update(id, v); }
  protected setActive(id: number, a: boolean) { return this.s.materials.setActive(id, a); }
}
