import { h } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import type { AppContext } from '../core/View.js';

/**
 * Shown on the first start after an update: "Updated to vX" with the list of changes since the version the user last saw.
 * Appears once; closing it in any way (button or Esc) records the version so it does not come back.
 */
export class WhatsNewPrompt {
  constructor(private readonly ctx: AppContext) {}

  /**
   * Shows the window when there is something new to tell.
   * @returns true when the window was shown (so nothing else should open a window at the same time), false otherwise
   */
  async show(): Promise<boolean> {
    let info;
    try { info = await this.ctx.services.whatsNew.pending(); } catch { return false; }   // never let this get in the way of using the app
    if (!info) return false;

    let acknowledged = false;
    const acknowledge = async () => { if (acknowledged) return; acknowledged = true; try { await this.ctx.services.whatsNew.acknowledge(); } catch { /* shown again next time */ } };

    const body = h('div', { class: 'whatsnew', tabindex: '0', role: 'region', 'aria-label': 'What changed in this update' },
      h('p', {}, info.fromVersion ? `The app was updated from version ${info.fromVersion}. Here is what changed:` : 'The app was updated. Here is what is new in this version:'),
      ...(info.entries.length === 0
        ? [h('p', { class: 'muted' }, 'No change notes were included with this update.')]
        : info.entries.flatMap(e => [h('h3', {}, `Version ${e.version} (${e.date})`), h('ul', {}, ...e.changes.map(c => h('li', {}, c)))])));
    const modal = Modal.open(`Updated to version ${info.toVersion}`, body, [{ label: 'Got it', primary: true, onClick: () => void acknowledge() }], true);
    modal.onClose = () => void acknowledge();
    return true;
  }
}
