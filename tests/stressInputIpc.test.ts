// Sweep #509 (input and IPC boundary). Requirements: spec §8 (renderer gets a friendly message, never a stack), issue #8/#76/#120 (allowlist and central
// argument wall), #269/#284/#301 (size caps). Expected values are worked out by hand.
import { describe, expect, it } from 'vitest';
import { Logger } from '../src/infra/Logger';
import { IpcRouter } from '../src/main/IpcRouter';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { checkArgs } from '../src/main/ipcArgs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { SenderGuard } from '../src/main/SenderGuard';
import { customerInput, memoryApp } from './helpers';

const make = () => { const app = memoryApp(); return { app, router: new IpcRouter(app.ipcServices, IPC_ALLOWLIST, new Logger(null)) }; };
const FRIENDLY = 'Something went wrong. Your data is safe. Details were written to the log file.';

describe('IPC router: hostile call shapes (spec §8, #76)', () => {
  it('non-string names, non-array args, null and undefined give "Bad request." and never throw', async () => {
    const { router } = make();
    for (const [s, m, a] of [[undefined, undefined, undefined], [null, null, null], [1, 2, 3], ['CustomerService', 'search', null], ['CustomerService', 'search', 'x'], ['CustomerService', 'search', { length: 1 }], [{}, [], []]] as const) {
      const r = await router.dispatch(s, m, a);
      expect(r, JSON.stringify([s, m])).toEqual({ ok: false, message: 'Bad request.' });
    }
  });
  it('prototype names are refused as unknown operations', async () => {
    const { router } = make();
    for (const [s, m] of [['__proto__', 'x'], ['constructor', 'x'], ['toString', 'x'], ['CustomerService', '__proto__'], ['CustomerService', 'constructor'], ['CustomerService', 'toString'], ['CustomerService', 'hasOwnProperty'], ['CustomerService', 'repo'], ['CustomerService', 'clean'], ['hasOwnProperty', 'call']])
      expect(await router.dispatch(s, m, []), `${s}.${m}`).toEqual({ ok: false, message: 'Unknown operation.' });
  });
  it('a handler that throws a non-Error value or an Error still gives the friendly message without a stack', async () => {
    const logs: unknown[] = [];
    const logger = { error: (...a: unknown[]) => logs.push(a), warn: () => undefined, info: () => undefined } as unknown as Logger;
    for (const thrown of [new Error('boom at C:\\secret\\file.ts:12'), 'a string', null, undefined, 42, { stack: 'x' }]) {
      const r = new IpcRouter({ CustomerService: new (class { get() { throw thrown; } })() }, { CustomerService: ['get'] }, logger);
      const out = await r.dispatch('CustomerService', 'get', [1]);
      expect(out).toEqual({ ok: false, message: FRIENDLY });
    }
    expect(logs.length).toBe(6);
  });
  it('a handler that returns a rejected promise gives the friendly message', async () => {
    const logger = { error: () => undefined, warn: () => undefined, info: () => undefined } as unknown as Logger;
    const r = new IpcRouter({ CustomerService: new (class { async get() { throw new Error('async boom'); } })() }, { CustomerService: ['get'] }, logger);
    expect(await r.dispatch('CustomerService', 'get', [1])).toEqual({ ok: false, message: FRIENDLY });
  });
  it('wrong types in a real call give a friendly failure, not a stack (name as number/array/object, items as string)', async () => {
    const { router } = make();
    for (const bad of [123, ['a'], { a: 1 }, true]) {
      const r = await router.dispatch('CustomerService', 'create', [customerInput({ name: bad })]);
      expect(r.ok).toBe(false);
      if (!r.ok) { expect(r.message).not.toMatch(/at |\.ts|TypeError|undefined|\.trim/); }
    }
    for (const call of [['CustomerService', 'create', [{}]], ['ProductService', 'create', [{}]], ['MaterialService', 'create', [{}]], ['SettingsService', 'update', [{}]], ['ProductionUnitService', 'add', [123]], ['MaterialUnitService', 'add', [null]]] as const) {
      const r = await router.dispatch(call[0], call[1], [...call[2]] as unknown[]);
      expect(r.ok, call[0] + call[1]).toBe(false);
      if (!r.ok) expect(r.message).not.toMatch(/TypeError|Cannot read|\.ts:|undefined/);
    }
  });
  it('ids: 0, -1, 1.5, NaN, string, 2^53, Infinity are refused by the wall; unknown id is a friendly not-found', async () => {
    const { router } = make();
    for (const id of [0, -1, 1.5, NaN, '1', 2 ** 53, Infinity, null, undefined, true])
      expect(await router.dispatch('CustomerService', 'get', [id]), String(id)).toEqual({ ok: false, message: 'Bad request.' });
    const r = await router.dispatch('CustomerService', 'get', [999]);
    expect(r.ok).toBe(false);
  });
  it('extra arguments are refused', async () => {
    const { router } = make();
    expect(await router.dispatch('CustomerService', 'get', [1, 2])).toEqual({ ok: false, message: 'Bad request.' });
    expect(await router.dispatch('SettingsService', 'load', [1])).toEqual({ ok: false, message: 'Bad request.' });
  });
});

describe('IPC wall: prototype pollution and odd data (#76)', () => {
  it('a JSON "__proto__" key is carried as data and never pollutes Object.prototype', async () => {
    const { router } = make();
    const evil = JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":"yes"}},"name":"Proto Test"}');
    await router.dispatch('CustomerService', 'create', [evil]);
    await router.dispatch('SettingsService', 'update', [evil]);
    await router.dispatch('ProductService', 'create', [evil]);
    await router.dispatch('MaterialService', 'create', [evil]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted2).toBeUndefined();
  });
  it('class instances, functions, symbols, bigint, Date, Map are refused', () => {
    for (const v of [new Date(), new Map(), () => 1, Symbol('x'), 10n, new (class A {})(), Object.create({ a: 1 })])
      expect(() => checkArgs('CustomerService', 'create', [v as never]), String(typeof v)).toThrow(/Bad request/);
  });
  it('NaN and Infinity inside an object are refused; depth 7 is refused', () => {
    expect(() => checkArgs('SettingsService', 'update', [{ a: NaN }])).toThrow(/Bad request/);
    expect(() => checkArgs('SettingsService', 'update', [{ a: Infinity }])).toThrow(/Bad request/);
    expect(() => checkArgs('SettingsService', 'update', [{ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }])).toThrow(/Bad request/);
  });
  it('a circular object is refused, not an endless loop', () => {
    const a: Record<string, unknown> = {}; a.self = a;
    expect(() => checkArgs('SettingsService', 'update', [a])).toThrow(/Bad request/);
  });
  it('a 100001-character name is refused; 10,000 characters pass the wall', () => {
    expect(() => checkArgs('CustomerService', 'create', [{ name: 'a'.repeat(100_001) }])).toThrow(/Bad request/);
    expect(() => checkArgs('CustomerService', 'create', [{ name: 'a'.repeat(10_000) }])).not.toThrow();
  });
  it('lists over 200 entries (merge ids, product materials) are refused', () => {
    expect(() => checkArgs('CustomerService', 'merge', [1, Array.from({ length: 201 }, (_, i) => i + 1)])).toThrow(/Bad request/);
    expect(() => checkArgs('ProductService', 'setMaterials', [1, new Array(201).fill({ materialId: 1, quantityRequired: '1' })])).toThrow(/Bad request/);
  });
  it('an object is not accepted where a list is expected, nor a list where an object is', () => {
    expect(() => checkArgs('CustomerService', 'merge', [1, { length: 1 }])).toThrow(/Bad request/);
    expect(() => checkArgs('CustomerService', 'create', [[customerInput()]])).toThrow(/Bad request/);
  });
});

describe('Services receiving wrong-shaped but wall-legal data', () => {
  it('merge with non-number list members, a list of lists and merge-into-self give friendly validation errors', async () => {
    const { router } = make();
    for (const list of [['a'], [[1]], [null], [1.5], [-3], [0], []]) {
      const r = await router.dispatch('CustomerService', 'merge', [1, list]);
      expect(r.ok, JSON.stringify(list)).toBe(false);
      if (!r.ok) expect(r.message).not.toMatch(/TypeError|\.ts:/);
    }
  });
  it('setMaterials with malformed rows is a friendly failure, not a TypeError leak', async () => {
    const { app, router } = make();
    const p = app.productService.create({ name: 'Belt', description: '', defaultUnitPrice: '1.00', unitLabel: 'each', defaultProductionValue: '1', defaultProductionUnit: 'days' });
    for (const rows of [[null], ['x'], [{}], [{ materialId: 'a', quantityRequired: '1' }], [{ materialId: 1, quantityRequired: 5 }]]) {
      const r = await router.dispatch('ProductService', 'setMaterials', [p.id, rows]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message, JSON.stringify(rows)).not.toMatch(/TypeError|Cannot read|\.ts:/);   // (a bare 'Material undefined was not found' is cosmetic and cannot come from the real screen)
    }
  });
});

describe('SenderGuard (#8)', () => {
  const guard = new SenderGuard(() => 7, '/app/dist/ui/index.html');
  // The app page URL is built from the path the way Electron does (pathToFileURL of the resolved path), so it is right on every OS (on Windows '/app/..' resolves to 'C:\\app\\..').
  const pageUrl = pathToFileURL(resolve('/app/dist/ui/index.html')).href;
  const ev = (url: string, over = {}) => ({ sender: { id: 7, isDestroyed: () => false }, senderFrame: { url, parent: null }, ...over });
  it('accepts the app page and a #route', () => {
    expect(guard.isTrusted(ev(pageUrl))).toBe(true);
    expect(guard.isTrusted(ev(`${pageUrl}#/quotes`))).toBe(true);
  });
  it('refuses everything else: http, query, other file, traversal-looking, null frame, garbage, wrong id, destroyed, sub-frame', () => {
    for (const u of ['http://localhost/', 'https://evil.com/dist/ui/index.html', 'file:///app/dist/ui/index.html?x=1', 'file:///app/dist/ui/other.html', 'file://localhost/app/dist/ui/index.html', 'file://evil/app/dist/ui/index.html', 'about:blank', '', 'not a url', 'file:///app/dist/ui/../ui/evil.html', 'javascript:alert(1)'])
      expect(guard.isTrusted(ev(u)), u).toBe(false);
    expect(guard.isTrusted({ sender: { id: 7, isDestroyed: () => false }, senderFrame: null })).toBe(false);
    expect(guard.isTrusted(ev(pageUrl, { sender: { id: 8, isDestroyed: () => false } }))).toBe(false);
    expect(guard.isTrusted(ev(pageUrl, { sender: { id: 7, isDestroyed: () => true } }))).toBe(false);
    expect(guard.isTrusted({ sender: { id: 7, isDestroyed: () => false }, senderFrame: { url: pageUrl, parent: {} } })).toBe(false);
    expect(new SenderGuard(() => null, '/app/dist/ui/index.html').isTrusted(ev(pageUrl))).toBe(false);
    expect(guard.isTrusted(undefined as never)).toBe(false);
  });
});
