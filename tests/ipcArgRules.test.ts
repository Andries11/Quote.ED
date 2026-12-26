// Ticket #120 (PR #113 review): every allowlisted method gets its OWN argument rule, reviewed one by one. Requirements:
//   R1 Coverage: every allowlisted method has a rule, so a new method cannot be exposed without deciding what it accepts.
//   R2 Each rule kind behaves as described: id = positive whole number; text = text up to its limit; flag = true/false; object = plain object;
//      list = array of at most 200 items; optional kinds also accept undefined or null. More arguments than the rule lists are refused.
//   R3 The real calls the screens make (Services.ts) pass: search with text and flag/status, create/update with objects, status changes, setEnabled, recent.
//   R4 A refused call returns "Bad request." and the service method never runs.
import { describe, it, expect } from 'vitest';
import { ARG_RULES, checkArgs } from '../src/main/ipcArgs';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { IpcRouter } from '../src/main/IpcRouter';
import { Logger } from '../src/infra/Logger';
import { customerInput, memoryApp } from './helpers';

const all = Object.entries(IPC_ALLOWLIST).flatMap(([s, ms]) => ms.map(m => `${s}.${m}`));

describe('R1 every allowlisted method has a rule', () => {
  it.each(all)('%s', key => { expect(ARG_RULES[key], `${key} needs an argument rule in src/main/ipcArgs.ts`).toBeDefined(); });
  it('has no rule for a method that is not allowlisted', () => {
    for (const k of Object.keys(ARG_RULES)) expect(all, k).toContain(k);
  });
});

describe('R2 the rule kinds', () => {
  const bad = () => expect.objectContaining({ message: 'Bad request.' });
  it('text: up to its limit, strings only', () => {
    expect(() => checkArgs('CustomerService', 'search', ['a'.repeat(200)])).not.toThrow();
    expect(() => checkArgs('CustomerService', 'search', ['a'.repeat(201)])).toThrow(bad());
    expect(() => checkArgs('CustomerService', 'search', [5])).toThrow(bad());
    expect(() => checkArgs('QuoteService', 'changeStatus', [1, 'x'.repeat(41)])).toThrow(bad());
    expect(() => checkArgs('QuoteService', 'changeStatus', [1, 7])).toThrow(bad());
  });
  it('flag: only true or false', () => {
    expect(() => checkArgs('CustomerService', 'search', ['a', true])).not.toThrow();
    expect(() => checkArgs('CustomerService', 'search', ['a', 'yes'])).toThrow(bad());
    expect(() => checkArgs('CustomerService', 'search', ['a', 1])).toThrow(bad());
  });
  it('object: a plain object, not an array, text or number', () => {
    expect(() => checkArgs('CustomerService', 'create', [{}])).not.toThrow();
    for (const v of [[], 'x', 5, null, undefined]) expect(() => checkArgs('CustomerService', 'create', [v]), JSON.stringify(v)).toThrow(bad());
  });
  it('list: an array of at most 200 items', () => {
    expect(() => checkArgs('ProductService', 'setMaterials', [1, Array(200).fill({})])).not.toThrow();
    expect(() => checkArgs('ProductService', 'setMaterials', [1, Array(201).fill({})])).toThrow(bad());
    expect(() => checkArgs('ProductService', 'setMaterials', [1, {}])).toThrow(bad());
  });
  it('optional kinds accept nothing, undefined and null; required kinds do not', () => {
    expect(() => checkArgs('CustomerService', 'search', [])).not.toThrow();
    expect(() => checkArgs('QuoteService', 'search', ['', undefined])).not.toThrow();
    expect(() => checkArgs('QuoteService', 'search', ['', null])).not.toThrow();
    expect(() => checkArgs('QuoteService', 'changeStatus', [1])).toThrow(bad());
    expect(() => checkArgs('SettingsService', 'update', [])).toThrow(bad());
  });
  it('more arguments than the rule lists are refused', () => {
    expect(() => checkArgs('DashboardService', 'load', [1])).toThrow(bad());
    expect(() => checkArgs('QuoteService', 'get', [1, 2])).toThrow(bad());
  });
});

describe('R3 the calls the screens really make', () => {
  const ok: [string, string, unknown[]][] = [
    ['CustomerService', 'search', ['', false]], ['ProductService', 'search', ['strap', true]], ['MaterialService', 'search', []], ['MaterialService', 'create', [{}]], ['MaterialService', 'deactivate', [1]], ['MaterialService', 'reactivate', [1]], ['ProductService', 'create', [{}]], ['ProductService', 'update', [2, {}]], ['ProductService', 'deactivate', [2]], ['ProductService', 'reactivate', [2]], ['CustomerService', 'reactivate', [3]],
    ['CustomerService', 'get', [3]],   // added for #316: the quote screens read a draft's customer by id
    ['CustomerService', 'create', [{ name: 'A' }]], ['CustomerService', 'update', [3, { name: 'B' }]], ['CustomerService', 'deactivate', [3]], ['CustomerService', 'history', [3]],
    ['CustomerService', 'duplicateGroups', []], ['CustomerService', 'merge', [3, [4, 5]]],
    ['ProductService', 'getMaterials', [2]], ['ProductService', 'setMaterials', [2, [{ materialId: 1, quantityRequired: '2' }]]], ['MaterialService', 'update', [1, {}]],
    ['QuoteService', 'calculate', [{ items: [], discountType: 'NONE', discountValue: '0' }]], ['QuoteService', 'createDraft', [{ customerId: null, items: [] }]],
    ['QuoteService', 'updateDraft', [4, {}]], ['QuoteService', 'amendInProduction', [4, {}]], ['QuoteService', 'issue', [4]], ['QuoteService', 'changeStatus', [4, 'ACCEPTED']], ['QuoteService', 'get', [4]], ['QuoteService', 'search', ['', undefined]], ['QuoteService', 'search', ['x', 'DRAFT']],
    ['InvoiceService', 'convertFromQuote', [4]], ['InvoiceService', 'get', [1]], ['InvoiceService', 'search', ['', 'PAID']], ['InvoiceService', 'changeStatus', [1, 'ISSUED']], ['InvoiceService', 'recordPayment', [1, '100.50']], ['InvoiceService', 'addPayment', [1, { date: '2026-03-05', amount: '10' }]], ['InvoiceService', 'editPayment', [1, 'p1', { date: '2026-03-05', amount: '10' }]], ['InvoiceService', 'removePayment', [1, 'p1']], ['InvoiceService', 'dismissSyncCheck', [1]],
    ['ProductionUnitService', 'list', []], ['ProductionUnitService', 'add', ['weeks']], ['ProductionUnitService', 'rename', [1, 'working days']], ['ProductionUnitService', 'remove', [1]],
    ['MaterialUnitService', 'list', []], ['MaterialUnitService', 'add', ['pair']], ['MaterialUnitService', 'rename', [1, 'metre']], ['MaterialUnitService', 'remove', [1]],
    ['SettingsService', 'load', []], ['SettingsService', 'update', [{ businessName: 'X' }]], ['DashboardService', 'load', []], ['DashboardService', 'jobBoard', []], ['FinanceService', 'sales', ['2026-03-01', '2026-03-31']],
    ['UpdateService', 'status', []], ['UpdateService', 'checkNow', []], ['UpdateService', 'install', []], ['UpdateService', 'setEnabled', [true]],
    ['WhatsNewService', 'pending', []], ['WhatsNewService', 'acknowledge', []],
    ['SyncService', 'status', []], ['SyncService', 'startGroup', []], ['SyncService', 'join', ['k7qm 3xrd 9pwa', false]], ['SyncService', 'join', ['K7QM-3XRD-9PWA', true]],   // #384
    ['SyncService', 'setOn', [true]], ['SyncService', 'leave', []], ['SyncService', 'syncNow', []], ['SyncService', 'replacedEdits', []], ['SyncService', 'markReplacedEdit', [3, true]], ['SyncService', 'markReplacedEdit', [3]], ['SyncService', 'clearReplacedNote', []],
    ['RecordLockService', 'acquire', ['customer', 7]], ['RecordLockService', 'renew', ['quote', 12]], ['RecordLockService', 'release', ['production_unit', 3]],   // #546
    ['DiagnosticsService', 'recent', [{ level: 'ERROR', search: 'x', limit: 200 }]], ['DiagnosticsService', 'recent', []], ['DiagnosticsService', 'summary', []], ['DiagnosticsService', 'storage', []], ['DiagnosticsService', 'clear', []],
    ['DiagnosticsService', 'recordEvent', [{ type: 'nav', name: 'quotes' }]],
  ];
  it.each(ok)('%s.%s %j passes', (s, m, args) => { expect(() => checkArgs(s, m, args)).not.toThrow(); });
  it('covers every allowlisted method at least once', () => {
    expect(new Set(ok.map(([s, m]) => `${s}.${m}`))).toEqual(new Set(all));
  });
});

describe('R4 a refused call never runs the service', () => {
  it('through the router', async () => {
    const app = memoryApp(); app.customerService.create(customerInput());
    const router = new IpcRouter(app.ipcServices, IPC_ALLOWLIST, new Logger(null));
    expect(await router.dispatch('CustomerService', 'search', [{ not: 'text' }])).toEqual({ ok: false, message: 'Bad request.' });
    expect(await router.dispatch('QuoteService', 'search', ['x', 'DRAFT', 'extra'])).toEqual({ ok: false, message: 'Bad request.' });
    expect(await router.dispatch('CustomerService', 'search', ['Thandi'])).toMatchObject({ ok: true });
  });
});
