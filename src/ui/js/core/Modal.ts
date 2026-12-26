import { h } from './dom.js';
import { errorText } from './attempt.js';

export interface ModalButton { label: string; primary?: boolean; onClick: () => void | Promise<void | boolean> }

/** Accessible dialog (Esc closes, focus moves in). Buttons returning false keep the dialog open. */
export class Modal {
  private overlay!: HTMLElement;
  /** The line inside the dialog that shows why a button's action failed (#533). */
  private problem!: HTMLElement;
  /** @returns the dialog's element, so a screen can make its fields read-only (#546) */
  get element(): HTMLElement { return this.overlay; }
  /** Called whenever the dialog closes, however it was closed. */
  onClose?: () => void;
  private readonly previousFocus = document.activeElement as HTMLElement | null;
  /** Closes the dialog when the screen changes (a link inside it was followed), so it never hides the new screen (#371). */
  private readonly onNavigate = (): void => this.close();

  static open(title: string, body: HTMLElement, buttons: ModalButton[], wide = false): Modal { return new Modal(title, body, buttons, wide); }

  private constructor(title: string, body: HTMLElement, buttons: ModalButton[], wide: boolean) {
    const footer = h('div', { class: 'modal-footer' });
    this.problem = h('p', { class: 'hint-error', role: 'alert', hidden: '' });
    for (const b of buttons) {
      footer.append(h('button', {
        class: b.primary ? 'btn btn-primary' : 'btn', type: 'button',
        onclick: async (ev: Event) => {
          const btn = ev.currentTarget as HTMLButtonElement;
          if (btn.disabled) return;
          btn.disabled = true;   // a double-click must not run the action twice (#533)
          let keep = false;
          this.problem.hidden = true;
          // An action that throws must not vanish as an unhandled rejection: the dialog stays open and says what went wrong (#533).
          try { keep = (await b.onClick()) === false; }
          catch (e) { keep = true; this.problem.textContent = errorText(e); this.problem.hidden = false; }
          finally { if (keep || this.overlay.isConnected) btn.disabled = false; }
          if (!keep) this.close();
        },
      }, b.label));
    }
    const dialog = h('div', { class: `modal${wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', {}, title), h('div', { class: 'modal-body' }, body), this.problem, footer);
    this.overlay = h('div', { class: 'overlay' }, dialog);
    this.overlay.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Escape') this.close(); });
    document.body.append(this.overlay);
    window.addEventListener('hashchange', this.onNavigate);
    (dialog.querySelector('input, select, textarea, button') as HTMLElement | null)?.focus();
  }

  /**
   * Closes the dialog and gives focus back to where it was.
   * @returns nothing; calling it again on a closed dialog does nothing.
   */
  close(): void {
    if (!this.overlay.isConnected) return;
    window.removeEventListener('hashchange', this.onNavigate);
    this.overlay.remove(); this.previousFocus?.focus(); this.onClose?.();
  }

  static confirm(title: string, message: string, confirmLabel: string): Promise<boolean> {
    return new Promise(resolve => {
      const m = Modal.open(title, h('p', {}, message), [
        { label: 'Cancel', onClick: () => resolve(false) },
        { label: confirmLabel, primary: true, onClick: () => resolve(true) },
      ]);
      m.onClose = () => resolve(false); // Esc or any other close; the first resolve wins
    });
  }
}
