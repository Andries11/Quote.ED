import { ValidationError } from '../domain/errors';

const MAX_ARGS = 8;
const MAX_TEXT = 100_000;
const MAX_DEPTH = 6;

/** What one argument position accepts. `opt*` kinds also accept undefined or null. */
type Kind = 'id' | 'text' | 'optText' | 'optFlag' | 'object' | 'optObject' | 'list' | 'any';
const TEXT_MAX = 200;      // search boxes
const STATUS_MAX = 40;     // status names and payment amounts
const LIST_MAX = 200;

/**
 * The argument rule of EVERY allowlisted method, reviewed one by one (ticket #120). Position n of the call must satisfy kind n; extra arguments are refused.
 * Limits: search text 200 characters (TEXT_MAX), status names and amounts 40 (STATUS_MAX). A new allowlisted method must be added here
 * (tests/ipcArgRules.test.ts fails otherwise). Services still validate their own business rules.
 */
export const ARG_RULES: Readonly<Record<string, readonly Kind[]>> = {
  'SettingsService.load': [], 'SettingsService.update': ['object'],
  'CustomerService.search': ['optText', 'optFlag'], 'CustomerService.create': ['object'], 'CustomerService.update': ['id', 'object'],
  'CustomerService.deactivate': ['id'], 'CustomerService.reactivate': ['id'], 'CustomerService.history': ['id'],
  'ProductService.search': ['optText', 'optFlag'], 'ProductService.create': ['object'], 'ProductService.update': ['id', 'object'],
  'ProductService.deactivate': ['id'], 'ProductService.reactivate': ['id'], 'ProductService.getMaterials': ['id'], 'ProductService.setMaterials': ['id', 'list'],
  'MaterialService.search': ['optText', 'optFlag'], 'MaterialService.create': ['object'], 'MaterialService.update': ['id', 'object'],
  'MaterialService.deactivate': ['id'], 'MaterialService.reactivate': ['id'],
  'ProductionUnitService.list': [], 'ProductionUnitService.add': ['text'], 'ProductionUnitService.rename': ['id', 'text'], 'ProductionUnitService.remove': ['id'],
  'QuoteService.calculate': ['object'], 'QuoteService.createDraft': ['object'], 'QuoteService.updateDraft': ['id', 'object'], 'QuoteService.issue': ['id'],
  'QuoteService.changeStatus': ['id', 'text'], 'QuoteService.get': ['id'], 'QuoteService.search': ['optText', 'optText'],
  'InvoiceService.convertFromQuote': ['id'], 'InvoiceService.get': ['id'], 'InvoiceService.search': ['optText', 'optText'],
  'InvoiceService.changeStatus': ['id', 'text'], 'InvoiceService.recordPayment': ['id', 'text'],
  'DashboardService.load': [],
  'FinanceService.sales': ['optText', 'optText'],
  'UpdateService.status': [], 'UpdateService.checkNow': [], 'UpdateService.setEnabled': ['any'],      // setEnabled validates its own boolean ("Invalid setting.")
  'WhatsNewService.pending': [], 'WhatsNewService.acknowledge': [],
  'DiagnosticsService.recordEvent': ['any'], 'DiagnosticsService.recent': ['optObject'], 'DiagnosticsService.summary': [], 'DiagnosticsService.clear': [], 'DiagnosticsService.storage': [],
};

/** Record-id positions derived from the rules (kept for the older tests). */
export const ID_ARGS: Readonly<Record<string, readonly number[]>> = Object.fromEntries(
  Object.entries(ARG_RULES).filter(([, k]) => k.includes('id')).map(([key, k]) => [key, k.flatMap((x, i) => (x === 'id' ? [i] : []))]));

/**
 * Checks that one value is plain data: text, a finite number, true/false, null, or a plain object/array that is not too deep.
 * @param v the value
 * @param depth how deep we are (callers leave this out)
 * @returns true when the value is acceptable
 */
function plain(v: unknown, depth = 0): boolean {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return v.length <= MAX_TEXT;
  if (v === undefined) return true;
  if (typeof v !== 'object' || depth >= MAX_DEPTH) return false;
  if (Array.isArray(v)) return v.every(x => plain(x, depth + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(v as Record<string, unknown>).every(x => plain(x, depth + 1));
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
  if (args.length > MAX_ARGS || !args.every(a => plain(a))) throw new ValidationError('Bad request.');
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
      kind === 'optText' ? none || text(method === 'search' && i === 0 ? TEXT_MAX : STATUS_MAX) :
      kind === 'optFlag' ? none || typeof v === 'boolean' :
      kind === 'object' ? isObject :
      kind === 'optObject' ? none || isObject :
      Array.isArray(v) && v.length <= LIST_MAX;
    if (!ok) throw new ValidationError('Bad request.');
  });
}
