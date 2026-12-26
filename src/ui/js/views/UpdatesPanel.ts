import { h } from '../core/dom.js';
import type { AppContext } from '../core/View.js';
import { UiError } from '../core/UiError.js';
import type { UpdateStatus } from '../types.js';

/**
 * The "Updates" section of the Settings screen: the automatic-update switch, a Check now button, and the current status.
 * New versions download quietly and install when the app is next closed. Once one is downloaded, an Install button (#495) restarts the app into it now, with a progress bar.
 */
export class UpdatesPanel {
  private readonly message = h('p', { class: 'muted', id: 'update-message', role: 'status' }, 'Loading…');
  private readonly version = h('p', { class: 'muted', id: 'update-version' });
  private readonly toggle = h('input', { type: 'checkbox', id: 'update-toggle', onchange: () => void this.setEnabled() }) as HTMLInputElement;
  private readonly checkButton = h('button', { class: 'btn', type: 'button', id: 'update-check', onclick: () => void this.checkNow() }, 'Check now') as HTMLButtonElement;
  private readonly installButton = h('button', { class: 'btn btn-primary', type: 'button', id: 'update-install', hidden: true, onclick: () => void this.install() }, 'Install now and restart') as HTMLButtonElement;
  private readonly barFill = h('span', {}) as HTMLElement;
  private readonly bar = h('div', { class: 'update-bar', id: 'update-bar', role: 'progressbar', 'aria-label': 'Update progress', hidden: true }, this.barFill) as HTMLElement;
  private readonly root: HTMLElement;

  constructor(private readonly ctx: AppContext) {
    this.root = h('section', { class: 'panel updates' },
      h('h2', {}, 'Updates'),
      this.version,
      h('label', { class: 'check', for: 'update-toggle' }, this.toggle, ' Check for updates automatically when the app starts'),
      h('p', { class: 'muted' }, 'New versions download in the background and are installed the next time you close the app. This is the only time the app uses the internet, and it works fine offline.'),
      h('div', { class: 'logo-row' }, this.checkButton, this.message),
      h('div', { class: 'logo-row' }, this.installButton),
      this.bar);
  }

  render(): HTMLElement {
    void this.refresh();
    const timer = window.setInterval(() => { if (!this.root.isConnected) window.clearInterval(timer); else void this.refresh(); }, 3000);
    return this.root;
  }

  private show(s: UpdateStatus): void {
    this.toggle.checked = s.enabled;
    this.toggle.disabled = s.state === 'unavailable';
    this.checkButton.disabled = s.state === 'unavailable' || s.state === 'checking';
    this.version.textContent = `Version ${s.currentVersion}`;
    this.message.textContent = s.message;
    this.installButton.hidden = s.state !== 'ready';                      // only once the update has finished downloading
    this.installButton.disabled = false;
    this.checkButton.disabled = this.checkButton.disabled || s.state === 'installing';
    this.bar.hidden = s.state !== 'downloading' && s.state !== 'installing';
    this.bar.classList.toggle('busy', s.state === 'installing');           // installing has no percentage: a moving bar until the app closes
    this.barFill.style.width = s.state === 'downloading' ? `${s.progressPercent ?? 0}%` : '';
    if (s.state === 'downloading') this.bar.setAttribute('aria-valuenow', String(s.progressPercent ?? 0));
  }

  private async refresh(): Promise<void> {
    try { this.show(await this.ctx.services.updates.status()); } catch { /* the Settings screen must never fail because of updates */ }
  }

  private async checkNow(): Promise<void> {
    this.message.textContent = 'Checking for updates…';
    try { this.show(await this.ctx.services.updates.checkNow()); } catch (e) { this.message.textContent = e instanceof UiError ? e.message : 'Could not check for updates.'; }
  }

  private async install(): Promise<void> {
    this.installButton.disabled = true;
    try { this.show(await this.ctx.services.updates.install()); } catch (e) { this.installButton.disabled = false; this.ctx.notify.error(e instanceof UiError ? e.message : 'Could not install the update.'); }
  }

  private async setEnabled(): Promise<void> {
    try { this.show(await this.ctx.services.updates.setEnabled(this.toggle.checked)); this.ctx.notify.success(this.toggle.checked ? 'Automatic updates are on.' : 'Automatic updates are off.'); }
    catch { this.ctx.notify.error('Could not change the setting.'); await this.refresh(); }
  }
}
