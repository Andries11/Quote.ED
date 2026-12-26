import { ValidationError } from '../domain/errors';

const MAX_ARGS = 8;
const MAX_TEXT = 100_000;
const MAX_DEPTH = 6;
const MAX_KEY = 200;         // one object key (#284): keys count against the total too
const MAX_TOTAL = 300_000;   // the size of one call (#269): every character of text and keys, plus 1 per value (#301); a single text may be up to MAX_TEXT, but 8 may not

/** What one argument position accepts. `opt*` kinds also accept undefined or null. */
type Kind = 'id' | 'text' | 'optText' | 'searchText' | 'optFlag' | 'object' | 'optObject' | 'list' | 'any';
const TEXT_MAX = 200;      // search boxes
const STATUS_MAX = 40;     // status names and payment amounts
const LIST_MAX = 200;

/**
 * The argument rule of EVERY allowlisted method, reviewed one by one (ticket #120). Position n of the call must satisfy kind n; extra arguments are refused.
 * Limits: search text (kind `searchText`) 200 characters (TEXT_MAX), status names and amounts 40 (STATUS_MAX). A new allowlisted method must be added here
 * (tests/ipcArgRules.test.ts fails otherwise). This table is also the allowlist: ipcAllowlist.ts is derived from it (#450). Services still validate their own business rules.
 */
export const ARG_RULES: Readonly<Record<string, readonly Kind[]>> = {
  'SettingsService.load': [], 'SettingsService.update': ['object'],
  'CustomerService.search': ['searchText', 'optFlag'], 'CustomerService.get': ['id'], 'CustomerService.create': ['object'], 'CustomerService.update': ['id', 'object'],
  'CustomerService.deactivate': ['id'], 'CustomerService.reactivate': ['id'], 'CustomerService.history': ['id'],
  'CustomerService.duplicateGroups': [], 'CustomerService.merge': ['id', 'list'],
  'ProductService.search': ['searchText', 'optFlag'], 'ProductService.create': ['object'], 'ProductService.update': ['id', 'object'],
  'ProductService.deactivate': ['id'], 'ProductService.reactivate': ['id'], 'ProductService.getMaterials': ['id'], 'ProductService.setMaterials': ['id', 'list'],
  'MaterialService.search': ['searchText', 'optFlag'], 'MaterialService.create': ['object'], 'MaterialService.update': ['id', 'object'],
  'MaterialService.deactivate': ['id'], 'MaterialService.reactivate': ['id'],
  'ProductionUnitService.list': [], 'ProductionUnitService.add': ['text'], 'ProductionUnitService.rename': ['id', 'text'], 'ProductionUnitService.remove': ['id'],
  'MaterialUnitService.list': [], 'MaterialUnitService.add': ['text'], 'MaterialUnitService.rename': ['id', 'text'], 'MaterialUnitService.remove': ['id'],
  'QuoteService.calculate': ['object'], 'QuoteService.createDraft': ['object'], 'QuoteService.updateDraft': ['id', 'object'], 'QuoteService.amendInProduction': ['id', 'object'], 'QuoteService.issue': ['id'],
  'QuoteService.changeStatus': ['id', 'text'], 'QuoteService.get': ['id'], 'QuoteService.search': ['searchText', 'optText'],
  'InvoiceService.convertFromQuote': ['id'], 'InvoiceService.get': ['id'], 'InvoiceService.search': ['searchText', 'optText'],
  'InvoiceService.changeStatus': ['id', 'text'], 'InvoiceService.recordPayment': ['id', 'text'],
  'InvoiceService.addPayment': ['id', 'object'], 'InvoiceService.editPayment': ['id', 'text', 'object'], 'InvoiceService.removePayment': ['id', 'text'], 'InvoiceService.dismissSyncCheck': ['id'],
  'DashboardService.load': [], 'DashboardService.jobBoard': [],
  'FinanceService.sales': ['optText', 'optText'],
  'UpdateService.status': [], 'UpdateService.checkNow': [], 'UpdateService.install': [], 'UpdateService.setEnabled': ['any'],      // setEnabled validates its own boolean ("Invalid setting.")
  'WhatsNewService.pending': [], 'WhatsNewService.acknowledge': [],
  'SyncService.status': [], 'SyncService.startGroup': [], 'SyncService.join': ['text', 'optFlag'], 'SyncService.setOn': ['any'],   // setOn takes only true as "on"
  'SyncService.leave': [], 'SyncService.syncNow': [],
  'SyncService.replacedEdits': [], 'SyncService.markReplacedEdit': ['id', 'optFlag'], 'SyncService.clearReplacedNote': [],   // #547
  'RecordLockService.acquire': ['text', 'id'], 'RecordLockService.renew': ['text', 'id'], 'RecordLockService.release': ['text', 'id'],
  'DiagnosticsService.recordEvent': ['any'], 'DiagnosticsService.recent': ['optObject'], 'DiagnosticsService.summary': [], 'DiagnosticsService.clear': [], 'DiagnosticsService.storage': [],
};

/**
 * Checks that one value is plain data: text, a finite number, true/false, null, or a plain object/array that is not too deep.
 * @param v the value
 * @param budget what is still allowed in the whole call: every value takes 1 off it (#301), and text and keys their length (#269, #284)
 * @param depth how deep we are (callers leave this out)
 * @returns true when the value is acceptable
 */
function plain(v: unknown, budget: { left: number }, depth = 0): boolean {
  if (--budget.left < 0) return false;   // every value counts, so a huge array of numbers is refused and the walk stops early (#301)
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') { budget.left -= v.length; return v.length <= MAX_TEXT && budget.left >= 0; }
  if (v === undefined) return true;
  if (typeof v !== 'object' || depth >= MAX_DEPTH) return false;
  if (Array.isArray(v)) return v.every(x => plain(x, budget, depth + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.entries(v as Record<string, unknown>).every(([k, x]) => { budget.left -= k.length; return k.length <= MAX_KEY && budget.left >= 0 && plain(x, budget, depth + 1); });
}

/**
 * The one rule for a record id, shared by the data calls and the PDF channel.
 * @param v the value sent by the screen
 * @returns true when it is a safe whole number of at least 1
 */
export function isRecordId(v: unknown): v is number { return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1; }

/**
 * Central argument check run by the IPC router before any service method.
 * @param service the service name
 * @param method the method name
 * @param args the arguments sent by the screen
 * @throws ValidationError("Bad request.") when there are too many arguments, a value is not plain data, or an id is not a positive whole number
 */
export function checkArgs(service: string, method: string, args: readonly unknown[]): void {
  const budget = { left: MAX_TOTAL };
  if (args.length > MAX_ARGS || !args.every(a => plain(a, budget))) throw new ValidationError('Bad request.');
  const rule = ARG_RULES[`${service}.${method}`];
  if (!rule) return;                                                       // not allowlisted: the router refuses it anyway
  if (args.length > rule.length) throw new ValidationError('Bad request.');
  rule.forEach((kind, i) => {
    const v = args[i];
    const none = v === undefined || v === null;
    const isObject = typeof v === 'object' && v !== null && !Array.isArray(v);
    const text = (max: number) => typeof v === 'string' && v.length <= max;
    const ok =
      kind === 'any' ? true :
      kind === 'id' ? isRecordId(v) :
      kind === 'text' ? text(STATUS_MAX) :
      kind === 'optText' ? none || text(STATUS_MAX) :
      kind === 'searchText' ? none || text(TEXT_MAX) :
      kind === 'optFlag' ? none || typeof v === 'boolean' :
      kind === 'object' ? isObject :
      kind === 'optObject' ? none || isObject :
      Array.isArray(v) && v.length <= LIST_MAX;
    if (!ok) throw new ValidationError('Bad request.');
  });
}
