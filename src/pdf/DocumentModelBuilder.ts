import { MoneyFormatter } from '../domain/MoneyFormatter';
import { customerFolder, invoiceFileName, quoteFileName } from './fileName';
import type { Customer, CustomerSnapshot, DocumentItem, Invoice, Quote, SellerSettings } from '../domain/types';
import type { DocumentViewModel } from './DocumentViewModel';
import { Money } from '../domain/Money';

const lines = (text: string): string[] => text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
const compact = (parts: (string | undefined)[]): string[] => parts.filter((p): p is string => !!p && p.trim() !== '');

/**
 * Turns stored quotes/invoices into a printable view model. Issued documents use their frozen
 * snapshots, so later product, price and business-settings edits never change a PDF (NFR-05). Customer details are the one
 * exception (owner decision, #376): editing a customer refreshes the customer snapshot of all their quotes and invoices.
 * Deliberately has no tax rows, labels or fields (spec §6).
 */
export class DocumentModelBuilder {
  forQuote(q: Quote, liveSeller: SellerSettings, liveCustomer: Customer | null): DocumentViewModel {
    const seller = q.sellerSnapshot ?? liveSeller;
    // A draft has no snapshot yet: it shows the live customer, with the delivery method chosen on the quote itself (ticket #234).
    const customer: CustomerSnapshot | null = q.customerSnapshot ?? (liveCustomer ? { ...liveCustomer, deliveryMethod: q.deliveryMethod } : null);
    const draft = q.status === 'DRAFT'; // a draft's untouched notes and terms show the current defaults (#396)
    const fmt = new MoneyFormatter(q.currencyCode);
    const production = [q.productionValue, q.productionUnit].filter(Boolean).join(' ');
    return {
      kind: 'QUOTE', title: 'QUOTE', fileName: quoteFileName(customer?.name, q.quoteNumber), folderName: customerFolder(customer?.name), logoPath: seller.logoPath,
      sellerLines: this.sellerLines(seller),
      meta: compact2([['Quote #', q.quoteNumber], ['Quote Date', q.quoteDate], q.expiryDate ? ['Expiry Date', q.expiryDate] : null, seller.salesPerson ? ['Sales Person', seller.salesPerson] : null]),
      ...this.parties(customer, seller),
      subject: q.subject,
      highlight: production ? { label: 'Expected production time', value: production, ...(q.promisedDate ? { note: `Promised completion date: ${q.promisedDate}` } : {}) } : null,
      items: this.items(q.items, fmt),
      totals: this.totals(q.subtotal, q.discountAmount, q.discountType, q.discountValue, q.finalTotal, fmt),
      sections: compact3([
        ['Notes', draft ? q.notes || seller.defaultNotes : q.notes], ['Terms & Conditions', draft ? q.terms || seller.defaultTerms : q.terms], ['Deposit', seller.defaultDepositText],
      ]),
    };
  }

  forInvoice(inv: Invoice): DocumentViewModel {
    const seller = inv.sellerSnapshot;
    const fmt = new MoneyFormatter(inv.currencyCode);
    const totals = this.totals(inv.subtotal, inv.discountAmount, inv.discountType, inv.discountValue, inv.finalTotal, fmt);
    if (Money.of(inv.paymentMade).gt(Money.zero())) totals.push({ label: 'Payment Made', value: `(-) ${fmt.format(inv.paymentMade)}` });
    const cancelled = inv.status === 'CANCELLED';   // #317: a cancelled invoice has a stored balance of R0.00 (#305), which would read as settled, so no Balance Due line prints
    if (!cancelled) totals.push({ label: 'Balance Due', value: fmt.format(inv.balanceDue), strong: true });
    return {
      kind: 'INVOICE', title: cancelled ? 'CANCELLED INVOICE' : 'INVOICE', fileName: invoiceFileName(inv.customerSnapshot?.name, inv.invoiceNumber), folderName: customerFolder(inv.customerSnapshot?.name), logoPath: seller.logoPath,
      sellerLines: this.sellerLines(seller),
      meta: compact2([['Invoice #', inv.invoiceNumber], ['Invoice Date', inv.invoiceDate], ['Terms', inv.paymentTerms], ['Due Date', inv.dueDate], seller.salesPerson ? ['Sales Person', seller.salesPerson] : null]),
      ...this.parties(inv.customerSnapshot, seller),
      subject: inv.subject, highlight: null,
      items: this.items(inv.items, fmt),
      totals,
      sections: compact3([['Notes', inv.notes], ['Terms & Conditions', inv.terms], ['Banking Details', this.bankingText(seller)]]),
    };
  }

  private sellerLines(s: SellerSettings): string[] {
    return compact([s.businessName, s.contactName, ...this.addressLines(s), s.phone, s.email]);
  }

  /**
   * The seller's address as printed lines: street, suburb, city, then "Province Postal code".
   * While the structured fields are all empty (including on documents issued before ticket #238) the old free-text address prints instead.
   * @param s the seller details
   * @returns the address lines
   */
  private addressLines(s: SellerSettings): string[] { return this.address(s, 'address', s.address); }

  /**
   * A structured address as printed lines: street, suburb, city, then "Province Postal code". While all five fields are empty
   * (including on documents issued before tickets #238 and #253) the old free text prints instead.
   * @param o an object holding the fields (the seller details or a customer copy)
   * @param prefix "address", "billing" or "shipping"
   * @param old the old free-text address
   * @returns the address lines
   */
  private address(o: object, prefix: string, old: string): string[] {
    const f = (part: string) => String((o as Record<string, unknown>)[prefix + part] ?? '').trim();
    const structured = compact([f('Street'), f('Suburb'), f('City'), [f('Province'), f('PostalCode')].filter(Boolean).join(' ')]);
    return structured.length ? structured : lines(old);
  }

  /**
   * The seller's banking details as printed text, one labelled line per filled field.
   * While the structured fields are all empty (including on documents issued before ticket #238) the old free-text details print instead.
   * @param s the seller details
   * @returns the banking text, or an empty string
   */
  private bankingText(s: SellerSettings): string {
    const rows: [string, string | undefined][] = [['Bank', s.bankName], ['Account owner', s.bankAccountOwner], ['Account number', s.bankAccountNumber], ['Account type', s.bankAccountType], ['Branch code', s.bankBranchCode]];
    const structured = rows.filter(([, v]) => !!v && v.trim() !== '').map(([k, v]) => `${k}: ${v}`);
    return structured.length ? structured.join('\n') : s.bankingDetails;
  }

  /**
   * Builds the Bill To block and the delivery block.
   * Collection prints the collection address; Courier prints the customer's shipping address; a document issued before ticket #234 has no method and prints as it always did.
   * @param c the customer (frozen copy for issued documents)
   * @param seller the seller details (frozen copy for issued documents), which hold the collection address
   * @returns the Bill To lines, the delivery lines (or null) and the delivery heading
   */
  private parties(c: CustomerSnapshot | null, seller: SellerSettings): { billTo: string[]; shipTo: string[] | null; shipLabel: string } {
    if (!c) return { billTo: [], shipTo: null, shipLabel: 'Ship To' };
    const billTo = compact([c.name, c.companyName, ...this.address(c, 'billing', c.billingAddress), c.phone, c.email]);
    if (c.deliveryMethod === 'COLLECTION') {
      const address = lines(seller.collectionAddress ?? '');
      return { billTo, shipTo: address.length ? address : null, shipLabel: 'Collection' };
    }
    const ship = this.address(c, 'shipping', c.shippingAddress);
    return { billTo, shipTo: ship.length ? compact([c.name, ...ship]) : null, shipLabel: 'Ship To' };
  }

  private items(items: DocumentItem[], fmt: MoneyFormatter): DocumentViewModel['items'] {
    return items.map((it, i) => ({
      no: String(i + 1), text: it.productNameSnapshot, detail: it.descriptionSnapshot,
      qty: `${it.quantity}${it.unitLabelSnapshot ? ' ' + it.unitLabelSnapshot : ''}`, rate: fmt.format(it.unitPrice), amount: fmt.format(it.lineTotal),
    }));
  }

  private totals(sub: string, discAmt: string, type: string, value: string, total: string, fmt: MoneyFormatter): DocumentViewModel['totals'] {
    const rows: DocumentViewModel['totals'] = [{ label: 'Sub Total', value: fmt.format(sub) }];
    if (Money.of(discAmt).gt(Money.zero())) {
      const label = type === 'PERCENT' ? `Discount (${Money.of(value).toString().replace(/\.00$/, '')}%)` : 'Discount';
      rows.push({ label, value: `(-) ${fmt.format(discAmt)}` });
    }
    rows.push({ label: 'Total', value: fmt.format(total), strong: true });
    return rows;
  }
}

function compact2(rows: ([string, string] | null)[]): [string, string][] { return rows.filter((r): r is [string, string] => !!r && r[1] !== ''); }
function compact3(rows: [string, string][]): { heading: string; text: string }[] {
  return rows.filter(([, t]) => t && t.trim()).map(([heading, text]) => ({ heading, text: text.trim() }));
}
