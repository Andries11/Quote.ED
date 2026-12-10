/** The three ways the app window can look: follow Windows ("system"), always light, or always dark (ticket #197). */
export type ThemeChoice = 'system' | 'light' | 'dark';

/** The two calls of the browser's localStorage that the theme needs; a small fake stands in for it in tests. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The part of the page root (`<html>`) the theme touches. */
export interface ThemeRoot {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** The pure rules of the theme button: which values are valid, what the next click picks, and how it is worded. */
export class ThemeChoices {
  /**
   * Turns whatever was saved into a valid choice.
   * @param raw the saved value (any type: it may be missing, damaged, or from another version)
   * @returns "light", "dark" or "system"; anything else is "system"
   */
  static parse(raw: unknown): ThemeChoice {
    return raw === 'light' || raw === 'dark' ? raw : 'system';
  }

  /**
   * The choice a click moves to: System, then Light, then Dark, then back to System.
   * @param current the choice shown now
   * @returns the next choice in the cycle
   */
  static next(current: ThemeChoice): ThemeChoice {
    return current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system';
  }

  /**
   * The word shown on the button.
   * @param choice the choice to describe
   * @returns "System", "Light" or "Dark"
   */
  static label(choice: ThemeChoice): string {
    return choice === 'light' ? 'Light' : choice === 'dark' ? 'Dark' : 'System';
  }

  /**
   * The small symbol shown next to the word (decoration only: the word carries the meaning).
   * @param choice the choice to describe
   * @returns a sun, a moon, or a half-filled circle
   */
  static icon(choice: ThemeChoice): string {
    return choice === 'light' ? '☀' : choice === 'dark' ? '☾' : '◐';
  }
}

/** Remembers the choice on this PC, in the app window's own storage. A blocked or broken store is never an error: the app just starts on System. */
export class ThemeStore {
  /** The storage key; changing it would forget everybody's saved choice. */
  static readonly KEY = 'quoted-theme';

  /** @param store where to keep the choice (the window's localStorage in the app) */
  constructor(private readonly store: KeyValueStore) {}

  /**
   * Builds a store that looks the storage up only when it is used, inside the same guard as load and save.
   * Needed because reading the browser's `localStorage` global can itself throw when storage is blocked (ticket #205).
   * @param get returns the storage, for example `() => localStorage`; it may throw
   * @returns a store that falls back to "system" instead of ever throwing
   */
  static lazy(get: () => KeyValueStore): ThemeStore {
    return new ThemeStore({ getItem: key => get().getItem(key), setItem: (key, value) => get().setItem(key, value) });
  }

  /** @returns the saved choice, or "system" when nothing valid is saved or the store cannot be read */
  load(): ThemeChoice {
    try { return ThemeChoices.parse(this.store.getItem(ThemeStore.KEY)); } catch { return 'system'; }
  }

  /**
   * Saves the choice; if the store refuses, the choice still applies until the app closes.
   * @param choice the choice to remember
   */
  save(choice: ThemeChoice): void {
    try { this.store.setItem(ThemeStore.KEY, choice); } catch { /* storage blocked: nothing to do */ }
  }
}

/**
 * Makes the page look like the choice: Light and Dark set `data-theme` on the root, System removes it so the Windows setting decides (see app.css).
 * @param root the page root element (`document.documentElement`)
 * @param choice the choice to show
 */
export function applyTheme(root: ThemeRoot, choice: ThemeChoice): void {
  if (choice === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', choice);
}
