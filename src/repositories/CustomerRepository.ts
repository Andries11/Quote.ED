import { BaseRepository } from './BaseRepository';
import type { Customer, CustomerInput, DeliveryMethod } from '../domain/types';

/** A customer after the service has checked it: the delivery method is known to be valid. */
export type CleanCustomer = Omit<CustomerInput, 'deliveryMethod'> & { deliveryMethod: DeliveryMethod };
type Row = Omit<Customer, 'active'> & { active: number };
const toCustomer = (r: Row): Customer => ({ ...r, active: r.active === 1 });

export class CustomerRepository extends BaseRepository {
  create(c: CleanCustomer): Customer {
    const now = this.now();
    const info = this.db.prepare(`INSERT INTO customer (name, companyName, phone, email, billingAddress, shippingAddress, deliveryMethod, billingStreet, billingSuburb, billingCity, billingProvince, billingPostalCode, shippingStreet, shippingSuburb, shippingCity, shippingProvince, shippingPostalCode, active, createdDate, updatedDate)
      VALUES (@name, @companyName, @phone, @email, @billingAddress, @shippingAddress, @deliveryMethod, @billingStreet, @billingSuburb, @billingCity, @billingProvince, @billingPostalCode, @shippingStreet, @shippingSuburb, @shippingCity, @shippingProvince, @shippingPostalCode, 1, @now, @now)`).run({ ...c, now });
    return this.get(Number(info.lastInsertRowid))!;
  }
  update(id: number, c: CleanCustomer): void {
    this.db.prepare(`UPDATE customer SET name=@name, companyName=@companyName, phone=@phone, email=@email,
      billingAddress=@billingAddress, shippingAddress=@shippingAddress, deliveryMethod=@deliveryMethod,
      billingStreet=@billingStreet, billingSuburb=@billingSuburb, billingCity=@billingCity, billingProvince=@billingProvince, billingPostalCode=@billingPostalCode, shippingStreet=@shippingStreet, shippingSuburb=@shippingSuburb, shippingCity=@shippingCity, shippingProvince=@shippingProvince, shippingPostalCode=@shippingPostalCode, updatedDate=@now WHERE id=@id`).run({ ...c, id, now: this.now() });
  }
  get(id: number): Customer | null {
    const r = this.db.prepare('SELECT * FROM customer WHERE id = ?').get(id) as Row | undefined;
    return r ? toCustomer(r) : null;
  }
  search(text = '', includeInactive = false): Customer[] {
    const rows = this.db.prepare(`SELECT * FROM customer WHERE (name LIKE @q ESCAPE '\\' OR companyName LIKE @q ESCAPE '\\' OR email LIKE @q ESCAPE '\\' OR phone LIKE @q ESCAPE '\\')
      AND (@all = 1 OR active = 1) ORDER BY name COLLATE NOCASE LIMIT 500`).all({ q: this.like(text), all: includeInactive ? 1 : 0 }) as Row[];
    return rows.map(toCustomer);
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
  setActive(id: number, active: boolean): void {
    this.db.prepare('UPDATE customer SET active = ?, updatedDate = ? WHERE id = ?').run(active ? 1 : 0, this.now(), id);
  }
}
