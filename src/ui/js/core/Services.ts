import { ApiClient } from './ApiClient.js';
import type { LockAnswer, ProductionUnit, MaterialUnit, LogRow, LogSummary, StorageSummary, Customer, Dashboard, DuplicateGroup, Invoice, JobBoard, Material, PaymentInput, Product, ProductMaterial, SalesReport, Quote, ReplacedEditList, Settings, SyncJoinAnswer, SyncStatus, Totals, UpdateStatus, WhatsNew } from '../types.js';

export type QuoteInputDto = {
  customerId: number | null; quoteDate: string; expiryDate: string | null; subject: string; productionValue: string; productionUnit: string; deliveryMethod?: string;
  discountType: string; discountValue: string; notes: string; terms: string;
  items: { productId: number | null; name: string; description: string; unitLabel: string; quantity: string; unitPrice: string; productionValue?: string; productionUnit?: string }[];
};

/** Typed facade over the service names/methods exposed by the main process (spec §10). */
export class Services {
  constructor(readonly api: ApiClient) {}
  private c<T>(s: string, m: string, ...a: unknown[]) { return this.api.call<T>(s, m, ...a); }

  settings = {
    load: () => this.c<Settings>('SettingsService', 'load'),
    update: (s: Settings) => this.c<Settings>('SettingsService', 'update', s),
  };
  customers = {
    search: (q = '', all = false) => this.c<Customer[]>('CustomerService', 'search', q, all),
    get: (id: number) => this.c<Customer>('CustomerService', 'get', id),
    create: (c: Partial<Customer>) => this.c<Customer>('CustomerService', 'create', c),
    update: (id: number, c: Partial<Customer>) => this.c<Customer>('CustomerService', 'update', id, c),
    setActive: (id: number, active: boolean) => this.c<void>('CustomerService', active ? 'reactivate' : 'deactivate', id),
    history: (id: number) => this.c<{ quotes: Quote[]; invoices: Invoice[] }>('CustomerService', 'history', id),
    duplicateGroups: () => this.c<DuplicateGroup[]>('CustomerService', 'duplicateGroups'),
    merge: (keepId: number, mergeIds: number[]) => this.c<Customer>('CustomerService', 'merge', keepId, mergeIds),
  };
  products = {
    search: (q = '', all = false) => this.c<Product[]>('ProductService', 'search', q, all),
    create: (p: Partial<Product>) => this.c<Product>('ProductService', 'create', p),
    update: (id: number, p: Partial<Product>) => this.c<Product>('ProductService', 'update', id, p),
    setActive: (id: number, active: boolean) => this.c<void>('ProductService', active ? 'reactivate' : 'deactivate', id),
    materials: (id: number) => this.c<ProductMaterial[]>('ProductService', 'getMaterials', id),
    setMaterials: (id: number, rows: { materialId: number; quantityRequired: string }[]) => this.c<ProductMaterial[]>('ProductService', 'setMaterials', id, rows),
  };
  materials = {
    search: (q = '', all = false) => this.c<Material[]>('MaterialService', 'search', q, all),
    create: (m: Partial<Material>) => this.c<Material>('MaterialService', 'create', m),
    update: (id: number, m: Partial<Material>) => this.c<Material>('MaterialService', 'update', id, m),
    setActive: (id: number, active: boolean) => this.c<void>('MaterialService', active ? 'reactivate' : 'deactivate', id),
  };
  materialUnits = {
    list: () => this.c<MaterialUnit[]>('MaterialUnitService', 'list'),
    add: (name: string) => this.c<MaterialUnit>('MaterialUnitService', 'add', name),
    rename: (id: number, name: string) => this.c<MaterialUnit>('MaterialUnitService', 'rename', id, name),
    remove: (id: number) => this.c<void>('MaterialUnitService', 'remove', id),
  };
  productionUnits = {
    list: () => this.c<ProductionUnit[]>('ProductionUnitService', 'list'),
    add: (name: string) => this.c<ProductionUnit>('ProductionUnitService', 'add', name),
    rename: (id: number, name: string) => this.c<ProductionUnit>('ProductionUnitService', 'rename', id, name),
    remove: (id: number) => this.c<void>('ProductionUnitService', 'remove', id),
  };
  quotes = {
    calculate: (i: Pick<QuoteInputDto, 'items' | 'discountType' | 'discountValue'>) => this.c<Totals>('QuoteService', 'calculate', i),
    create: (i: QuoteInputDto) => this.c<Quote>('QuoteService', 'createDraft', i),
    update: (id: number, i: QuoteInputDto) => this.c<Quote>('QuoteService', 'updateDraft', id, i),
    amend: (id: number, i: QuoteInputDto) => this.c<Quote>('QuoteService', 'amendInProduction', id, i),
    issue: (id: number) => this.c<Quote>('QuoteService', 'issue', id),
    setStatus: (id: number, s: string) => this.c<Quote>('QuoteService', 'changeStatus', id, s),
    get: (id: number) => this.c<Quote>('QuoteService', 'get', id),
    search: (q = '', status?: string) => this.c<Quote[]>('QuoteService', 'search', q, status || undefined),
  };
  invoices = {
    convert: (quoteId: number) => this.c<Invoice>('InvoiceService', 'convertFromQuote', quoteId),
    get: (id: number) => this.c<Invoice>('InvoiceService', 'get', id),
    search: (q = '', status?: string) => this.c<Invoice[]>('InvoiceService', 'search', q, status || undefined),
    setStatus: (id: number, s: string) => this.c<Invoice>('InvoiceService', 'changeStatus', id, s),
    recordPayment: (id: number, amount: string) => this.c<Invoice>('InvoiceService', 'recordPayment', id, amount),
    addPayment: (id: number, p: PaymentInput) => this.c<Invoice>('InvoiceService', 'addPayment', id, p),
    editPayment: (id: number, paymentId: string, p: PaymentInput) => this.c<Invoice>('InvoiceService', 'editPayment', id, paymentId, p),
    removePayment: (id: number, paymentId: string) => this.c<Invoice>('InvoiceService', 'removePayment', id, paymentId),
    dismissSyncCheck: (id: number) => this.c<Invoice>('InvoiceService', 'dismissSyncCheck', id),
  };
  finance = { sales: (from = '', to = '') => this.c<SalesReport>('FinanceService', 'sales', from, to) };
  dashboard = { load: () => this.c<Dashboard>('DashboardService', 'load'), jobBoard: () => this.c<JobBoard>('DashboardService', 'jobBoard') };
  updates = {
    status: () => this.c<UpdateStatus>('UpdateService', 'status'),
    checkNow: () => this.c<UpdateStatus>('UpdateService', 'checkNow'),
    install: () => this.c<UpdateStatus>('UpdateService', 'install'),
    setEnabled: (enabled: boolean) => this.c<UpdateStatus>('UpdateService', 'setEnabled', enabled),
  };
  diagnostics = {
    recent: (o: { level?: string; search?: string; limit?: number } = {}) => this.c<LogRow[]>('DiagnosticsService', 'recent', o),
    summary: () => this.c<LogSummary>('DiagnosticsService', 'summary'),
    storage: () => this.c<StorageSummary>('DiagnosticsService', 'storage'),
    clear: () => this.c<void>('DiagnosticsService', 'clear'),
  };
  sync = {
    status: () => this.c<SyncStatus>('SyncService', 'status'),
    startGroup: () => this.c<SyncStatus>('SyncService', 'startGroup'),
    join: (code: string, replace: boolean) => this.c<SyncJoinAnswer>('SyncService', 'join', code, replace),
    setOn: (on: boolean) => this.c<SyncStatus>('SyncService', 'setOn', on),
    leave: () => this.c<SyncStatus>('SyncService', 'leave'),
    syncNow: () => this.c<void>('SyncService', 'syncNow'),
    replacedEdits: () => this.c<ReplacedEditList>('SyncService', 'replacedEdits'),
    markReplacedEdit: (id: number, dealtWith: boolean) => this.c<ReplacedEditList>('SyncService', 'markReplacedEdit', id, dealtWith),
    clearReplacedNote: () => this.c<ReplacedEditList>('SyncService', 'clearReplacedNote'),
  };
  locks = {
    acquire: (kind: string, id: number) => this.c<LockAnswer>('RecordLockService', 'acquire', kind, id),
    renew: (kind: string, id: number) => this.c<LockAnswer>('RecordLockService', 'renew', kind, id),
    release: (kind: string, id: number) => this.c<void>('RecordLockService', 'release', kind, id),
  };
  whatsNew = {
    pending: () => this.c<WhatsNew | null>('WhatsNewService', 'pending'),
    acknowledge: () => this.c<void>('WhatsNewService', 'acknowledge'),
  };
}
