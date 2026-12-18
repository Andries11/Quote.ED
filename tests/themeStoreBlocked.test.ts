// Ticket #205 (code review of dev 822e151) and the #197 decision: "if storage is blocked the app starts on System".
// Reading the browser's `localStorage` global can itself throw when storage is blocked, so the read must happen inside the store's guard.
//   B1  a store built from a getter that throws loads "system" and never throws
//   B2  saving through such a store never throws
//   B3  a getter that works behaves like a normal store (saved choice comes back)
import { describe, it, expect } from 'vitest';
import { ThemeStore, type KeyValueStore } from '../src/ui/js/core/ThemeChoice';

const blocked = (): KeyValueStore => { throw new Error('SecurityError: storage is blocked'); };

describe('B1 / B2 blocked storage', () => {
  it('B1 loads System', () => { expect(ThemeStore.lazy(blocked).load()).toBe('system'); });
  it('B2 save does not throw', () => { expect(() => ThemeStore.lazy(blocked).save('dark')).not.toThrow(); });
});

describe('B3 working storage through the same door', () => {
  it('remembers the choice', () => {
    const data = new Map<string, string>();
    const mem: KeyValueStore = { getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
    const store = ThemeStore.lazy(() => mem);
    store.save('light');
    expect(store.load()).toBe('light');
  });
});
