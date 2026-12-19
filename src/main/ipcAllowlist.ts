/**
 * The ONLY service methods the renderer may call (issue #8). Anything else, even a real public method, is refused.
 * To expose a new operation to the UI, add it here deliberately. tests/ipcSecurity.test.ts checks that every call
 * made by src/ui/js/core/Services.ts is listed and that no stale entries remain.
 */
export const IPC_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  SettingsService: ['load', 'update'],
  CustomerService: ['search', 'get', 'create', 'update', 'deactivate', 'reactivate', 'history'],
  ProductService: ['search', 'create', 'update', 'deactivate', 'reactivate', 'getMaterials', 'setMaterials'],
  MaterialService: ['search', 'create', 'update', 'deactivate', 'reactivate'],
  ProductionUnitService: ['list', 'add', 'rename', 'remove'],
  MaterialUnitService: ['list', 'add', 'rename', 'remove'],
  QuoteService: ['calculate', 'createDraft', 'updateDraft', 'amendInProduction', 'issue', 'changeStatus', 'get', 'search'],
  InvoiceService: ['convertFromQuote', 'get', 'search', 'changeStatus', 'recordPayment'],
  DashboardService: ['load'],
  FinanceService: ['sales'],
  UpdateService: ['status', 'checkNow', 'setEnabled'],
  WhatsNewService: ['pending', 'acknowledge'],
  SyncService: ['status', 'startGroup', 'join', 'setOn', 'leave', 'syncNow'],
  DiagnosticsService: ['recordEvent', 'recent', 'summary', 'clear', 'storage'],
};
