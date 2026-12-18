import { h } from '../core/dom.js';
import type { AppContext } from '../core/View.js';
import { attempt } from '../core/attempt.js';
import type { LogRow } from '../types.js';

/**
 * The "Diagnostics" section of the Settings screen (ticket #97): shows how much activity is recorded, lets the user read the recent lines,
 * save one file to send to the developer, open the log folder, or clear the log. Nothing here is ever sent anywhere by the app.
 */
export class DiagnosticsPanel {
  private readonly info = h('p', { class: 'muted', id: 'diag-info' }, 'Loading…');
  private readonly storage = h('p', { class: 'muted', id: 'diag-storage' });
  private readonly warnings = h('div', { id: 'diag-warnings', role: 'status' });
  private readonly rows = h('tbody', { id: 'diag-rows' });
  private readonly level = h('select', { id: 'diag-level', onchange: () => void this.load() },
    h('option', { value: '' }, 'All'), h('option', { value: 'WARN' }, 'Warnings'), h('option', { value: 'ERROR' }, 'Errors')) as HTMLSelectElement;
  private readonly search = h('input', { type: 'search', id: 'diag-search', placeholder: 'Search…', oninput: () => void this.load() }) as HTMLInputElement;

  /** @param ctx the app context (services and toast messages) */
  constructor(private readonly ctx: AppContext) {}

  /** @returns the finished section, ready to add to the page */
  render(): HTMLElement {
    void this.refresh();
    return h('section', { class: 'panel diagnostics' },
      h('h2', {}, 'Diagnostics'),
      h('p', { class: 'muted' }, 'The app keeps a small activity and error log on this computer. If something goes wrong, save the file below and send it to your developer. Personal details are masked as far as possible; please glance through the file before you send it. The app never sends it anywhere.'),
      this.info, this.storage, this.warnings,
      h('div', { class: 'logo-row' },
        h('button', { class: 'btn btn-primary', type: 'button', id: 'diag-export', onclick: () => void this.run(async () => {
          const path = await this.ctx.services.api.exportDiagnostics();
          if (path) this.ctx.notify.success('Diagnostics file saved. You can send it to your developer.');
        }) }, 'Save diagnostics file…'),
        h('button', { class: 'btn', type: 'button', onclick: () => void this.run(() => this.ctx.services.api.openLogFolder()) }, 'Open log folder'),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => void this.clear() }, 'Clear log')),
      h('div', { class: 'logo-row' }, h('label', { for: 'diag-level' }, 'Show: '), this.level, this.search),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table', id: 'diag-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Time'), h('th', {}, 'Level'), h('th', {}, 'What happened'))), this.rows)));
  }

  /**
   * Runs a button's action and shows a failure as a notice (the shared helper in attempt.ts, #208).
   * @param action the action to run
   */
  private async run(action: () => Promise<unknown>): Promise<void> { await attempt(this.ctx.notify, action); }

  private async clear(): Promise<void> {
    if (!window.confirm('Delete the activity log on this computer? Your quotes and customers are not affected.')) return;
    await this.run(async () => { await this.ctx.services.diagnostics.clear(); this.ctx.notify.success('Log cleared.'); await this.refresh(); });
  }

  private async refresh(): Promise<void> {
    await this.run(async () => {
      const s = await this.ctx.services.diagnostics.summary();
      this.info.textContent = `${s.files} log file(s), ${(s.bytes / 1024).toFixed(0)} KB. ${s.errors} error(s)${s.lastErrorAt ? `, last at ${new Date(s.lastErrorAt).toLocaleString()}` : ''}.`;
      const st = await this.ctx.services.diagnostics.storage();
      const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
      this.storage.textContent = `Disk use: database ${size(st.databaseBytes)}, log files ${size(st.logsBytes)}${st.backupsBytes === null ? '' : `, Backups folder ${size(st.backupsBytes)}`}.`;
      this.warnings.replaceChildren(...st.warnings.map(w => h('p', { class: 'warn' }, w)));
      await this.load();
    });
  }

  private async load(): Promise<void> {
    await this.run(async () => {
      const list: LogRow[] = await this.ctx.services.diagnostics.recent({ level: this.level.value, search: this.search.value, limit: 200 });
      this.rows.replaceChildren(...list.slice().reverse().map(r => h('tr', { class: r.level === 'ERROR' ? 'log-error' : '' },
        h('td', {}, new Date(r.t).toLocaleString()), h('td', {}, r.level), h('td', {}, r.detail ? `${r.message}: ${r.detail}` : r.message))));
    });
  }
}
