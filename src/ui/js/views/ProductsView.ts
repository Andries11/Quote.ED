import { MasterDataView, Column } from './MasterDataView.js';
import { FieldDef } from '../core/FormBuilder.js';
import { h, money } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import type { Product } from '../types.js';

export class ProductsView extends MasterDataView<Product> {
  readonly title = 'Products';
  protected readonly noun = 'product';
  protected readonly lockKind = 'product';
  /** The names in the master list of units (Settings); refreshed every time the list is loaded, and read by the unit drop-down when a form opens. */
  private readonly unitNames: string[] = [];
  protected readonly fields: FieldDef[] = [
    { key: 'name', label: 'Name', required: true }, { key: 'unitLabel', label: 'Unit label', placeholder: 'each, pair, m…' },
    { key: 'defaultUnitCost', label: 'Cost (what it costs you)', type: 'number', step: '0.01', placeholder: 'e.g. 200' },
    { key: 'profit', label: 'Profit (amount you add)', type: 'number', step: '0.01', placeholder: 'e.g. 650' },
    { key: 'defaultUnitPrice', label: 'Selling price (= cost + profit)', type: 'number', step: '0.01' },
    { key: 'defaultProductionValue', label: 'Production time', type: 'number', step: '1', min: '1', placeholder: 'e.g. 14' },
    { key: 'defaultProductionUnit', label: 'Production unit', type: 'select', options: this.unitNames, placeholder: 'Choose unit…' },
    { key: 'description', label: 'Description', type: 'textarea', wide: true },
  ];
  protected readonly columns: Column<Product>[] = [
    { header: 'Name', cell: p => p.name }, { header: 'Unit', cell: p => p.unitLabel },
    { header: 'Cost', cell: p => (p.defaultUnitCost ? money(p.defaultUnitCost) : '—'), align: 'right' },
    { header: 'Profit', cell: p => (p.profit ? money(p.profit) : 'not set'), align: 'right' },
    { header: 'Price', cell: p => money(p.defaultUnitPrice), align: 'right' },
    { header: 'Production', cell: p => [p.defaultProductionValue, p.defaultProductionUnit].filter(Boolean).join(' ') },
  ];
  protected override blank() { return { unitLabel: 'each', defaultUnitPrice: '0.00' }; }
  /**
   * Loads the products for the list, with the production units the form offers and each product's profit per unit (price minus cost, when a cost is set).
   * @param q what was typed in the search box
   * @param all true to include deactivated products
   * @returns the products with their profit, at most 500
   */
  protected async load(q: string, all: boolean): Promise<Product[]> {
    const [items, units] = await Promise.all([this.s.products.search(q, all), this.s.productionUnits.list()]);
    this.unitNames.splice(0, this.unitNames.length, ...units.map(u => u.name));
    return items.map(p => ({ ...p, profit: p.defaultUnitCost ? ((Math.round(Number(p.defaultUnitPrice) * 100) - Math.round(Number(p.defaultUnitCost) * 100)) / 100).toFixed(2) : '' }));
  }
  protected create(v: Record<string, unknown>) { return this.s.products.create(v); }
  protected update(id: number, v: Record<string, unknown>) { return this.s.products.update(id, v); }
  protected setActive(id: number, a: boolean) { return this.s.products.setActive(id, a); }

  protected override rowActions(p: Product): Node[] {
    return [h('button', { class: 'btn btn-small', onclick: () => void this.editMaterials(p) }, 'Materials')];
  }

  /** Internal recipe editor. Materials and their costs never appear on customer PDFs. */
  private async editMaterials(p: Product): Promise<void> {
    const [all, current] = await Promise.all([this.attempt(() => this.s.materials.search('')), this.attempt(() => this.s.products.materials(p.id))]);
    if (!all || !current) return;
    const rows = h('div', { class: 'recipe' });
    const addRow = (materialId = 0, qty = '1') => {
      const sel = h('select', { 'aria-label': 'Material' }, h('option', { value: '' }, 'Choose material…'),
        ...all.map(m => h('option', { value: String(m.id), selected: m.id === materialId }, `${m.name} (${m.unitOfMeasure})`)));
      const q = h('input', { type: 'number', step: 'any', min: '0', value: qty, 'aria-label': 'Quantity required' });
      const row = h('div', { class: 'recipe-row' }, sel, q, h('button', { class: 'btn btn-small', type: 'button', onclick: () => row.remove() }, 'Remove'));
      rows.append(row);
    };
    current.forEach(c => addRow(c.materialId, c.quantityRequired));
    if (all.length === 0) rows.append(h('p', { class: 'muted' }, 'Add materials first on the Materials screen.'));
    Modal.open(`Materials for ${p.name}`, h('div', {}, h('p', { class: 'muted' }, 'Internal only. Never shown to customers.'), rows,
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => addRow() }, 'Add material')), [
      { label: 'Cancel', onClick: () => undefined },
      { label: 'Save', primary: true, onClick: async () => {
        const data = [...rows.querySelectorAll('.recipe-row')].map(r => ({ materialId: Number((r.querySelector('select') as HTMLSelectElement).value), quantityRequired: (r.querySelector('input') as HTMLInputElement).value }))
          .filter(r => r.materialId);
        const ok = await this.attempt(async () => { await this.s.products.setMaterials(p.id, data); return true; });
        if (!ok) return false;
        this.ctx.notify.success('Materials saved.');
      } },
    ], true);
  }
}
