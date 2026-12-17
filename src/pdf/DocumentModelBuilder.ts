import { MoneyFormatter } from '../domain/MoneyFormatter';
import { customerFolder, invoiceFileName, quoteFileName } from './fileName';
import type { Customer, CustomerSnapshot, DocumentItem, Invoice, Quote, SellerSettings } from '../domain/types';
import type { DocumentViewModel } from './DocumentViewModel';
import { Money } from '../domain/Money';

const lines = (text: string): string[] => text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
const compact = (parts: (string | undefined)[]): string[] => parts.filter((p): p is string => !!p && p.trim() !== '');

/**
 * Turns stored quotes/invoices into a printable view model. Issued documents use their frozen
 * snapshots, so later master-data edits never change a PDF (NFR-05).
 * Deliberately has no tax rows, labels or fields (spec §6).
 */
export class DocumentModelBuilder {
  forQuote(q: Quote, liveSeller: SellerSettings, liveCustomer: Customer | null): DocumentViewModel {
    const seller = q.sellerSnapshot ?? liveSeller;
    const customer: CustomerSnapshot | null = q.customerSnapshot ?? (liveCustomer ? { ...liveCustomer } : null);
    const fmt = new MoneyFormatter(q.currencyCode);
    const production = [q.productionValue, q.productionUnit].filter(Boolean).join(' ');
    return {
      kind: 'QUOTE', title: 'QUOTE', fileName: quoteFileName(customer?.name, q.quoteNumber), folderName: customerFolder(customer?.name), logoPath: seller.logoPath,
      sellerLines: this.sellerLines(seller),
      meta: compact2([['Quote #', q.quoteNumber], ['Quote Date', q.quoteDate], q.expiryDate ? ['Expiry Date', q.expiryDate] : null, seller.salesPerson ? ['Sales Person', seller.salesPerson] : null]),
      ...this.parties(customer),
      subject: q.subject,
      highlight: production ? { label: 'Expected production time', value: production } : null,
      items: this.items(q.items, fmt),
      totals: this.totals(q.subtotal, q.discountAmount, q.discountType, q.discountValue, q.finalTotal, fmt),
      sections: compact3([
        ['Notes', q.notes], ['Terms & Conditions', q.terms], ['Deposit', seller.defaultDepositText],
      ]),
    };
  }

  forInvoice(inv: Invoice): DocumentViewModel {
    const seller = inv.sellerSnapshot;
    const fmt = new MoneyFormatter(inv.currencyCode);
    const totals = this.totals(inv.subtotal, inv.discountAmount, inv.discountType, inv.discountValue, inv.finalTotal, fmt);
    if (Money.of(inv.paymentMade).gt(Money.zero())) totals.push({ label: 'Payment Made', value: `(-) ${fmt.format(inv.paymentMade)}` });
    totals.push({ label: 'Balance Due', value: fmt.format(inv.balanceDue), strong: true });
    return {
      kind: 'INVOICE', title: 'INVOICE', fileName: invoiceFileName(inv.customerSnapshot?.name, inv.invoiceNumber), folderName: customerFolder(inv.customerSnapshot?.name), logoPath: seller.logoPath,
      sellerLines: this.sellerLines(seller),
      meta: compact2([['Invoice #', inv.invoiceNumber], ['Invoice Date', inv.invoiceDate], ['Terms', inv.paymentTerms], ['Due Date', inv.dueDate], seller.salesPerson ? ['Sales Person', seller.salesPerson] : null]),
      ...this.parties(inv.customerSnapshot),
      subject: inv.subject, highlight: null,
      items: this.items(inv.items, fmt),
      totals,
      sections: compact3([['Notes', inv.notes], ['Terms & Conditions', inv.terms], ['Banking Details', seller.bankingDetails]]),
    };
  }

  private sellerLines(s: SellerSettings): string[] {
    return compact([s.businessName, s.contactName, ...lines(s.address), s.phone, s.email]);
  }

  private parties(c: CustomerSnapshot | null): { billTo: string[]; shipTo: string[] | null } {
    if (!c) return { billTo: [], shipTo: null };
    return {
      billTo: compact([c.name, c.companyName, ...lines(c.billingAddress), c.phone, c.email]),
      shipTo: c.shippingAddress.trim() ? compact([c.name, ...lines(c.shippingAddress)]) : null,
    };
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
