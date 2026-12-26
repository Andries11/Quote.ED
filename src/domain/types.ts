// Plain data shapes shared by repositories, services, PDFs and IPC.
// Money and quantity fields are decimal STRINGS (never floats). There is deliberately no VAT/tax field anywhere (spec §3.1).

export type DiscountType = 'NONE' | 'FIXED' | 'PERCENT';

export interface SellerSettings {
  businessName: string; contactName: string; phone: string; email: string; address: string;
  logoPath: string; salesPerson: string; bankingDetails: string;
  defaultTerms: string; defaultNotes: string;
  currencyCode: string;
  defaultExpiryDays: number;
  defaultPaymentTerms: string;
  defaultDepositText: string;
  /** Where customers collect their orders; printed on quotes and invoices marked Collection (ticket #234). */
  collectionAddress: string;
  /** Structured business address (ticket #238). While all five are empty the old free-text `address` prints instead. */
  addressStreet: string; addressSuburb: string; addressCity: string; addressProvince: string; addressPostalCode: string;
  /** Structured banking details (ticket #238). While all five are empty the old free-text `bankingDetails` prints instead. */
  bankName: string; bankAccountOwner: string; bankAccountNumber: string; bankAccountType: string; bankBranchCode: string;
}

/** The nine South African provinces, the only values the province field accepts (ticket #238). */
export const PROVINCES = ['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape'] as const;
/** The bank account types the account type field accepts (ticket #238). */
export const ACCOUNT_TYPES = ['Savings', 'Cheque / Current', 'Transmission'] as const;

/** How the order reaches the customer: they collect it, or it is sent by courier to the shipping address (ticket #234). */
export type DeliveryMethod = 'COLLECTION' | 'COURIER';

export interface Customer {
  id: number; name: string; companyName: string; phone: string; email: string;
  billingAddress: string; shippingAddress: string; deliveryMethod: DeliveryMethod; active: boolean;
  createdDate: string; updatedDate: string;
}
export interface Customer extends CustomerAddress {}
/** A customer in a duplicate group (#483): with how many quotes and invoices they have, to help choose which one to keep. */
export type DuplicateCustomer = Customer & { quoteCount: number; invoiceCount: number };
/** Customers that are the same person: the same cell and email (#483). The oldest customer is first. */
export interface DuplicateGroup { customers: DuplicateCustomer[] }
export type CustomerInput = Omit<Customer, 'id' | 'createdDate' | 'updatedDate' | 'active' | 'deliveryMethod' | keyof CustomerAddress> & Partial<CustomerAddress> & { active?: boolean; deliveryMethod?: DeliveryMethod | string };

export interface Product {
  id: number; name: string; description: string; defaultUnitPrice: string; unitLabel: string;
  /** What one unit costs the merchant, typed. Empty = not set. Private: never printed (ticket #255). */
  defaultUnitCost: string;
  defaultProductionValue: string; defaultProductionUnit: string; active: boolean;
}
/** `profit` is typed with the cost; the price is then cost + profit (ticket #255). */
export type ProductInput = Omit<Product, 'id' | 'active' | 'defaultUnitCost'> & { active?: boolean; defaultUnitCost?: string; profit?: string };

export interface Material {
  id: number; name: string; description: string; unitOfMeasure: string; currentUnitCost: string; active: boolean;
}
export type MaterialInput = Omit<Material, 'id' | 'active'> & { active?: boolean };

export interface ProductMaterial { id: number; productId: number; materialId: number; quantityRequired: string; materialName?: string; unitOfMeasure?: string }

/** Frozen copy of the customer taken when a document is issued (spec §3.2). */
/** The five parts of a structured address (tickets #238 and #253). A field's name is a prefix plus one of these, e.g. billingStreet or addressPostalCode. */
export const ADDRESS_PARTS = ['Street', 'Suburb', 'City', 'Province', 'PostalCode'] as const;
/** The five address fields for a prefix, e.g. AddressFields<'billing'> has billingStreet ... billingPostalCode. */
export type AddressFields<P extends string> = { [K in (typeof ADDRESS_PARTS)[number] as `${P}${K}`]: string };
/** The billing and shipping address fields of a customer (ticket #253). */
export type CustomerAddress = AddressFields<'billing'> & AddressFields<'shipping'>;

export interface CustomerSnapshot extends Partial<CustomerAddress> {
  name: string; companyName: string; phone: string; email: string; billingAddress: string; shippingAddress: string;
  /** Missing on documents issued before ticket #234: those print as they always did (Ship To when there is an address). */
  deliveryMethod?: DeliveryMethod;
}

export interface DocumentItem {
  id: number; position: number; productId: number | null;
  productNameSnapshot: string; descriptionSnapshot: string; unitLabelSnapshot: string;
  quantity: string; unitPrice: string; lineTotal: string;
  /** The merchant's own production time for this line (quote lines only). NEVER printed on a document or shown to the customer (ticket #241). */
  productionValue?: string; productionUnit?: string;
  /** What one unit cost the merchant when the quote was made (frozen). Empty = not recorded. NEVER printed (ticket #255). */
  unitCost?: string;
}
/** What a new quote promises the customer: 14 days (2 weeks). The merchant may change it per quote (ticket #241). */
export const DEFAULT_QUOTE_PRODUCTION = { value: '14', unit: 'days' } as const;
export interface ItemInput {
  productId?: number | null; name?: string; description?: string; unitLabel?: string; quantity: string; unitPrice?: string; productionValue?: string; productionUnit?: string;
}

export type QuoteStatus = 'DRAFT' | 'ISSUED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'IN_PRODUCTION' | 'COMPLETED' | 'INVOICED';
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PAID' | 'PARTIALLY_PAID' | 'OVERDUE' | 'CANCELLED';

export interface Quote {
  id: number; quoteNumber: string; customerId: number | null; quoteDate: string; expiryDate: string | null;
  status: QuoteStatus; subject: string; productionValue: string; productionUnit: string;
  deliveryMethod: DeliveryMethod;
  /** The day the job was moved to In production (ticket #199); null until then, and for jobs started before this was recorded. */
  startedAt: string | null;
  /** The day promised to the customer: the start day plus the promised time on the quote (ticket #248). null until production starts or if it cannot be worked out. */
  promisedDate: string | null;
  discountType: DiscountType; discountValue: string; discountAmount: string; subtotal: string; finalTotal: string;
  currencyCode: string; notes: string; terms: string;
  customerSnapshot: CustomerSnapshot | null; sellerSnapshot: SellerSettings | null;
  createdAt: string; updatedAt: string; items: DocumentItem[];
}
export interface QuoteInput {
  customerId: number | null; quoteDate: string; expiryDate?: string | null; subject?: string;
  productionValue?: string; productionUnit?: string;
  /** Left out = the customer's default. */
  deliveryMethod?: DeliveryMethod | string;
  discountType: DiscountType; discountValue?: string;
  notes?: string; terms?: string; items: ItemInput[];
}

/** One payment on an invoice (ticket #178). */
export interface Payment { id: string; date: string; amount: string; method: string; note: string }

export interface Invoice {
  id: number; invoiceNumber: string; sourceQuoteId: number; customerId: number | null;
  invoiceDate: string; dueDate: string; status: InvoiceStatus; paymentTerms: string; subject: string;
  discountType: DiscountType; discountValue: string; discountAmount: string; subtotal: string;
  paymentMade: string; finalTotal: string; balanceDue: string; currencyCode: string; notes: string; terms: string;
  customerSnapshot: CustomerSnapshot; sellerSnapshot: SellerSettings;
  createdAt: string; updatedAt: string; items: DocumentItem[];
  /** Set on this PC when sync replaced a higher amount paid with a lower one (#513); null or left out when nothing needs checking. */
  syncCheck?: SyncCheck | null;
  /** The payments one by one (#178); empty on an invoice whose amount paid was entered before this list existed. */
  payments: Payment[];
}

/** Amounts paid when sync replaced one with another on an invoice: what is shown now, and what this PC had before. */
export interface SyncCheck { keptPaid: string; replacedPaid: string }

export interface Totals { subtotal: string; discountAmount: string; finalTotal: string; lineTotals: string[] }
