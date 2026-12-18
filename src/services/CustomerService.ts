import { CustomerRepository, type CleanCustomer } from '../repositories/CustomerRepository';
import { AddressRules } from './AddressRules';
import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { NotFoundError } from '../domain/errors';
import { Validators } from './Validators';
import type { Customer, CustomerInput, Invoice, Quote } from '../domain/types';

/** Customers: add, change, look up, deactivate, and show each customer's quotes and invoices. What the screen sends is cleaned and checked here. */
export class CustomerService {
  /**
   * @param repo where customers are stored
   * @param quotes where quotes are stored (for a customer's history)
   * @param invoices where invoices are stored (for a customer's history)
   */
  constructor(private readonly repo: CustomerRepository, private readonly quotes: QuoteRepository, private readonly invoices: InvoiceRepository) {}

  /**
   * Adds a customer after cleaning and checking the input.
   * @param input the customer as the screen sent it
   * @returns the new customer
   */
  create(input: CustomerInput): Customer { return this.repo.create(this.clean(input)); }

  /**
   * Changes a customer after cleaning and checking the input.
   * @param id the customer
   * @param input the customer as the screen sent it
   * @returns the customer after the change
   */
  update(id: number, input: CustomerInput): Customer {
    this.get(id);
    this.repo.update(id, this.clean(input));
    return this.get(id);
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
      name: Validators.required(i.name, 'Customer name'), companyName: (i.companyName ?? '').trim(), phone: (i.phone ?? '').trim(),
      email: Validators.email(i.email), billingAddress: (i.billingAddress ?? '').trim(), shippingAddress: (i.shippingAddress ?? '').trim(),
      deliveryMethod: Validators.deliveryMethod(i.deliveryMethod),
      ...AddressRules.clean(i, 'billing'), ...AddressRules.clean(i, 'shipping'),
    };
  }
}
