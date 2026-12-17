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
}

export interface Customer {
  id: number; name: string; companyName: string; phone: string; email: string;
  billingAddress: string; shippingAddress: string; active: boolean;
  createdDate: string; updatedDate: string;
}
export type CustomerInput = Omit<Customer, 'id' | 'createdDate' | 'updatedDate' | 'active'> & { active?: boolean };

export interface Product {
  id: number; name: string; description: string; defaultUnitPrice: string; unitLabel: string;
  defaultProductionValue: string; defaultProductionUnit: string; active: boolean;
}
export type ProductInput = Omit<Product, 'id' | 'active'> & { active?: boolean };

export interface Material {
  id: number; name: string; description: string; unitOfMeasure: string; currentUnitCost: string; active: boolean;
}
export type MaterialInput = Omit<Material, 'id' | 'active'> & { active?: boolean };

export interface ProductMaterial { id: number; productId: number; materialId: number; quantityRequired: string; materialName?: string; unitOfMeasure?: string }

/** Frozen copy of the customer taken when a document is issued (spec §3.2). */
export interface CustomerSnapshot {
  name: string; companyName: string; phone: string; email: string; billingAddress: string; shippingAddress: string;
}

export interface DocumentItem {
  id: number; position: number; productId: number | null;
  productNameSnapshot: string; descriptionSnapshot: string; unitLabelSnapshot: string;
  quantity: string; unitPrice: string; lineTotal: string;
}
export interface ItemInput {
  productId?: number | null; name?: string; description?: string; unitLabel?: string; quantity: string; unitPrice?: string;
}

export type QuoteStatus = 'DRAFT' | 'ISSUED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'IN_PRODUCTION' | 'COMPLETED' | 'INVOICED';
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PAID' | 'PARTIALLY_PAID' | 'OVERDUE' | 'CANCELLED';

export interface Quote {
  id: number; quoteNumber: string; customerId: number | null; quoteDate: string; expiryDate: string | null;
  status: QuoteStatus; subject: string; productionValue: string; productionUnit: string;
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
  discountType: DiscountType; discountValue?: string;
  notes?: string; terms?: string; items: ItemInput[];
}

export interface Invoice {
  id: number; invoiceNumber: string; sourceQuoteId: number; customerId: number | null;
  invoiceDate: string; dueDate: string; status: InvoiceStatus; paymentTerms: string; subject: string;
  discountType: DiscountType; discountValue: string; discountAmount: string; subtotal: string;
  paymentMade: string; finalTotal: string; balanceDue: string; currencyCode: string; notes: string; terms: string;
  customerSnapshot: CustomerSnapshot; sellerSnapshot: SellerSettings;
  createdAt: string; updatedAt: string; items: DocumentItem[];
}

export interface Totals { subtotal: string; discountAmount: string; finalTotal: string; lineTotals: string[] }
