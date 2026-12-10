import { h } from './dom.js';
import { ThemeChoices, ThemeStore, applyTheme, type ThemeChoice, type ThemeRoot } from './ThemeChoice.js';

/**
 * The button at the top right that flips the window between System, Light and Dark (ticket #197).
 * One click moves to the next choice, applies it at once and remembers it for the next start.
 */
export class ThemeButton {
  private choice: ThemeChoice;
  private readonly button: HTMLButtonElement;

  /**
   * @param root the page root that receives `data-theme` (`document.documentElement`)
   * @param store where the choice is remembered
   */
  constructor(private readonly root: ThemeRoot, private readonly store: ThemeStore) {
    this.choice = store.load();
    applyTheme(root, this.choice);
    this.button = h('button', { type: 'button', id: 'theme-toggle', class: 'btn btn-small theme-toggle', onClick: () => this.cycle() });
    this.render();
  }

  /** @returns the button, ready to be placed in the top bar */
  element(): HTMLButtonElement { return this.button; }

  /** Moves to the next choice, shows it and remembers it. */
  private cycle(): void {
    this.choice = ThemeChoices.next(this.choice);
    applyTheme(this.root, this.choice);
    this.store.save(this.choice);
    this.render();
  }

  /** Shows the current choice as a symbol and a word, and tells screen readers what a click will do. */
  private render(): void {
    const now = ThemeChoices.label(this.choice), next = ThemeChoices.label(ThemeChoices.next(this.choice));
    this.button.replaceChildren(h('span', { 'aria-hidden': 'true' }, ThemeChoices.icon(this.choice)), h('span', { id: 'theme-label' }, ` ${now}`));
    this.button.setAttribute('aria-label', `Colour theme: ${now}. Click to switch to ${next}.`);
    this.button.title = `Colour theme: ${now}. Click to switch to ${next}.`;
    this.button.dataset.choice = this.choice;
  }
}
