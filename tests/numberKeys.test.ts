// Ticket #562 (Andries, 26 Dec 2026, after trying v0.9.0): "I can input e and no other letters". A number box in the browser accepts "e", "+" and "-"
// (scientific notation), so "1e3" could be typed. Requirements:
//   E1 In a number box the keys e, E, + and - are blocked; digits, the decimal point and comma, and editing keys are not.
//   E2 Copy, paste, select all and other Ctrl/Cmd shortcuts are never blocked.
//   E3 Pasted text is accepted only when it is a plain amount (digits with one optional . or ,); "1e3", "-5", "abc" and "1.2.3" are not.
//   E4 The server side never accepted scientific notation either: Money refuses "1e3" (it keeps its own check, not a browser one).
import { describe, expect, it } from 'vitest';
import { blocksNumberKey, isPlainAmount } from '../src/ui/js/core/NumberKeys';
import { Money } from '../src/domain/Money';

describe('number boxes accept only plain amounts (#562)', () => {
  it('E1 blocks e, E, + and -; allows digits, point, comma and editing keys', () => {
    for (const k of ['e', 'E', '+', '-']) expect(blocksNumberKey(k, false), k).toBe(true);
    for (const k of ['0', '9', '.', ',', 'Backspace', 'Delete', 'Tab', 'ArrowLeft', 'Enter']) expect(blocksNumberKey(k, false), k).toBe(false);
  });
  it('E2 leaves shortcuts such as Ctrl+V alone', () => {
    expect(blocksNumberKey('e', true)).toBe(false);     // Ctrl+E / Cmd+E is a browser shortcut, not a typed letter
    expect(blocksNumberKey('v', true)).toBe(false);
  });
  it('E3 pasted text must be a plain amount', () => {
    for (const ok of ['1000', '12.50', '12,50', '0.5', '7']) expect(isPlainAmount(ok), ok).toBe(true);
    for (const bad of ['1e3', '-5', '+5', 'abc', '1.2.3', '', '1 000e']) expect(isPlainAmount(bad), bad).toBe(false);
  });
  it('E4 the server refuses scientific notation as an amount', () => {
    expect(() => Money.of('1e3')).toThrow();
  });
});
