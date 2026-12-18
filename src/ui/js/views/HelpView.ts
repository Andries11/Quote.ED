import { View } from '../core/View.js';
import { h } from '../core/dom.js';

/**
 * The Help screen (ticket #171): opens the two user guides, shows the app version, and points to the Diagnostics screen for when something goes wrong.
 * The guides are PDFs that ship with the app; only "en" or "af" is ever sent, never a file name.
 */
export class HelpView extends View {
  readonly title = 'Help';

  /**
   * Builds the screen. The version comes from the update service's status, which always knows the running version.
   * @param root where the screen is drawn
   */
  async render(root: HTMLElement): Promise<void> {
    const version = h('p', { class: 'muted', id: 'help-version' }, 'Quote.ED');
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Help')),
      h('section', { class: 'panel' }, h('h2', {}, 'User guides'),
        h('p', {}, 'Step-by-step guides with a picture of every screen, numbered like a gadget manual. They open in your PDF viewer.'),
        h('div', { class: 'logo-row' },
          h('button', { class: 'btn btn-primary', type: 'button', id: 'help-guide-en', onclick: () => void this.attempt(() => this.s.api.openGuide('en')) }, 'User guide (English)'),
          h('button', { class: 'btn btn-primary', type: 'button', id: 'help-guide-af', onclick: () => void this.attempt(() => this.s.api.openGuide('af')) }, 'Gebruikersgids (Afrikaans)'))),
      h('section', { class: 'panel' }, h('h2', {}, 'If something goes wrong'),
        h('p', {}, 'Open Settings, then Diagnostics, and choose "Save diagnostics file". Send that file to your developer. Personal details are masked as far as possible; please glance through the file before you send it. The app never sends it anywhere.'),
        h('button', { class: 'btn', type: 'button', id: 'help-diagnostics', onclick: () => this.ctx.router.go('/settings') }, 'Go to Settings and Diagnostics')),
      h('section', { class: 'panel' }, h('h2', {}, 'About'), version),
    );
    const status = await this.attempt(() => this.s.updates.status());
    if (status) version.textContent = `Quote.ED version ${status.currentVersion}`;
  }
}
