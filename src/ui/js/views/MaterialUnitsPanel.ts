import { h, clear } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import type { AppContext } from '../core/View.js';
import { attempt } from '../core/attempt.js';
import { lockForEdit, makeReadOnly } from '../core/EditLock.js';
import type { MaterialUnit } from '../types.js';

/**
 * The "Material units" section of the Settings screen: the one master list of units (each, meter, pair, ...) that materials pick from (ticket #387).
 * Separate from the production units panel. Units can be added, renamed and removed here.
 */
export class MaterialUnitsPanel {
  private readonly list = h('ul', { class: 'unit-list', id: 'material-unit-list' });
  private readonly root: HTMLElement;

  /**
   * @param ctx the application services and notifier
   */
  constructor(private readonly ctx: AppContext) {
    const name = h('input', { type: 'text', id: 'material-unit-new', maxlength: '30', 'aria-label': 'New material unit', placeholder: 'e.g. roll' }) as HTMLInputElement;
    this.root = h('section', { class: 'panel units' },
      h('h2', {}, 'Material units'),
      h('p', { class: 'muted' }, 'The units offered for "Unit of measure" on a material (each, meter, pair...). Renaming a unit updates every material that uses it. A unit that a material still uses cannot be removed.'),
      this.list,
      h('div', { class: 'logo-row' }, name,
        h('button', { class: 'btn', type: 'button', id: 'material-unit-add', onclick: () => void this.add(name) }, 'Add unit')));
  }

  /**
   * Shows the panel and loads the list.
   * @returns the panel's element
   */
  render(): HTMLElement { void this.refresh(); return this.root; }

  /** Reloads the list from the database and redraws it. */
  private async refresh(): Promise<void> {
    const units = await this.attempt(() => this.ctx.services.materialUnits.list());
    if (!units) return;
    clear(this.list);
    for (const u of units) this.list.append(this.row(u));
  }

  /**
   * Builds one line of the list.
   * @param u the unit
   * @returns the list item with its Rename and Remove buttons
   */
  private row(u: MaterialUnit): HTMLElement {
    return h('li', { class: 'unit-row', 'data-material-unit': u.name }, h('span', { class: 'unit-name' }, u.name),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.renameDialog(u) }, 'Rename'),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.remove(u) }, 'Remove'));
  }

  /**
   * Adds the typed unit.
   * @param input the text box holding the new name
   */
  private async add(input: HTMLInputElement): Promise<void> {
    const done = await this.attempt(async () => { await this.ctx.services.materialUnits.add(input.value); return true; });
    if (!done) return;
    input.value = '';
    this.ctx.notify.success('Unit added.');
    await this.refresh();
  }

  /**
   * Opens the dialog that renames a unit. The unit is claimed first so no other PC renames it at the same time (#546): if another PC has it the user
   * chooses Try again or View only, and View only shows the name read-only with no Rename button. The name is read again after the claim.
   * @param u the unit to rename
   */
  private async renameDialog(u: MaterialUnit): Promise<void> {
    const hold = await lockForEdit(this.ctx, 'material_unit', u.id, `"${u.name}"`);
    const fresh = hold.viewOnly ? undefined : (await this.attempt(() => this.ctx.services.materialUnits.list()))?.find(x => x.id === u.id);   // what the other PCs saved
    const name = h('input', { type: 'text', name: 'unit', maxlength: '30', value: fresh?.name ?? u.name, 'aria-label': 'Unit name' }) as HTMLInputElement;
    const modal = Modal.open(hold.viewOnly ? 'View unit' : 'Rename unit', h('div', { class: 'field' }, h('label', {}, 'Unit name'), name), hold.viewOnly ? [{ label: 'Close', onClick: () => undefined }] : [
      { label: 'Cancel', onClick: () => undefined },
      { label: 'Rename', primary: true, onClick: async () => {
        const ok = await this.attempt(async () => { await this.ctx.services.materialUnits.rename(u.id, name.value); return true; });
        if (!ok) return false;
        this.ctx.notify.success('Unit renamed.');
        await this.refresh();
      } },
    ]);
    if (hold.viewOnly) makeReadOnly(modal.element);
    modal.onClose = () => hold.release();
  }

  /**
   * Asks, then removes a unit. The service refuses while a material still uses it, and that message is shown.
   * @param u the unit to remove
   */
  private async remove(u: MaterialUnit): Promise<void> {
    if (!await Modal.confirm('Remove unit?', `Remove "${u.name}" from the list?`, 'Remove')) return;
    const ok = await this.attempt(async () => { await this.ctx.services.materialUnits.remove(u.id); return true; });
    if (ok) { this.ctx.notify.success('Unit removed.'); await this.refresh(); }
  }

  /**
   * Runs a call and shows its error message instead of throwing (the shared helper in attempt.ts, #208).
   * @param fn the call to make
   * @returns what the call returned, or undefined after showing the error
   */
  private attempt<T>(fn: () => Promise<T>): Promise<T | undefined> { return attempt(this.ctx.notify, fn); }
}
