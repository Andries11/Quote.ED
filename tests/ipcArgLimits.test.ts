// Ticket #269: the limits live in the rules, and one call has an overall size cap.
//   L1 the 200-character search limit comes from the rule kind (`searchText`) of the search methods, not from a method name.
//   L2 a method that is not a search keeps the 40-character limit on a text position, even one called "search" in another position.
//   L3 8 arguments of 100,000 characters each are refused (the total is capped); one 100,000-character value alone still passes.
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
