// Ticket #450 (architecture review): the IPC allowlist is derived from the argument rules. Requirements:
//   P1  The exposed surface is exactly the reviewed list below (issues #8, #120): adding or removing a renderer-callable method
//       must change THIS list too, so the change is visible in review.
//   P2  The allowlist is a plain own-property table of service -> method names: no prototype names, no duplicates.
//   P3  Methods of one service keep their order and stay grouped under that service.
import { describe, expect, it } from 'vitest';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { ARG_RULES } from '../src/main/ipcArgs';

const REVIEWED: Record<string, string[]> = {
  SettingsService: ['load', 'update'],
  CustomerService: ['search', 'get', 'create', 'update', 'deactivate', 'reactivate', 'history', 'duplicateGroups', 'merge'],
  ProductService: ['search', 'create', 'update', 'deactivate', 'reactivate', 'getMaterials', 'setMaterials'],
  MaterialService: ['search', 'create', 'update', 'deactivate', 'reactivate'],
  ProductionUnitService: ['list', 'add', 'rename', 'remove'],
  MaterialUnitService: ['list', 'add', 'rename', 'remove'],
  QuoteService: ['calculate', 'createDraft', 'updateDraft', 'amendInProduction', 'issue', 'changeStatus', 'get', 'search'],
  InvoiceService: ['convertFromQuote', 'get', 'search', 'changeStatus', 'recordPayment', 'addPayment', 'editPayment', 'removePayment', 'dismissSyncCheck'],
  DashboardService: ['load', 'jobBoard'],
  FinanceService: ['sales'],
  UpdateService: ['status', 'checkNow', 'install', 'setEnabled'],
  WhatsNewService: ['pending', 'acknowledge'],
  SyncService: ['status', 'startGroup', 'join', 'setOn', 'leave', 'syncNow', 'replacedEdits', 'markReplacedEdit', 'clearReplacedNote'],
  RecordLockService: ['acquire', 'renew', 'release'],
  DiagnosticsService: ['recordEvent', 'recent', 'summary', 'clear', 'storage'],
};

describe('P1 the exposed surface is the reviewed list', () => {
  it('is exactly the reviewed services and methods', () => { expect(IPC_ALLOWLIST).toEqual(REVIEWED); });
  it('has one argument rule per method and no other rule', () => {
    const keys = Object.entries(REVIEWED).flatMap(([s, ms]) => ms.map(m => `${s}.${m}`)).sort();
    expect(Object.keys(ARG_RULES).sort()).toEqual(keys);
  });
});

describe('P2 a plain table', () => {
  it('has no prototype names and no duplicates', () => {
    expect(Object.getPrototypeOf(IPC_ALLOWLIST)).toBe(Object.prototype);
    for (const [s, ms] of Object.entries(IPC_ALLOWLIST)) expect(new Set(ms).size, s).toBe(ms.length);
    for (const bad of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(Object.prototype.hasOwnProperty.call(IPC_ALLOWLIST, bad), bad).toBe(false);
      for (const ms of Object.values(IPC_ALLOWLIST)) expect(ms).not.toContain(bad);
    }
  });
});

describe('P3 order and grouping are kept', () => {
  it('lists each service\'s methods in the reviewed order', () => {
    for (const [s, ms] of Object.entries(REVIEWED)) expect([...IPC_ALLOWLIST[s]], s).toEqual(ms);
  });
});
