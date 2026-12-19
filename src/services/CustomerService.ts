import { CustomerRepository, type CleanCustomer } from '../repositories/CustomerRepository';
import { AddressRules } from './AddressRules';
import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { NotFoundError } from '../domain/errors';
import { Validators } from './Validators';
import type { Database } from '../infra/Database';
import type { Customer, CustomerInput, CustomerSnapshot, Invoice, Quote } from '../domain/types';

/** Customers: add, change, look up, deactivate, and show each customer's quotes and invoices. What the screen sends is cleaned and checked here. */
export class CustomerService {
  /**
   * @param repo where customers are stored
   * @param quotes where quotes are stored (for a customer's history)
   * @param invoices where invoices are stored (for a customer's history)
   * @param database used to change the customer and all their documents in one step
   */
  constructor(
    private readonly repo: CustomerRepository, private readonly quotes: QuoteRepository, private readonly invoices: InvoiceRepository,
    private readonly database: Database,
  ) {}

  /**
   * Adds a customer after cleaning and checking the input.
   * @param input the customer as the screen sent it
   * @returns the new customer
   */
  create(input: CustomerInput): Customer { return this.repo.create(this.clean(input)); }

  /**
   * Changes a customer after cleaning and checking the input. Owner decision (#376): the change also reaches every quote and invoice of
   * that customer, whatever its status, so a downloaded PDF always shows the current details. Prices, totals and the seller's details stay as issued.
   * It all happens in one step: if any part fails, nothing changes.
   * @param id the customer
   * @param input the customer as the screen sent it
   * @returns the customer after the change
   */
  update(id: number, input: CustomerInput): Customer {
    this.get(id);
    const clean = this.clean(input);
    this.database.transaction(() => {
      this.repo.update(id, clean);
      this.refreshDocuments(this.get(id));
    });
    return this.get(id);
  }

  /**
   * Puts each customer's current details on all their quotes and invoices, as a customer edit does (#376). Sync calls it after a customer,
   * or a quote or invoice of theirs, arrived from another PC, so every PC shows the current details (owner decision on #414: refresh quietly).
   * @param ids the customers (one that is not here is skipped)
   */
  refreshDocumentsOf(ids: number[]): void {
    for (const id of ids) { const c = this.repo.get(id); if (c) this.refreshDocuments(c); }
  }

  /**
   * Copies the customer's current details onto the stored customer details of each of their quotes (drafts have none and show the live customer)
   * and invoices. A quote keeps its own delivery method. Quiet for sync (migration 17, #414): it does not count as an edit of those documents.
   * @param c the customer after the change
   */
  private refreshDocuments(c: Customer): void {
    const fresh: CustomerSnapshot = {
      name: c.name, companyName: c.companyName, phone: c.phone, email: c.email, billingAddress: c.billingAddress, shippingAddress: c.shippingAddress,
      ...AddressRules.clean(c, 'billing'), ...AddressRules.clean(c, 'shipping'),
    };
    for (const q of this.quotes.forCustomer(c.id)) {
      if (!q.customerSnapshot) continue;
      this.quotes.setCustomerSnapshot(q.id, { ...fresh, ...(q.customerSnapshot.deliveryMethod ? { deliveryMethod: q.customerSnapshot.deliveryMethod } : {}) });
    }
    for (const inv of this.invoices.forCustomer(c.id)) {
      this.invoices.setCustomerSnapshot(inv.id, { ...fresh, ...(inv.customerSnapshot?.deliveryMethod ? { deliveryMethod: inv.customerSnapshot.deliveryMethod } : {}) });
    }
  }

  /**
   * @param id the customer
   * @returns that customer
   * @throws NotFoundError when there is no such customer
   */
  get(id: number): Customer {
    const c = this.repo.get(id);
    if (!c) throw new NotFoundError('Customer', id);
    return c;
  }

  /**
   * Finds customers by what was typed in the search box.
   * @param text what to look for ('' matches every customer)
   * @param includeInactive true to include deactivated customers
   * @returns the matching customers, alphabetical, at most 500: a customer past the 500th is not in the list (read it by id with `get`, #316)
   */
  search(text = '', includeInactive = false): Customer[] { return this.repo.search(text, includeInactive); }

  /**
   * Customers are deactivated, never deleted, so historic documents keep their link.
   * @param id the customer
   */
  deactivate(id: number): void { this.get(id); this.repo.setActive(id, false); }
  /**
   * Makes a deactivated customer active again.
   * @param id the customer
   */
  reactivate(id: number): void { this.get(id); this.repo.setActive(id, true); }

  /**
   * @param id the customer
   * @returns the customer's quotes and invoices
   */
  history(id: number): { quotes: Quote[]; invoices: Invoice[] } {
    this.get(id);
    return { quotes: this.quotes.forCustomer(id), invoices: this.invoices.forCustomer(id) };
  }

  /**
   * Trims and checks what the screen sent: the name is required, the e-mail and delivery method must be valid, and the address parts are tidied.
   * @param i the customer as the screen sent it
   * @returns the values to store
   */
  private clean(i: CustomerInput): CleanCustomer {
    return {
      name: Validators.name(i.name, 'Customer name'), companyName: (i.companyName ?? '').trim(), phone: (i.phone ?? '').trim(),
      email: Validators.email(i.email), billingAddress: (i.billingAddress ?? '').trim(), shippingAddress: (i.shippingAddress ?? '').trim(),
      deliveryMethod: Validators.deliveryMethod(i.deliveryMethod),
      ...AddressRules.clean(i, 'billing'), ...AddressRules.clean(i, 'shipping'),
    };
  }
}
