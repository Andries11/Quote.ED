// Ticket #304: the masking pattern is rebuilt only when the customer terms changed. Requirements:
//   R1  two mask calls 30 s apart with an unchanged customer list build the pattern once, and both still mask
//   R2  a changed list is still picked up at the next refresh (as N5 in tests/logNames.test.ts): the pattern is built again and the new name is masked
import { describe, expect, it, vi, afterEach } from 'vitest';
import { SensitiveTerms } from '../src/infra/SensitiveTerms';

/** Counts the pattern builds (a private static method, spied on through the class). */
const builds = () => vi.spyOn(SensitiveTerms as unknown as { build: (terms: unknown) => RegExp | null }, 'build');
afterEach(() => { vi.restoreAllMocks(); });

describe('masking pattern rebuild (#304)', () => {
  it('R1: an unchanged list 30 s later is not built again, and still masks', () => {
    const spy = builds();
    let now = 1_000;
    const terms = new SensitiveTerms(() => [['Thandi Nkosi', 'Nkosi Saddlery']], () => now, 30_000);
    expect(terms.mask('quote for Thandi Nkosi')).toBe('quote for [name]');
    now += 30_001;
    expect(terms.mask('quote for Thandi Nkosi')).toBe('quote for [name]');
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it('R2: a changed list is built again at the next refresh and the new name is masked', () => {
    const spy = builds();
    let now = 1_000; const list: string[][] = [['Thandi Nkosi']];
    const terms = new SensitiveTerms(() => list.map(g => [...g]), () => now, 30_000);
    expect(terms.mask('Sipho Dlamini arrived')).toBe('Sipho Dlamini arrived');
    list.push(['Sipho Dlamini']);
    now += 30_001;
    expect(terms.mask('Sipho Dlamini arrived')).toBe('[name] arrived');
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
