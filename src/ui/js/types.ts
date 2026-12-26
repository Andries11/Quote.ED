// UI-side view of the data returned by the services. Money/quantities are decimal strings.
export type DiscountType = 'NONE' | 'FIXED' | 'PERCENT';
export interface Settings {
  businessName: string; contactName: string; phone: string; email: string; address: string; logoPath: string; salesPerson: string;
  bankingDetails: string; defaultTerms: string; defaultNotes: string; currencyCode: string; defaultExpiryDays: number;
  defaultPaymentTerms: string; defaultDepositText: string; collectionAddress: string;
  addressStreet: string; addressSuburb: string; addressCity: string; addressProvince: string; addressPostalCode: string;
  bankName: string; bankAccountOwner: string; bankAccountNumber: string; bankAccountType: string; bankBranchCode: string;
}
export interface Customer extends Record<`${'billing' | 'shipping'}${'Street' | 'Suburb' | 'City' | 'Province' | 'PostalCode'}`, string> { id: number; name: string; companyName: string; phone: string; email: string; billingAddress: string; shippingAddress: string; deliveryMethod: 'COLLECTION' | 'COURIER'; active: boolean }
/** A customer in a duplicate group (#483), with how many quotes and invoices they have. */
export type DuplicateCustomer = Customer & { quoteCount: number; invoiceCount: number };
/** Customers with the same cell and email (#483): the same person. */
export interface DuplicateGroup { customers: DuplicateCustomer[] }
export interface Product { id: number; name: string; description: string; defaultUnitPrice: string; defaultUnitCost: string; profit?: string; unitLabel: string; defaultProductionValue: string; defaultProductionUnit: string; active: boolean }
/** One line of the sales history (ticket #255). cost and profit are '' when a line of the sale has no recorded cost. */
export interface SaleItem { invoiceId: number; invoiceNumber: string; date: string; customer: string; status: string; sales: string; cost: string; profit: string; complete: boolean }
export interface SalesReport { rows: SaleItem[]; totals: { sales: string; cost: string; profit: string; count: number; missingCost: number } }
export interface Material { id: number; name: string; description: string; unitOfMeasure: string; currentUnitCost: string; active: boolean }
export interface ProductMaterial { materialId: number; quantityRequired: string; materialName?: string; unitOfMeasure?: string }
export interface DocItem { productId: number | null; productNameSnapshot: string; descriptionSnapshot: string; unitLabelSnapshot: string; quantity: string; unitPrice: string; lineTotal: string; productionValue?: string; productionUnit?: string }
export interface Quote {
  id: number; quoteNumber: string; customerId: number | null; quoteDate: string; expiryDate: string | null; status: string; subject: string;
  productionValue: string; productionUnit: string; deliveryMethod: 'COLLECTION' | 'COURIER'; startedAt: string | null; promisedDate: string | null; discountType: DiscountType; discountValue: string; discountAmount: string;
  subtotal: string; finalTotal: string; currencyCode: string; notes: string; terms: string; customerSnapshot: { name: string; companyName: string } | null; items: DocItem[];
}
/** One payment on an invoice (#178). */
export interface Payment { id: string; date: string; amount: string; method: string; note: string }
/** What the user types for a payment. */
export interface PaymentInput { date: string; amount: string; method: string; note: string }
export interface Invoice {
  id: number; invoiceNumber: string; sourceQuoteId: number; invoiceDate: string; dueDate: string; status: string; paymentTerms: string; subject: string;
  discountAmount: string; subtotal: string; paymentMade: string; finalTotal: string; balanceDue: string; currencyCode: string;
  customerSnapshot: { name: string; companyName: string }; items: DocItem[];
  /** Set when sync replaced a higher amount paid with a lower one on this PC (#513). */
  syncCheck?: { keptPaid: string; replacedPaid: string } | null;
  /** The payments one by one; empty on an invoice whose amount paid was entered before the list existed (#178). */
  payments: Payment[];
}
export interface Totals { subtotal: string; discountAmount: string; finalTotal: string; lineTotals: string[] }
/** What the Job cards board shows: the open jobs, the newest finished jobs, how many finished jobs there are, and the invoices of the finished ones shown. */
export interface JobBoard { open: Quote[]; done: Quote[]; doneTotal: number; invoices: Invoice[] }
export interface Dashboard { quoteCounts: Record<string, number>; invoiceCounts: Record<string, number>; recentQuotes: Quote[]; recentInvoices: Invoice[] }
export interface UpdateStatus { state: string; enabled: boolean; currentVersion: string; availableVersion: string | null; progressPercent: number | null; message: string }
/** What the Sync section shows (#384). `received` counts records copied in from other PCs since the app started. */
export interface SyncStatus {
  setUp: boolean; on: boolean; code: string | null; pcName: string; letter: string; received: number; problems: string[]; error: string | null;
  peers: { name: string; online: boolean; lastSync: string | null; problem: string | null }[];
  restored: boolean;   // a restored backup switched sync off here (#415)
  settingsLocked: boolean;   // this PC joined a group: business settings come from the main PC and are read-only (#458)
  starter: boolean;   // this PC started the group: after it leaves no PC can join (#433)
}
/** What Join found; `confirm` asks first because this PC's own data would be backed up and replaced; `starter-away`: the PC where sync was started was not heard (#416). */
/** The answer to opening a record to edit (#546): granted (with a note when other PCs could not be asked), or busy with the name of the PC editing it. */
export type LockAnswer = { status: 'granted'; note: string | null } | { status: 'busy'; holder: string };

export type SyncJoinAnswer =
  | { outcome: 'bad-code' } | { outcome: 'not-found' } | { outcome: 'starter-away' } | { outcome: 'other-version'; peer: string; app: string }
  | { outcome: 'confirm'; peer: string; here: Record<string, number>; there: Record<string, number> }
  | { outcome: 'joined'; backup: string | null };
/** One field that differed in a replaced edit (#547). */
export interface LostField { name: string; lost: string; kept: string }
/** An edit that sync replaced because another PC changed the same record (#547). */
export interface ReplacedEdit { id: number; label: string; replacedAt: string; byPc: string; fields: LostField[]; note: string; dealtWith: boolean }
export interface ReplacedEditList { entries: ReplacedEdit[]; dropped: number }
export interface ChangelogEntry { version: string; date: string; changes: string[] }
export interface WhatsNew { fromVersion: string | null; toVersion: string; entries: ChangelogEntry[] }

/** One row of the diagnostics viewer (already free of personal data). */
export interface LogRow { t: string; level: string; message: string; detail: string }
/** Disk use shown on the Diagnostics screen (sizes and plain warnings only). */
export interface StorageSummary { databaseBytes: number; logsBytes: number; backupsBytes: number | null; warnings: string[] }
export interface LogSummary { files: number; bytes: number; errors: number; lastErrorAt: string | null }

/** One entry of the master list of production units, managed in Settings. */
export interface ProductionUnit { id: number; name: string }
/** One entry of the master list of material units (each, meter, pair), managed in Settings. */
export interface MaterialUnit { id: number; name: string }
