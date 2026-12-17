import { CustomerRepository, type CleanCustomer } from '../repositories/CustomerRepository';
import { AddressRules } from './AddressRules';
import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { NotFoundError } from '../domain/errors';
import { Validators } from './Validators';
import type { Customer, CustomerInput, Invoice, Quote } from '../domain/types';

export class CustomerService {
  constructor(private readonly repo: CustomerRepository, private readonly quotes: QuoteRepository, private readonly invoices: InvoiceRepository) {}

  create(input: CustomerInput): Customer { return this.repo.create(this.clean(input)); }

  update(id: number, input: CustomerInput): Customer {
    this.get(id);
    this.repo.update(id, this.clean(input));
    return this.get(id);
  }

  get(id: number): Customer {
    const c = this.repo.get(id);
    if (!c) throw new NotFoundError('Customer', id);
    return c;
  }

  search(text = '', includeInactive = false): Customer[] { return this.repo.search(text, includeInactive); }

  /** Customers are deactivated, never deleted, so historic documents keep their link. */
  deactivate(id: number): void { this.get(id); this.repo.setActive(id, false); }
  reactivate(id: number): void { this.get(id); this.repo.setActive(id, true); }

  history(id: number): { quotes: Quote[]; invoices: Invoice[] } {
    this.get(id);
    return { quotes: this.quotes.forCustomer(id), invoices: this.invoices.forCustomer(id) };
  }

  private clean(i: CustomerInput): CleanCustomer {
    return {
      name: Validators.required(i.name, 'Customer name'), companyName: (i.companyName ?? '').trim(), phone: (i.phone ?? '').trim(),
      email: Validators.email(i.email), billingAddress: (i.billingAddress ?? '').trim(), shippingAddress: (i.shippingAddress ?? '').trim(),
      deliveryMethod: Validators.deliveryMethod(i.deliveryMethod),
      ...AddressRules.clean(i, 'billing'), ...AddressRules.clean(i, 'shipping'),
    };
  }
}
