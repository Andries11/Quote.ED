// Dark mode (ticket #197): the owner asked for ONE button that flips between Light, Dark and System (follow Windows).
//   T1  A saved value is trusted only if it is exactly "light", "dark" or "system"; anything else (missing, damaged, old) means System.
//   T2  Each click goes System -> Light -> Dark -> System, so every choice is reachable and the cycle closes.
//   T3  The button says the current choice in words ("System", "Light", "Dark"), not only with an icon.
//   T4  The choice is remembered in the store and read back; a store that throws (blocked storage) never breaks the app: it falls back to System.
//   T5  Applying the choice sets data-theme="light"/"dark" on the page root; System removes it so the Windows setting decides.
import { describe, expect, it } from 'vitest';
import { ThemeChoices, ThemeStore, applyTheme, type KeyValueStore } from '../src/ui/js/core/ThemeChoice.js';

const memoryStore = (initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } => {
  const data = { ...initial };
  return { data, getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
};
const brokenStore: KeyValueStore = { getItem: () => { throw new Error('storage blocked'); }, setItem: () => { throw new Error('storage blocked'); } };

describe('theme choice (#197)', () => {
  it('T1: only the three known values are accepted, anything else is System', () => {
    expect(ThemeChoices.parse('light')).toBe('light');
    expect(ThemeChoices.parse('dark')).toBe('dark');
    expect(ThemeChoices.parse('system')).toBe('system');
    for (const bad of [null, undefined, '', 'Dark', 'blue', '{"a":1}', 42, {}]) expect(ThemeChoices.parse(bad)).toBe('system');
  });

  it('T2: one click goes System -> Light -> Dark -> System', () => {
    expect(ThemeChoices.next('system')).toBe('light');
    expect(ThemeChoices.next('light')).toBe('dark');
    expect(ThemeChoices.next('dark')).toBe('system');
  });

  it('T3: the label is a word the person can read', () => {
    expect(ThemeChoices.label('system')).toBe('System');
    expect(ThemeChoices.label('light')).toBe('Light');
    expect(ThemeChoices.label('dark')).toBe('Dark');
  });

  it('T4: the choice is saved and read back; blocked storage falls back to System', () => {
    const store = memoryStore();
    expect(new ThemeStore(store).load()).toBe('system');          // nothing saved yet
    new ThemeStore(store).save('dark');
    expect(new ThemeStore(store).load()).toBe('dark');
    expect(new ThemeStore(memoryStore({ 'quoted-theme': 'sepia' })).load()).toBe('system');
    expect(new ThemeStore(brokenStore).load()).toBe('system');
    expect(() => new ThemeStore(brokenStore).save('light')).not.toThrow();
  });

  it('T5: Light and Dark set data-theme on the page root; System removes it', () => {
    const attrs = new Map<string, string>();
    const root = { setAttribute: (k: string, v: string) => { attrs.set(k, v); }, removeAttribute: (k: string) => { attrs.delete(k); } };
    applyTheme(root, 'dark');   expect(attrs.get('data-theme')).toBe('dark');
    applyTheme(root, 'light');  expect(attrs.get('data-theme')).toBe('light');
    applyTheme(root, 'system'); expect(attrs.has('data-theme')).toBe(false);
  });
});
