// NOTE (#120): the shape tests (A1/A2) use a method name with no per-method rule on purpose, so only the overall shape layer is exercised;
// the per-method rules are tested in tests/ipcArgRules.test.ts.
// Ticket #76 item 1 (owner: yes, a light version). Requirements:
//   A1 A call carries at most 8 arguments.
//   A2 Every argument is plain data: text (at most 100,000 characters), finite numbers, true/false, null, and plain objects/arrays at most 6 levels deep.
//      Anything else (functions, symbols, bigint, NaN, Infinity, class instances such as Date) is refused.
//   A3 Methods that take a record id refuse anything but a positive whole number in that position.
//   A4 Refusals come back as the friendly "Bad request." message and the service method never runs.
//   A5 Every method named in the rule table (ARG_RULES, id first) really is on the allowlist (no stale entries), and normal calls still work.
import { describe, it, expect } from 'vitest';
import { checkArgs, ARG_RULES } from '../src/main/ipcArgs';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { IpcRouter } from '../src/main/IpcRouter';
import { Logger } from '../src/infra/Logger';
import { customerInput, memoryApp } from './helpers';

describe('A1/A2 argument shape', () => {
  it('accepts ordinary data', () => {
    expect(() => checkArgs('Shape', 'only', ['abc', true])).not.toThrow();
    expect(() => checkArgs('CustomerService', 'create', [{ name: 'A', nested: { list: [1, 2, null, 'x'] } }])).not.toThrow();
  });
  it('refuses more than 8 arguments', () => {
    expect(() => checkArgs('Shape', 'only', Array(8).fill(1))).not.toThrow();
    expect(() => checkArgs('Shape', 'only', Array(9).fill(1))).toThrow(/Bad request/);
  });
  it.each([
    ['a function', () => 1], ['a symbol', Symbol('x')], ['a bigint', 5n], ['NaN', NaN], ['Infinity', Infinity], ['a Date', new Date()], ['a Map', new Map()],
    ['text over 100,000 characters', 'x'.repeat(100_001)],
    ['an object nested 7 deep', { a: { a: { a: { a: { a: { a: { a: 1 } } } } } } }],
  ])('refuses %s', (_n, v) => { expect(() => checkArgs('Shape', 'only', [v])).toThrow(/Bad request/); });
  it('accepts exactly 100,000 characters and 6 levels', () => {
    expect(() => checkArgs('Shape', 'only', ['x'.repeat(100_000)])).not.toThrow();
    expect(() => checkArgs('Shape', 'only', [{ a: { a: { a: { a: { a: 1 } } } } }])).not.toThrow();
  });
});

describe('A3 record ids', () => {
  it.each([[0], [-1], [1.5], ['3'], [null], [undefined], [NaN], [Number.MAX_SAFE_INTEGER + 1]])('QuoteService.get refuses id %s', id => {
    expect(() => checkArgs('QuoteService', 'get', [id])).toThrow(/Bad request/);
  });
  it('accepts positive whole numbers and ignores methods without ids', () => {
    expect(() => checkArgs('QuoteService', 'get', [1])).not.toThrow();
    expect(() => checkArgs('QuoteService', 'get', [9_007_199_254_740_991])).not.toThrow();
    expect(() => checkArgs('QuoteService', 'search', ['text', 'DRAFT'])).not.toThrow();
  });
  it('refuses a missing id', () => { expect(() => checkArgs('CustomerService', 'update', [])).toThrow(/Bad request/); });
});

describe('A4 through the router', () => {
  it('returns the friendly message and does not run the method', async () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput());
    const router = new IpcRouter(app.ipcServices, IPC_ALLOWLIST, new Logger(null));
    expect(await router.dispatch('CustomerService', 'deactivate', ['1'])).toEqual({ ok: false, message: 'Bad request.' });
    expect(await router.dispatch('CustomerService', 'deactivate', [-5])).toEqual({ ok: false, message: 'Bad request.' });
    expect(app.customerService.get(c.id).active).toBe(true);
    expect(await router.dispatch('CustomerService', 'deactivate', [c.id])).toMatchObject({ ok: true });
  });
});

describe('A5 the id rules', () => {
  it('only names allowlisted methods', () => {
    for (const key of Object.keys(ARG_RULES)) { const [s, m] = key.split('.'); expect(IPC_ALLOWLIST[s], key).toContain(m); }
  });
  it('lists every allowlisted method whose first parameter is a record id', () => {
    const idFirst = ['CustomerService.update', 'CustomerService.deactivate', 'CustomerService.reactivate', 'CustomerService.history', 'ProductService.update', 'ProductService.deactivate', 'ProductService.reactivate', 'ProductService.getMaterials', 'ProductService.setMaterials',
      'MaterialService.update', 'MaterialService.deactivate', 'MaterialService.reactivate', 'QuoteService.updateDraft', 'QuoteService.issue', 'QuoteService.changeStatus', 'QuoteService.get',
      'InvoiceService.convertFromQuote', 'InvoiceService.get', 'InvoiceService.changeStatus', 'InvoiceService.recordPayment'];
    for (const k of idFirst) expect(ARG_RULES[k][0], k).toBe('id');
  });
});
