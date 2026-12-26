import { View } from '../core/View.js';
import { h, clear, debounce } from '../core/dom.js';
import { FieldDef, FormBuilder } from '../core/FormBuilder.js';
import { Modal } from '../core/Modal.js';
import { AutoSave } from './quote-builder/AutoSave.js';
import { lockForEdit, makeReadOnly, type EditHold } from '../core/EditLock.js';

export interface Column<T> { header: string; cell: (item: T) => string | Node; align?: 'right' }
interface Entity { id: number; active: boolean }

/**
 * Template for the list + search + create/edit/deactivate screens (customers, products, materials).
 * Subclasses supply fields, columns and the service calls; behaviour is written once here.
 */
export abstract class MasterDataView<T extends Entity> extends View {
  protected abstract readonly noun: string;
  protected abstract readonly fields: FieldDef[];
  protected abstract readonly columns: Column<T>[];
  protected abstract load(query: string, includeInactive: boolean): Promise<T[]>;
  protected abstract create(values: Record<string, unknown>): Promise<unknown>;
  protected abstract update(id: number, values: Record<string, unknown>): Promise<unknown>;
  protected abstract setActive(id: number, active: boolean): Promise<void>;
  /** The kind of record this screen edits, for the record edit lock between PCs (#546): customer, product or material. */
  protected abstract readonly lockKind: string;
  protected blank(): Record<string, unknown> { return {}; }
  /** Optional extra content under the form when editing (e.g. customer history). */
  protected async extras(_item: T): Promise<HTMLElement | null> { return null; }
  /** Optional extra row buttons. */
  protected rowActions(_item: T, _reload: () => Promise<void>): Node[] { return []; }

  /**
   * Optional extra buttons next to "New" in the page header (customers add "Find duplicates", #483).
   * @returns the buttons
   */
  protected headerActions(): Node[] { return []; }

  private tbody!: HTMLElement;
  private query = '';
  private showInactive = false;
  /**
   * Optional: what happens when the user clicks a row's name or the row itself (#400, customers open their history).
   * The Edit and Deactivate buttons stay either way.
   * @param _item the clicked record
   * @returns nothing
   */
  protected openName?(_item: T): void | Promise<void>;

  async render(root: HTMLElement): Promise<void> {
    const search = h('input', { type: 'search', placeholder: `Search ${this.noun}s…`, 'aria-label': `Search ${this.noun}s`, oninput: debounce(() => { this.query = (search as HTMLInputElement).value; void this.reload(); }, 200) });
    const inactive = h('input', { type: 'checkbox', onchange: () => { this.showInactive = (inactive as HTMLInputElement).checked; void this.reload(); } });
    this.tbody = h('tbody');
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, this.title), h('span', { class: 'row-actions' }, ...this.headerActions(), h('button', { class: 'btn btn-primary', onclick: () => this.openForm(null) }, `New ${this.noun}`))),
      h('div', { class: 'toolbar' }, search, h('label', { class: 'check' }, inactive, ' Show inactive')),
      h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ...this.columns.map(c => h('th', { class: c.align === 'right' ? 'num' : '' }, c.header)), h('th', {}, ''))), this.tbody),
    );
    await this.reload();
  }

  protected async reload(): Promise<void> {
    const items = await this.attempt(() => this.load(this.query, this.showInactive));
    if (!items) return;
    clear(this.tbody);
    if (items.length === 0) this.tbody.append(h('tr', {}, h('td', { colspan: this.columns.length + 1, class: 'empty' }, `No ${this.noun}s yet. Click “New ${this.noun}” to add one.`)));
    for (const item of items) {
      this.tbody.append(h('tr', { class: item.active ? '' : 'inactive', ...(this.openName ? { onclick: (e: Event) => this.rowClicked(e, item) } : {}) },
        ...this.columns.map((c, i) => h('td', { class: c.align === 'right' ? 'num' : '' }, this.openName && i === 0 ? this.nameLink(c.cell(item), item) : c.cell(item))),
        h('td', { class: 'row-actions' },
          ...this.rowActions(item, () => this.reload()),
          h('button', { class: 'btn btn-small', onclick: () => this.openForm(item) }, 'Edit'),
          h('button', { class: 'btn btn-small', onclick: async () => { await this.attempt(() => this.setActive(item.id, !item.active)); await this.reload(); } }, item.active ? 'Deactivate' : 'Reactivate'),
        )));
    }
  }

  /**
   * Makes a row's name clickable so it runs the openName hook (#400).
   * @param text the name shown in the first column
   * @param item the record it belongs to
   * @returns an anchor holding the name
   */
  private nameLink(text: string | Node, item: T): HTMLElement {
    return h('a', { href: '#', class: 'name-link', onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); void this.openName?.(item); } }, text);
  }

  /**
   * A click anywhere on the row (but not on a button or link) runs the openName hook.
   * @param e the click
   * @param item the row's record
   * @returns nothing
   */
  private rowClicked(e: Event, item: T): void {
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    void this.openName?.(item);
  }

  /**
   * Asked just before an EXISTING record is saved with the Save button (#177). Return false to keep the form open and save nothing.
   * @param _item the record being edited
   * @returns true to go ahead (the default)
   */
  protected async confirmEdit(_item: T): Promise<boolean> { return true; }

  /**
   * Whether edits to this existing record are saved by themselves a moment after typing (#395). A view that must ask first (#177) says no.
   * @param _item the record being edited
   * @returns true to autosave (the default)
   */
  protected async autoSaves(_item: T): Promise<boolean> { return true; }

  /**
   * Opens the form to create a record, or to edit one. Editing first claims the record so no other PC edits it at the same time (#546): if another
   * PC has it the user is asked Try again or View only; View only shows the form with every field read-only and no Save.
   * @param item the record to edit, or null to create one
   */
  protected async openForm(item: T | null): Promise<void> {
    let hold: EditHold | null = null, modal: Modal | null = null;
    if (item) {
      hold = await lockForEdit(this.ctx, this.lockKind, item.id, String((item as unknown as { name?: string }).name ?? this.noun), () => { if (modal) makeReadOnly(modal.element); });
      if (!hold.viewOnly) item = (await this.attempt(() => this.load(this.query, this.showInactive)))?.find(i => i.id === item!.id) ?? item;   // start from what the other PCs saved
    }
    const viewOnly = hold?.viewOnly === true;
    const form = new FormBuilder(this.fields, (item as unknown as Record<string, unknown>) ?? this.blank());
    const body = h('div', {}, form.element);
    if (item) { const extra = await this.extras(item); if (extra) body.append(extra); }
    const auto = item && !viewOnly && await this.autoSaves(item) ? this.autoSaveEdits(form, item.id) : null;
    const save = { label: 'Save', primary: true, onClick: async () => {
      const values = form.read();
      if (item && !await this.confirmEdit(item)) return false;
      const ok = await this.attempt(async () => { await (item ? this.update(item.id, values) : this.create(values)); return true; });
      if (!ok) return false;
      this.ctx.notify.success(`${this.noun[0].toUpperCase()}${this.noun.slice(1)} saved.`);
      await this.reload();
    } };
    const dialog = Modal.open(item ? `${viewOnly ? 'View' : 'Edit'} ${this.noun}` : `New ${this.noun}`, body, viewOnly ? [{ label: 'Close', onClick: () => undefined }] : [{ label: 'Cancel', onClick: () => undefined }, save], true);
    modal = dialog;
    if (viewOnly) makeReadOnly(dialog.element);
    dialog.onClose = () => { auto?.stop(); hold?.release(); };
  }

  /**
   * Quietly saves edits to an EXISTING record a moment after the user stops typing (#395). New records are never auto-saved,
   * because a half-typed one would create a junk record. A form that is not valid yet (a required box emptied) is simply not saved.
   * @param form the open edit form
   * @param id the record being edited
   * @returns the autosaver; call stop() when the dialog closes
   */
  private autoSaveEdits(form: FormBuilder, id: number): AutoSave {
    const auto = new AutoSave(() => true, async () => {
      try { await this.update(id, form.read()); await this.reload(); } catch { /* not valid yet: the Save button still tells the user why */ }
    });
    form.element.addEventListener('input', auto.touch);
    form.element.addEventListener('change', auto.touch);
    return auto;
  }
}
