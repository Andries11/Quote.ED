import { describe, it, expect, vi, afterEach } from 'vitest';
import { join } from 'node:path';
import { acceptedQuote, customerInput, fileApp, productInput, seedQuote, tempDir } from './helpers';

// Umbrella #509, interrupted writes. Requirement (spec NFR-07, Database.transaction doc): a save either happens completely or not at all.
// Each test lets the real repository do its write and THEN throws (as a full disk or a crash would), and proves nothing half-written remains.
// Hand-worked: a fresh file has no quotes/invoices, so the first quote is QT-000001 and the first invoice INV-000001; 10 x R450 = R4,500.00.
afterEach(() => vi.restoreAllMocks());
const count = (app: ReturnType<typeof fileApp>, table: string) => (app.repositories.quotes as unknown as { db: { prepare(s: string): { get(): { n: number } } } }).db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
const fresh = () => fileApp(join(tempDir(), 'data.sqlite'));
const boom = () => new Error('simulated: disk full');

describe('interrupted saves leave nothing half-written (#509)', () => {
  it('creating a draft: header, lines AND the quote number are all rolled back; the next draft still gets QT-000001', () => {
    const app = fresh();
    const customer = app.customerService.create(customerInput());
    const product = app.productService.create(productInput());
    const input = { customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ productId: product.id, quantity: '10' }], productionValue: '14', productionUnit: 'days' };
    const real = app.repositories.quotes.insert.bind(app.repositories.quotes);
    vi.spyOn(app.repositories.quotes, 'insert').mockImplementationOnce((...a) => { real(...a); throw boom(); });
    expect(() => app.quoteService.createDraft(input)).toThrow(/disk full/);
    expect(count(app, 'quote')).toBe(0);
    expect(count(app, 'quote_item')).toBe(0);
    const ok = app.quoteService.createDraft(input);
    expect(ok.quoteNumber).toBe('QT-000001');
    expect(ok.finalTotal).toBe('4500.00');
  });

  it('saving changes to a draft: if it fails after the lines were replaced, the old lines and totals are still there', () => {
    const app = fresh();
    const { quote, product } = seedQuote(app);
    const real = app.repositories.quotes.updateDraft.bind(app.repositories.quotes);
    vi.spyOn(app.repositories.quotes, 'updateDraft').mockImplementationOnce((...a) => { real(...a); throw boom(); });
    expect(() => app.quoteService.updateDraft(quote.id, { customerId: quote.customerId!, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '3' }, { productId: product.id, quantity: '1' }], productionValue: '14', productionUnit: 'days' })).toThrow(/disk full/);
    const after = app.quoteService.get(quote.id);
    expect(after.items.length).toBe(1);
    expect(after.items[0].quantity).toBe('10');
    expect(after.finalTotal).toBe('4500.00');
  });

  it('issuing a quote: if the status change fails, the quote is still an editable draft with no frozen customer or seller details', () => {
    const app = fresh();
    const { quote } = seedQuote(app);
    vi.spyOn(app.repositories.quotes, 'setStatus').mockImplementationOnce(() => { throw boom(); });
    expect(() => app.quoteService.issue(quote.id)).toThrow(/disk full/);
    const after = app.quoteService.get(quote.id);
    expect(after.status).toBe('DRAFT');
    expect(after.customerSnapshot).toBeNull();
    expect(after.sellerSnapshot).toBeNull();
  });

  it('converting to an invoice: if the quote cannot be marked Invoiced, there is no invoice, the quote stays Accepted and the invoice number is not used up', () => {
    const app = fresh();
    const { quote } = acceptedQuote(app);
    const real = app.repositories.quotes.setStatus.bind(app.repositories.quotes);
    vi.spyOn(app.repositories.quotes, 'setStatus').mockImplementationOnce(() => { throw boom(); });
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(/disk full/);
    expect(count(app, 'invoice')).toBe(0);
    expect(count(app, 'invoice_item')).toBe(0);
    expect(app.quoteService.get(quote.id).status).toBe('ACCEPTED');
    vi.spyOn(app.repositories.quotes, 'setStatus').mockImplementation(real);
    expect(app.invoiceService.convertFromQuote(quote.id).invoiceNumber).toBe('INV-000001');
  });

  it('merging customers: if it fails after the quotes were moved, every quote still belongs to its original customer and nobody is deactivated', () => {
    const app = fresh();
    const a = seedQuote(app, {}, { name: 'Dup One', phone: '082 555 0100', email: 'dup@example.com' });
    const b = seedQuote(app, {}, { name: 'Dup Two', phone: '082 555 0100', email: 'dup@example.com' });
    vi.spyOn(app.repositories.customers, 'setActive').mockImplementationOnce(() => { throw boom(); });
    expect(() => app.customerService.merge(a.customer.id, [b.customer.id])).toThrow(/disk full/);
    expect(app.quoteService.get(b.quote.id).customerId).toBe(b.customer.id);
    expect(app.quoteService.get(a.quote.id).customerId).toBe(a.customer.id);
    expect(app.customerService.get(b.customer.id).active).toBe(true);
  });

  it('editing a customer: if refreshing their documents fails, the customer keeps the OLD details (no half-updated mix)', () => {
    const app = fresh();
    const { customer, quote } = seedQuote(app);
    app.quoteService.issue(quote.id);
    vi.spyOn(app.repositories.quotes, 'setCustomerSnapshot').mockImplementationOnce(() => { throw boom(); });
    expect(() => app.customerService.update(customer.id, customerInput({ name: 'Changed Name', phone: '011 000 0000' }))).toThrow(/disk full/);
    expect(app.customerService.get(customer.id).name).toBe('Thandi Nkosi');
    expect(app.quoteService.get(quote.id).customerSnapshot?.name).toBe('Thandi Nkosi');
  });

  it('replacing a product\'s materials: if the new rows fail after the old ones were deleted, the old list is still there', () => {
    const app = fresh();
    const product = app.productService.create(productInput());
    const m = app.materialService.create({ name: 'Hide', description: '', unitOfMeasure: 'each', currentUnitCost: '1' });
    app.productService.setMaterials(product.id, [{ materialId: m.id, quantityRequired: '2' }]);
    vi.spyOn(app.repositories.products, 'getMaterials');                       // reading stays real
    const realRepl = app.repositories.products.replaceMaterials.bind(app.repositories.products);
    vi.spyOn(app.repositories.products, 'replaceMaterials').mockImplementationOnce((...a) => { realRepl(...a); throw boom(); });
    expect(() => app.productService.setMaterials(product.id, [{ materialId: m.id, quantityRequired: '9' }])).toThrow(/disk full/);
    expect(app.productService.getMaterials(product.id).map(r => r.quantityRequired)).toEqual(['2']);
  });
});
