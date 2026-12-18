// Ticket #269: the limits live in the rules, and one call has an overall size cap.
//   L1 the 200-character search limit comes from the rule kind (`searchText`) of the search methods, not from a method name.
//   L2 a method that is not a search keeps the 40-character limit on a text position, even one called "search" in another position.
//   L3 8 arguments of 100,000 characters each are refused (the total is capped); one 100,000-character value alone still passes.
//   L5 issue #301: every value costs 1 against the same 300,000 total, so the cap also limits how many values one call can carry, and the
//      key part of the total (#284) is tested on its own with keys short enough to pass the 200-character key limit.
import { describe, it, expect } from 'vitest';
import { checkArgs, ARG_RULES } from '../src/main/ipcArgs';

const bad = () => expect.objectContaining({ message: 'Bad request.' });

describe('L1 the search limit is part of the rule', () => {
  it('every search method names it in its rule', () => {
    for (const k of ['CustomerService.search', 'ProductService.search', 'MaterialService.search', 'QuoteService.search', 'InvoiceService.search'])
      expect(ARG_RULES[k][0], k).toBe('searchText');
  });
  it('200 characters pass, 201 do not; undefined is fine', () => {
    expect(() => checkArgs('QuoteService', 'search', ['a'.repeat(200)])).not.toThrow();
    expect(() => checkArgs('QuoteService', 'search', ['a'.repeat(201)])).toThrow(bad());
    expect(() => checkArgs('QuoteService', 'search', [undefined, 'issued'])).not.toThrow();
  });
});
describe('L2 other text positions keep 40', () => {
  it('the status position of a search and a finance date stay at 40', () => {
    expect(() => checkArgs('QuoteService', 'search', ['a', 'x'.repeat(41)])).toThrow(bad());
    expect(() => checkArgs('FinanceService', 'sales', ['x'.repeat(41)])).toThrow(bad());
  });
});
describe('L3 overall size cap', () => {
  it('8 x 100k characters are refused', () => {
    const big = 'a'.repeat(100_000);
    expect(() => checkArgs('SettingsService', 'update', [{ a: big, b: big, c: big, d: big }])).toThrow(bad());
    expect(() => checkArgs('DiagnosticsService', 'recordEvent', [big, big, big, big, big, big, big, big])).toThrow(bad());
  });
  it('one 100k value still passes', () => {
    expect(() => checkArgs('SettingsService', 'update', [{ a: 'a'.repeat(100_000) }])).not.toThrow();
  });
});
describe('L4 object keys count too (issue #284)', () => {
  it('a very long key is refused', () => {
    expect(() => checkArgs('SettingsService', 'update', [{ ['k'.repeat(5_000_000)]: 1 }])).toThrow(bad());
    expect(() => checkArgs('SettingsService', 'update', [{ ['k'.repeat(201)]: 1 }])).toThrow(bad());
  });
  it('50 keys of 100,000 characters are refused; ordinary keys still pass', () => {
    const o: Record<string, number> = {};
    for (let i = 0; i < 50; i++) o[`${i}`.padEnd(100_000, 'k')] = 1;
    expect(() => checkArgs('SettingsService', 'update', [o])).toThrow(bad());
    expect(() => checkArgs('SettingsService', 'update', [{ businessName: 'x', ['k'.repeat(200)]: 1 }])).not.toThrow();
  });
});
describe('L5 every value counts, and many short keys reach the total (issue #301)', () => {
  it('a very long array of numbers is refused, alone or inside an object', () => {
    expect(() => checkArgs('DiagnosticsService', 'recordEvent', [new Array(5_000_000).fill(0)])).toThrow(bad());
    expect(() => checkArgs('SettingsService', 'update', [{ a: new Array(5_000_000).fill(1) }])).toThrow(bad());
  });
  it('the limit is exact: one array of 299,999 numbers costs 1 + 299,999 = 300,000 and passes; 300,000 numbers do not', () => {
    expect(() => checkArgs('DiagnosticsService', 'recordEvent', [new Array(299_999).fill(0)])).not.toThrow();
    expect(() => checkArgs('DiagnosticsService', 'recordEvent', [new Array(300_000).fill(0)])).toThrow(bad());
  });
  it('2,000 keys of 200 characters (400,000) are refused; 1,000 of them (about 200,000) pass', () => {
    const keys = (n: number) => { const o: Record<string, number> = {}; for (let i = 0; i < n; i++) o[`${i}`.padEnd(200, 'k')] = 1; return o; };
    expect(() => checkArgs('SettingsService', 'update', [keys(2_000)])).toThrow(bad());
    expect(() => checkArgs('SettingsService', 'update', [keys(1_000)])).not.toThrow();
  });
});
