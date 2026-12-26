import { BaseRepository } from './BaseRepository';
import type { Customer, CustomerInput, DeliveryMethod } from '../domain/types';

/** A customer after the service has checked it: the delivery method is known to be valid. */
export type CleanCustomer = Omit<CustomerInput, 'deliveryMethod'> & { deliveryMethod: DeliveryMethod };
type Row = Omit<Customer, 'active'> & { active: number };
const toCustomer = (r: Row): Customer => ({ ...r, active: r.active === 1 });

/** Stores customers. SQL for customers lives only here. */
export class CustomerRepository extends BaseRepository {
  /**
   * Adds a customer (active, created and updated now).
   * @param c the checked customer details
   * @returns the customer as stored
   */
  create(c: CleanCustomer): Customer {
    const now = this.now();
    const info = this.db.prepare(`INSERT INTO customer (name, companyName, phone, email, billingAddress, shippingAddress, deliveryMethod, billingStreet, billingSuburb, billingCity, billingProvince, billingPostalCode, shippingStreet, shippingSuburb, shippingCity, shippingProvince, shippingPostalCode, active, createdDate, updatedDate)
      VALUES (@name, @companyName, @phone, @email, @billingAddress, @shippingAddress, @deliveryMethod, @billingStreet, @billingSuburb, @billingCity, @billingProvince, @billingPostalCode, @shippingStreet, @shippingSuburb, @shippingCity, @shippingProvince, @shippingPostalCode, 1, @now, @now)`).run({ ...c, now });
    return this.get(Number(info.lastInsertRowid))!;
  }
  /**
   * Replaces a customer's details and marks it updated now. Issued documents keep their own frozen copy and do not change.
   * @param id the customer
   * @param c the checked customer details
   */
  update(id: number, c: CleanCustomer): void {
    this.db.prepare(`UPDATE customer SET name=@name, companyName=@companyName, phone=@phone, email=@email,
      billingAddress=@billingAddress, shippingAddress=@shippingAddress, deliveryMethod=@deliveryMethod,
      billingStreet=@billingStreet, billingSuburb=@billingSuburb, billingCity=@billingCity, billingProvince=@billingProvince, billingPostalCode=@billingPostalCode, shippingStreet=@shippingStreet, shippingSuburb=@shippingSuburb, shippingCity=@shippingCity, shippingProvince=@shippingProvince, shippingPostalCode=@shippingPostalCode, updatedDate=@now WHERE id=@id`).run({ ...c, id, now: this.now() });
  }
  /**
   * One customer by id, active or not (no list limit).
   * @param id the customer
   * @returns the customer, or null when there is none with that id
   */
  get(id: number): Customer | null {
    const r = this.db.prepare('SELECT * FROM customer WHERE id = ?').get(id) as Row | undefined;
    return r ? toCustomer(r) : null;
  }
  /**
   * Finds customers by name, company, e-mail or phone.
   * @param text what to look for ('' matches every customer)
   * @param includeInactive true to include deactivated customers
   * @returns the matching customers, alphabetical, at most 500 (a screen list; the log masker uses `maskingTerms`, #315)
   */
  search(text = '', includeInactive = false): Customer[] {
    const rows = this.db.prepare(`SELECT * FROM customer WHERE (name LIKE @q ESCAPE '\\' OR companyName LIKE @q ESCAPE '\\' OR email LIKE @q ESCAPE '\\' OR phone LIKE @q ESCAPE '\\')
      AND (@all = 1 OR active = 1) ORDER BY name COLLATE NOCASE LIMIT 500`).all({ q: this.like(text), all: includeInactive ? 1 : 0 }) as Row[];
    return rows.map(toCustomer);
  }
  /**
   * Every active customer that has both a phone and an email, oldest first, with no list limit (#483: finding duplicates must not stop at 500).
   * @returns those customers
   */
  withContactDetails(): Customer[] {
    return (this.db.prepare(`SELECT * FROM customer WHERE active = 1 AND TRIM(phone) <> '' AND TRIM(email) <> '' ORDER BY id`).all() as Row[]).map(toCustomer);
  }
  /**
   * The terms the log masker hides (#158): name, company, e-mail and phone of EVERY customer, active or inactive, with no list cap.
   * Only the masker uses this; the screens keep their capped `search()` (#315). Newest first, so if the masker's own term limit (#264) is ever
   * reached, the customers most likely to appear in today's log are the ones still covered.
   * @returns one group of four terms per customer
   */
  maskingTerms(): string[][] {
    const rows = this.db.prepare('SELECT name, companyName, email, phone FROM customer ORDER BY id DESC').all() as Pick<Customer, 'name' | 'companyName' | 'email' | 'phone'>[];
    return rows.map(c => [c.name, c.companyName, c.email, c.phone]);
  }
  /**
   * Activates or deactivates a customer (customers are never deleted).
   * @param id the customer
   * @param active true to activate, false to deactivate
   */
  setActive(id: number, active: boolean): void {
    this.db.prepare('UPDATE customer SET active = ?, updatedDate = ? WHERE id = ?').run(active ? 1 : 0, this.now(), id);
  }
}
