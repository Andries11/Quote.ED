import { h, money, trashIcon } from '../../core/dom.js';
import type { QuoteInputDto } from '../../core/Services.js';
import type { Product } from '../../types.js';
import type { UnitDropdowns } from './UnitDropdowns.js';

/** The values of one quote line as they are shown in its boxes. A stored quote item has all of these. */
export interface LineValues { productNameSnapshot: string; descriptionSnapshot: string; unitLabelSnapshot: string; quantity: string; unitPrice: string; productionValue?: string; productionUnit?: string }

/** What the item lines tell the rest of the quote form. */
export interface ItemRowHooks {
  /** The user typed in a line: totals should be recalculated soon (after a short pause). */
  typed: () => void;
  /** The set of lines changed (a line was removed): remember the quote and recalculate the totals now. */
  changed: () => void;
}

/** One line of the quote: its row element and the boxes in it. */
interface Row { el: HTMLElement; name: HTMLInputElement; desc: HTMLInputElement; qty: HTMLInputElement; unit: HTMLSelectElement; price: HTMLInputElement; total: HTMLElement; pval: HTMLInputElement; punit: HTMLSelectElement }

/** The "Items" list of a quote: adding and removing lines, filling a line from a saved product, and collecting the lines for saving. */
export class ItemRows {
  /** The element to place in the page; the lines are put inside it. */
  readonly host: HTMLElement = h('div', { class: 'items' });
  private rows: Row[] = [];

  /**
   * @param products returns the saved products to search; read every time, so it is always current
   * @param units the unit dropdowns, used to create a unit box for each line
   * @param timeUnits returns the production units (days, weeks...) for the private time of a line
   * @param hooks how the lines tell the rest of the form that something happened
   */
  constructor(private readonly products: () => Product[], private readonly units: UnitDropdowns, private readonly timeUnits: () => string[], private readonly hooks: ItemRowHooks) {}

  /**
   * Adds one line at the end.
   * @param item the values to show in the line; leave out for a blank line (quantity 1, unit "each")
   */
  add(item?: LineValues): void {
    const typed = () => this.hooks.typed();
    const name = h('input', { type: 'text', list: 'product-list', placeholder: 'Type to search products…', 'aria-label': 'Item', value: item?.productNameSnapshot ?? '', oninput: () => this.nameChanged(row) });
    const desc = h('input', { type: 'text', 'aria-label': 'Description', value: item?.descriptionSnapshot ?? '', oninput: typed });
    const qty = h('input', { type: 'number', step: 'any', min: '0', 'aria-label': 'Quantity', value: item?.quantity ?? '1', oninput: typed });
    const unit = this.units.create(item?.unitLabelSnapshot ?? 'each');
    const price = h('input', { type: 'number', step: '0.01', min: '0', 'aria-label': 'Unit price', value: item?.unitPrice ?? '', oninput: typed });
    const total = h('span', { class: 'num line-total' }, '');
    // The merchant's own production time for this line. It is never printed on any document (ticket #241).
    const pval = h('input', { type: 'number', min: '1', step: '1', 'aria-label': 'Our production time', placeholder: 'e.g. 4', value: item?.productionValue ?? '' });
    const punit = h('select', { 'aria-label': 'Our production unit' }, h('option', { value: '' }, 'unit'), ...[...new Set([...this.timeUnits(), ...(item?.productionUnit ? [item.productionUnit] : [])])].map(u => h('option', { value: u, selected: u === item?.productionUnit }, u)));
    // A white button with a red dustbin. It is hidden (see syncRemoveButtons) while there is only one line, because the last line cannot be removed.
    const remove = h('button', { class: 'btn btn-small btn-remove', type: 'button', 'aria-label': 'Remove item', title: 'Remove this item', onclick: () => this.remove(row) }, trashIcon());
    const row: Row = { el: h('div', { class: 'item-row' }, name, desc, qty, unit, price, total, remove, h('div', { class: 'item-private' }, h('span', { class: 'muted' }, 'Our production time (private, never on the quote):'), pval, punit)), name, desc, qty, unit, price, total, pval, punit };
    this.rows.push(row);
    this.host.append(row.el);
    this.syncRemoveButtons();
  }

  /**
   * Throws away all lines and shows these instead (used when an unsaved quote is restored).
   * @param items the lines to show; an empty list gives one blank line
   */
  replaceAll(items: LineValues[]): void {
    this.host.replaceChildren();
    this.rows = [];
    for (const it of items.length ? items : [undefined]) this.add(it);
  }

  /**
   * Collects the lines in the form the service expects when a quote is saved or its totals are worked out.
   * @returns one entry per line, with the saved product it matches by name (or null) and the texts in its boxes
   */
  toInput(): QuoteInputDto['items'] {
    return this.rows.map(r => ({
      productId: this.products().find(p => p.name.toLowerCase() === r.name.value.trim().toLowerCase())?.id ?? null,
      name: r.name.value, description: r.desc.value, unitLabel: r.unit.value, quantity: r.qty.value, unitPrice: r.price.value, productionValue: r.pval.value, productionUnit: r.punit.value,
    }));
  }

  /**
   * Shows the amount of each line. A line without a name or a price shows nothing.
   * @param lineTotals the amounts the service worked out, one per COMPLETE line, in order
   * @param currency the currency code used to format the amounts, for example "ZAR"
   */
  showLineTotals(lineTotals: string[], currency: string): void {
    let n = 0;
    this.rows.forEach(r => { r.total.textContent = (r.name.value.trim() && r.price.value !== '') ? money(lineTotals[n++], currency) : ''; });
  }

  /**
   * Removes a line. The last remaining line is never removed.
   * @param row the line to remove
   */
  private remove(row: Row): void {
    if (this.rows.length <= 1) return;
    row.el.remove();
    this.rows = this.rows.filter(r => r !== row);
    this.syncRemoveButtons();
    this.hooks.changed();
  }

  /** With one line there is nothing to remove, so the dustbin is hidden (kept in the layout so the columns do not shift). */
  private syncRemoveButtons(): void { this.host.classList.toggle('single', this.rows.length <= 1); }

  /**
   * Reacts to the product name changing. If it matches a saved product, that product's CURRENT description, unit and price are filled in
   * (the user may then change any of them for this quote only).
   * @param row the line whose name changed
   */
  private nameChanged(row: Row): void {
    const p = this.products().find(x => x.name.toLowerCase() === row.name.value.trim().toLowerCase());
    if (p) {
      row.desc.value = p.description; this.units.set(row.unit, p.unitLabel); row.price.value = p.defaultUnitPrice;
      row.pval.value = p.defaultProductionValue; row.punit.value = p.defaultProductionUnit;
    }
    this.hooks.typed();
  }
}
