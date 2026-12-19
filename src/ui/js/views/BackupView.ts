import { View } from '../core/View.js';
import { h } from '../core/dom.js';
import { Modal } from '../core/Modal.js';

/**
 * The Backup & restore screen. Both buttons ask a question INSIDE the app first (ticket #161); the Windows file dialog, and for a restore the Windows
 * "Replace all current data?" box, stay as the second safeguard. Cancel (the default button) or Esc at any step changes nothing.
 */
export class BackupView extends View {
  readonly title = 'Backup & restore';

  /**
   * Asks, in the app's own window, before a backup is made.
   * @returns true when the user chose to go on to the Windows save dialog
   */
  private confirmBackup(): Promise<boolean> {
    return Modal.confirm('Create a backup?', 'This saves all your customers, products, quotes and invoices into ONE file. Next you choose where to keep it: a USB drive or a cloud folder is safest. Your data on this computer does not change.', 'Choose where to save');
  }

  /**
   * Asks, in the app's own window, before a restore: says plainly what will be lost and that a safety copy is kept.
   * @returns true when the user chose to go on to the Windows file dialog
   */
  private confirmRestore(): Promise<boolean> {
    return Modal.confirm('Replace ALL your current data?', 'Restoring replaces ALL your current customers, products, quotes and invoices with what is in the backup. A safety copy of your current data is kept next to the database file, and the backup is checked first. If this PC syncs with other PCs, sync is switched off here. Next you choose the backup file, and Windows asks once more before anything is replaced.', 'Yes, replace my data');
  }

  render(root: HTMLElement): void {
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Backup & restore')),
      h('section', { class: 'panel' }, h('h2', {}, 'Back up your data'),
        h('p', {}, 'Saves all customers, products, quotes and invoices into one file. Keep copies on a USB drive or cloud folder. Exported PDFs are separate files and are not included.'),
        h('button', { class: 'btn btn-primary', onclick: async () => {
          if (!(await this.confirmBackup())) return;
          const path = await this.attempt(() => this.s.api.createBackup());
          if (path) this.ctx.notify.success(`Backup saved to ${path}`);
        } }, 'Create backup…')),
      h('section', { class: 'panel' }, h('h2', {}, 'Restore from a backup'),
        h('p', {}, 'Replaces ALL current data with the backup. The file is checked first, and a safety copy of your current data is kept.'),
        h('button', { class: 'btn', onclick: async () => {
          if (!(await this.confirmRestore())) return;
          const restored = await this.attempt(() => this.s.api.restoreBackup());
          if (restored) { this.ctx.notify.success('Backup restored.'); this.ctx.router.go('/dashboard'); } // screens always load fresh data
        } }, 'Restore backup…')),
      h('section', { class: 'panel' }, h('h2', {}, 'Where is my data?'),
        h('p', {}, 'Everything is stored on this computer. No account or internet connection is needed.'),
        h('button', { class: 'btn', onclick: () => void this.attempt(() => this.s.api.openDataFolder()) }, 'Open data folder')),
    );
  }
}
