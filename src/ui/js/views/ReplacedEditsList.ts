import { h } from '../core/dom.js';
import { UiError } from '../core/UiError.js';
import type { AppContext } from '../core/View.js';
import type { ReplacedEdit, ReplacedEditList } from '../types.js';

/**
 * The "Replaced edits" list on the Sync screen (#547): when two PCs changed the same record, sync keeps the newest edit and this PC keeps the
 * version it replaced, so nothing typed is lost. The owner reads what was replaced next to what replaced it, and types the change in again by
 * hand (no automatic re-apply). Local to this PC; it is not synced.
 */
export class ReplacedEditsList {
  private readonly root = h('section', { class: 'replaced-edits', id: 'replaced-edits', hidden: true });
  private shown = '';

  /** @param ctx the app's services and notices */
  constructor(private readonly ctx: AppContext) {}

  /**
   * @returns the section; it stays hidden while there is nothing to show
   */
  render(): HTMLElement { void this.refresh(); return this.root; }

  /**
   * Reads the list and redraws when it changed. Never fails the Settings screen.
   * @returns when done
   */
  async refresh(): Promise<void> {
    try { this.show(await this.ctx.services.sync.replacedEdits()); } catch { /* Settings must never fail because of sync */ }
  }

  /**
   * Draws the list.
   * @param l the entries and the number of dropped ones
   */
  private show(l: ReplacedEditList): void {
    const key = JSON.stringify(l);
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = l.entries.length === 0 && l.dropped === 0;
    this.root.replaceChildren(
      h('h3', {}, 'Replaced edits'),
      h('p', { class: 'muted' }, 'When two PCs changed the same customer, product, material, quote or invoice, sync keeps the newest change. The version it replaced is kept here, so you can type the lost change in again by hand. This list stays on this PC.'),
      ...(l.dropped > 0 ? [h('p', { id: 'replaced-dropped', role: 'status' }, `${l.dropped} older replaced edit${l.dropped === 1 ? ' was' : 's were'} removed to keep this list small (it keeps the newest 100, for up to 90 days). `,
        h('button', { class: 'btn btn-small', type: 'button', id: 'replaced-dropped-ok', onclick: () => void this.run(() => this.ctx.services.sync.clearReplacedNote()) }, 'OK'))] : []),
      h('ul', { id: 'replaced-list' }, ...l.entries.map(e => this.entry(e))),
    );
  }

  /**
   * @param e one replaced edit
   * @returns its line: what was replaced, by which PC and when, what was lost side by side, and the "dealt with" button
   */
  private entry(e: ReplacedEdit): HTMLElement {
    const when = new Date(e.replacedAt).toLocaleString();
    const body = e.note ? h('p', { class: 'muted' }, e.note)
      : h('table', { class: 'replaced-values' }, h('thead', {}, h('tr', {}, h('th', {}, 'Field'), h('th', {}, 'Replaced (lost)'), h('th', {}, 'Kept'))),
        h('tbody', {}, ...e.fields.map(f => h('tr', {}, h('td', {}, f.name), h('td', { class: 'replaced-lost' }, f.lost || '(empty)'), h('td', {}, f.kept || '(empty)')))));
    return h('li', { class: e.dealtWith ? 'replaced-done' : '' },
      h('details', {}, h('summary', {}, `${e.label}: replaced by ${e.byPc} on ${when}${e.dealtWith ? ' (dealt with)' : ''}`), body),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.run(() => this.ctx.services.sync.markReplacedEdit(e.id, !e.dealtWith)) }, e.dealtWith ? 'Not dealt with' : 'Mark as dealt with'));
  }

  /**
   * Runs one change and redraws.
   * @param fn the change
   * @returns when done
   */
  private async run(fn: () => Promise<unknown>): Promise<void> {
    try { await fn(); } catch (e) { this.ctx.notify.error(e instanceof UiError ? e.message : 'Could not change the list.'); }
    this.shown = '';
    await this.refresh();
  }
}
