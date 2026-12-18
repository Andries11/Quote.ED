// Ticket #234 (owner request): a quote or invoice is either COLLECTED or DELIVERED BY COURIER.
// Owner decisions: the choice is per quote and invoice, starting from a default saved on the customer;
// the collection address is editable in Business settings and starts BLANK (issue #268: the app is sent to other businesses, so no one's address is built in);
// the choice and address print on the PDFs; courier with an empty shipping address is refused when the quote is issued.
//   D1  a customer defaults to Collection, can be saved as Courier, and an unknown method is refused
//   D2  the collection address starts blank and can be changed in Business settings
//   D3  a draft quote starts from the customer's default method and can be set per quote
//   D4  issuing a Courier quote with no shipping address is refused; Collection needs none
//   D5  an issued quote freezes the method and the collection address; the invoice copies them
//   D6  the PDF shows "Collection" plus the collection address, or "Ship To" plus the shipping address; documents issued before this keep Ship To
//   D7  the database refuses an unknown method
import { describe, it, expect } from 'vitest';
import { DocumentModelBuilder } from '../src/pdf/DocumentModelBuilder';
import { Database } from '../src/infra/Database';
import { memoryApp, seedQuote, customerInput, productInput } from './helpers';

const COLLECTION_ADDRESS = '12 Sample Road, Exampleton'; // fictitious; set in each test that needs one
const SHIP = '5 Harbour Rd\nDurban';

describe('D1 customer default', () => {
  it('starts on Collection', () => { expect(memoryApp().customerService.create(customerInput()).deliveryMethod).toBe('COLLECTION'); });
  it('can be saved as Courier', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput({ deliveryMethod: 'COURIER', shippingAddress: SHIP }));
    expect(app.customerService.get(c.id).deliveryMethod).toBe('COURIER');
  });
  it('refuses an unknown method', () => { expect(() => memoryApp().customerService.create(customerInput({ deliveryMethod: 'DRONE' }))).toThrow(/collection or courier/i); });
});

describe('D2 collection address setting', () => {
  it('starts blank on a fresh install (issue #268)', () => { expect(memoryApp().settingsService.load().collectionAddress).toBe(''); });
  it('can be changed', () => {
    const app = memoryApp(); const s = app.settingsService.load();
    app.settingsService.update({ ...s, collectionAddress: '1 New Street\nPolokwane' });
    expect(app.settingsService.load().collectionAddress).toBe('1 New Street\nPolokwane');
  });
});

describe('D3 per quote', () => {
  it('a draft starts from the customer default', () => {
    const app = memoryApp(); const c = app.customerService.create(customerInput({ deliveryMethod: 'COURIER', shippingAddress: SHIP }));
    const p = app.productService.create(productInput());
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: '1' }], productionValue: '2', productionUnit: 'days' });
    expect(q.deliveryMethod).toBe('COURIER');
  });
  it('can be set on the quote itself', () => {
    const app = memoryApp(); const { quote } = seedQuote(app, { deliveryMethod: 'COURIER' });
    expect(app.quoteService.get(quote.id).deliveryMethod).toBe('COURIER');
  });
});

describe('D4 issuing', () => {
  it('refuses Courier when the customer has no shipping address', () => {
    const app = memoryApp(); const { quote } = seedQuote(app, { deliveryMethod: 'COURIER' });
    expect(() => app.quoteService.issue(quote.id)).toThrow(/shipping address/i);
  });
  it('allows Collection with no shipping address', () => {
    const app = memoryApp(); const { quote } = seedQuote(app, { deliveryMethod: 'COLLECTION' });
    expect(app.quoteService.issue(quote.id).status).toBe('ISSUED');
  });
});

describe('D5 frozen on issue, copied to the invoice', () => {
  it('keeps the method and collection address after the settings change', () => {
    const app = memoryApp(); const { quote } = seedQuote(app, { deliveryMethod: 'COLLECTION' });
    app.settingsService.update({ ...app.settingsService.load(), collectionAddress: COLLECTION_ADDRESS });
    app.quoteService.issue(quote.id);
    const s = app.settingsService.load(); app.settingsService.update({ ...s, collectionAddress: 'Somewhere else' });
    const issued = app.quoteService.get(quote.id);
    expect(issued.customerSnapshot!.deliveryMethod).toBe('COLLECTION');
    expect(issued.sellerSnapshot!.collectionAddress).toBe(COLLECTION_ADDRESS);
    app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect(inv.customerSnapshot.deliveryMethod).toBe('COLLECTION');
    expect(inv.sellerSnapshot.collectionAddress).toBe(COLLECTION_ADDRESS);
  });
});

describe('D6 what the PDF prints', () => {
  const build = (method: 'COLLECTION' | 'COURIER') => {
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), collectionAddress: COLLECTION_ADDRESS });
    const customer = app.customerService.create(customerInput({ shippingAddress: SHIP }));
    const product = app.productService.create(productInput());
    const q = app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '1' }], productionValue: '2', productionUnit: 'days', deliveryMethod: method });
    app.quoteService.issue(q.id);
    return { app, quote: app.quoteService.get(q.id) };
  };
  it('Collection: a "Collection" block with the collection address, and no Ship To', () => {
    const { app, quote } = build('COLLECTION');
    const m = new DocumentModelBuilder().forQuote(quote, app.settingsService.load(), null);
    expect(m.shipLabel).toBe('Collection');
    expect(m.shipTo).toEqual([COLLECTION_ADDRESS]);
  });
  it('Courier: a "Ship To" block with the customer shipping address', () => {
    const { app, quote } = build('COURIER');
    const m = new DocumentModelBuilder().forQuote(quote, app.settingsService.load(), null);
    expect(m.shipLabel).toBe('Ship To');
    expect(m.shipTo).toEqual(['Thandi Nkosi', '5 Harbour Rd', 'Durban']);
  });
  it('a document issued before this feature (no method in its snapshot) prints exactly as before', () => {
    const { app, quote } = build('COURIER');
    const old = { ...quote, customerSnapshot: { ...quote.customerSnapshot!, deliveryMethod: undefined } };
    const m = new DocumentModelBuilder().forQuote(old, app.settingsService.load(), null);
    expect(m.shipLabel ?? 'Ship To').toBe('Ship To');
    expect(m.shipTo).toEqual(['Thandi Nkosi', '5 Harbour Rd', 'Durban']);
  });
});

describe('D7 the database', () => {
  it('refuses an unknown method on a customer and on a quote', () => {
    const db = new Database(':memory:'); db.open();
    expect(() => db.raw.prepare("INSERT INTO customer (name, deliveryMethod, createdDate, updatedDate) VALUES ('A', 'DRONE', 'd', 'd')").run()).toThrow();
    expect(() => db.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, deliveryMethod, createdAt, updatedAt) VALUES ('Q-1', '2026-03-01', 'DRONE', 'd', 'd')").run()).toThrow();
    db.close();
  });
});
