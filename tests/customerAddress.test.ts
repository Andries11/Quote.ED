// Ticket #253 (owner request): the customer's billing and shipping address have the same fields as the address in Business settings (#238):
// Street, Suburb, City, Province (drop-down of the nine provinces), Postal code (4 digits). Defaults carried over from #238: the old free text is kept and prints
// only while the new fields are empty; documents issued before this print exactly as before.
//   A1  Billing and shipping each save the five fields, trimmed
//   A2  An unknown province and a postal code that is not 4 digits are refused, for both addresses
//   A3  Bill To / Ship To print street, suburb, city, then "Province Postal code"; the old text prints only while the new fields are empty
//   A4  An issued quote freezes the fields; a document issued before this (no fields in its frozen copy) prints exactly as before
//   A5  Courier is accepted when the shipping address is filled in with the new fields alone, and refused when there is none
//   A6  The invoice copies the structured address from its quote
import { describe, expect, it } from 'vitest';
import { DocumentModelBuilder } from '../src/pdf/DocumentModelBuilder';
import { acceptedQuote, customerInput, memoryApp, seedQuote } from './helpers';

const BILL = { billingStreet: ' 12 Tannery Rd ', billingSuburb: 'Bendor', billingCity: 'Polokwane', billingProvince: 'Limpopo', billingPostalCode: '0699' };
const SHIP = { shippingStreet: '5 Harbour Rd', shippingSuburb: 'Umhlanga', shippingCity: 'Durban', shippingProvince: 'KwaZulu-Natal', shippingPostalCode: '4051' };

describe('structured customer address (#253)', () => {
  it('A1: saved and trimmed', () => {
    const app = memoryApp();
    const c = app.customerService.get(app.customerService.create(customerInput({ ...BILL, ...SHIP })).id);
    expect([c.billingStreet, c.billingSuburb, c.billingCity, c.billingProvince, c.billingPostalCode]).toEqual(['12 Tannery Rd', 'Bendor', 'Polokwane', 'Limpopo', '0699']);
    expect([c.shippingStreet, c.shippingProvince, c.shippingPostalCode]).toEqual(['5 Harbour Rd', 'KwaZulu-Natal', '4051']);
    expect(c.billingAddress).toBe('12 Tannery Rd\nCape Town');   // the old text is kept
  });
  it.each([['billingProvince', 'Narnia', /province/i], ['shippingProvince', 'Narnia', /province/i], ['billingPostalCode', '06', /4 digits/i], ['shippingPostalCode', 'abcd', /4 digits/i]])('A2: %s %s is refused', (key, value, message) => {
    expect(() => memoryApp().customerService.create(customerInput({ [key]: value }))).toThrow(message);
  });
});

describe('what prints (#253)', () => {
  const builder = new DocumentModelBuilder();
  it('A3: the new fields print, and the old text only while they are empty', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app, {}, { ...BILL, ...SHIP });
    const m = builder.forQuote(app.quoteService.get(quote.id), app.settingsService.load(), app.customerService.get(app.quoteService.get(quote.id).customerId!));
    expect(m.billTo).toEqual(expect.arrayContaining(['12 Tannery Rd', 'Bendor', 'Polokwane', 'Limpopo 0699']));
    expect(m.billTo).not.toContain('Cape Town');
  });
  it('A3: with no new fields the old text prints', () => {
    const app = memoryApp(); const { quote, customer } = seedQuote(app);
    expect(builder.forQuote(app.quoteService.get(quote.id), app.settingsService.load(), customer).billTo).toEqual(expect.arrayContaining(['12 Tannery Rd', 'Cape Town']));
  });
  it('A4: an issued quote follows later customer edits (owner decision #376) and an old copy without the new fields prints as before', () => {
    const app = memoryApp(); const { quote, customer } = acceptedQuote(app, {}, { ...BILL });
    app.customerService.update(customer.id, { ...customer, billingCity: 'Changed Later' });
    const q = app.quoteService.get(quote.id);
    expect(builder.forQuote(q, app.settingsService.load(), null).billTo).toContain('Changed Later');
    const { billingStreet: _a, billingSuburb: _b, billingCity: _c, billingProvince: _d, billingPostalCode: _e, ...frozen } = q.customerSnapshot as unknown as Record<string, string>;
    const old = { ...q, customerSnapshot: frozen as unknown as typeof q.customerSnapshot };
    expect(builder.forQuote(old, app.settingsService.load(), null).billTo).toEqual(expect.arrayContaining(['12 Tannery Rd', 'Cape Town']));
  });
  it('A6: the invoice copies it', () => {
    const app = memoryApp(); const { quote } = acceptedQuote(app, {}, { ...BILL });
    expect(builder.forInvoice(app.invoiceService.convertFromQuote(quote.id)).billTo).toContain('Limpopo 0699');
  });
});

describe('courier needs a shipping address (#253)', () => {
  it('A5: the new fields alone are enough; none at all is refused', () => {
    const ok = memoryApp(); const a = seedQuote(ok, { deliveryMethod: 'COURIER' }, { shippingAddress: '', ...SHIP });
    expect(ok.quoteService.issue(a.quote.id).status).toBe('ISSUED');
    const bad = memoryApp(); const b = seedQuote(bad, { deliveryMethod: 'COURIER' }, { shippingAddress: '' });
    expect(() => bad.quoteService.issue(b.quote.id)).toThrow(/shipping address/i);
  });
});
