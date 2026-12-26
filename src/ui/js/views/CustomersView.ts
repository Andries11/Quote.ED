import { MasterDataView, Column } from './MasterDataView.js';
import { FieldDef } from '../core/FormBuilder.js';
import { addressFields } from '../core/AddressFields.js';
import { h, money, statusBadge } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import type { Customer } from '../types.js';
import { CustomerHistoryDialog } from './CustomerHistoryDialog.js';
import { DuplicatesDialog } from './DuplicatesDialog.js';

export const CUSTOMER_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Name', required: true }, { key: 'companyName', label: 'Company' },
  { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email', type: 'email' },
  ...addressFields('billing', 'billingAddress', 'Old billing address text (prints only while the billing fields above are empty)'),
  { key: 'deliveryMethod', label: 'Delivery', type: 'select', options: ['COLLECTION', 'COURIER'], placeholder: 'Collection (default)', wide: true,
    optionLabels: { COLLECTION: 'Collection (the customer collects)', COURIER: 'Deliver by courier (uses the shipping address below)' } },
  ...addressFields('shipping', 'shippingAddress', 'Old shipping address text (prints only while the shipping fields above are empty)'),
];

export class CustomersView extends MasterDataView<Customer> {
  readonly title = 'Customers';
  protected readonly noun = 'customer';
  protected readonly lockKind = 'customer';
  protected readonly fields = CUSTOMER_FIELDS;
  protected readonly columns: Column<Customer>[] = [
    { header: 'Name', cell: c => c.name }, { header: 'Company', cell: c => c.companyName }, { header: 'Phone', cell: c => c.phone }, { header: 'Email', cell: c => c.email },
  ];
  protected load(q: string, all: boolean) { return this.s.customers.search(q, all); }
  protected create(v: Record<string, unknown>) { return this.s.customers.create(v); }
  protected update(id: number, v: Record<string, unknown>) { return this.s.customers.update(id, v); }
  protected setActive(id: number, a: boolean) { return this.s.customers.setActive(id, a); }

  /**
   * The "Find duplicates" button (#483): opens the review list of customers with the same cell and email.
   * @returns the button
   */
  protected override headerActions(): Node[] {
    return [h('button', { class: 'btn', type: 'button', onclick: () => void DuplicatesDialog.open({ services: this.s, attempt: f => this.attempt(f), success: m => this.ctx.notify.success(m), changed: () => this.reload() }) }, 'Find duplicates')];
  }

  /**
   * Clicking a customer's name or row opens the read-only history dialog (#400, #402).
   * @param c the customer clicked
   * @returns resolves when the dialog is open
   */
  protected override async openName(c: Customer): Promise<void> {
    await CustomerHistoryDialog.open(c, { services: this.s, attempt: f => this.attempt(f), success: m => this.ctx.notify.success(m) });
  }

  /**
   * How many quotes and invoices a customer has, because changing the customer changes all of them (#376, #177).
   * @param c the customer
   * @returns the number of quotes plus invoices (0 when the history cannot be read)
   */
  private async documentCount(c: Customer): Promise<number> {
    const hist = await this.attempt(() => this.s.customers.history(c.id));
    return hist ? hist.quotes.length + hist.invoices.length : 0;
  }

  /**
   * A customer with quotes or invoices is not autosaved: every change reaches all of their documents, so the user is asked first (#177).
   * @param c the customer being edited
   * @returns false when the customer has documents
   */
  protected override async autoSaves(c: Customer): Promise<boolean> { return (await this.documentCount(c)) === 0; }

  /**
   * Before saving a customer who has quotes or invoices, says that all of them will change and asks to go ahead (#177, owner: "ask before saving").
   * @param c the customer being edited
   * @returns true to save
   */
  protected override async confirmEdit(c: Customer): Promise<boolean> {
    const n = await this.documentCount(c);
    if (n === 0) return true;
    return Modal.confirm('Change this customer everywhere?', `${c.name} has ${n} quote${n === 1 ? '' : 's'} and invoice${n === 1 ? '' : 's'}. Saving changes the customer details on ALL of them, including ones already sent. Prices and totals stay as they were issued.`, 'Save the change');
  }

  /** Shows prior quotes and invoices under the form (spec §4.2). */
  protected override async extras(c: Customer): Promise<HTMLElement | null> {
    const hist = await this.attempt(() => this.s.customers.history(c.id));
    if (!hist) return null;
    const link = (href: string, text: string, status: string, total: string, cur: string) =>
      h('li', {}, h('a', { href: `#${href}` }, text), ' ', statusBadge(status), ' ', h('span', { class: 'muted' }, money(total, cur)));
    return h('section', { class: 'history' }, h('h3', {}, 'History'),
      hist.quotes.length + hist.invoices.length === 0 ? h('p', { class: 'muted' }, 'No quotes or invoices yet.') : h('ul', {},
        ...hist.quotes.map(q => link(`/quotes/${q.id}`, q.quoteNumber, q.status, q.finalTotal, q.currencyCode)),
        ...hist.invoices.map(i => link(`/invoices/${i.id}`, i.invoiceNumber, i.status, i.finalTotal, i.currencyCode))));
  }
}
