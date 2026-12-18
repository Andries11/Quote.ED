import { describe, expect, it } from 'vitest';
import { acceptedQuote, memoryApp, seedQuote } from './helpers';

describe('historical snapshots (spec §3.2, NFR-05)', () => {
  it('changing the product price does not change an issued quote', () => {
    const app = memoryApp();
    const { product, quote } = seedQuote(app);
    app.quoteService.issue(quote.id);
    app.productService.update(product.id, { ...product, defaultUnitPrice: '999.00', name: 'Renamed Belt' });
    const after = app.quoteService.get(quote.id);
    expect(after.finalTotal).toBe('4500.00');
    expect(after.items[0]).toMatchObject({ unitPrice: '450.00', lineTotal: '4500.00', productNameSnapshot: 'Leather Belt' });
  });

  it('changing the customer updates every quote of that customer, whatever its status, and its PDF model (owner decision, #376)', () => {
    const app = memoryApp();
    const { customer, quote } = seedQuote(app);
    const draft = app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-03-02', discountType: 'NONE', items: [{ name: 'x', unitPrice: '1', quantity: '1' }] });
    const completed = acceptedQuote(app, {}, {}).quote; // another customer: must stay untouched
    app.quoteService.issue(quote.id);
    app.quoteService.changeStatus(quote.id, 'ACCEPTED');
    app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION');
    app.quoteService.changeStatus(quote.id, 'COMPLETED');
    app.customerService.update(customer.id, {
      ...customer, name: 'Anande Oberholzer', companyName: 'Oberholzer Co', phone: '0821112222', email: 'anande@example.com',
      billingAddress: '9 New Street', shippingAddress: '3 Ship Road',
    });
    const q = app.quoteService.get(quote.id);
    expect(q.status).toBe('COMPLETED');
    expect(q.customerSnapshot).toMatchObject({ name: 'Anande Oberholzer', companyName: 'Oberholzer Co', phone: '0821112222', email: 'anande@example.com', billingAddress: '9 New Street', shippingAddress: '3 Ship Road' });
    const model = app.pdfService.quoteModel(quote.id);
    expect(model.billTo[0]).toBe('Anande Oberholzer');
    expect(model.billTo.join('|')).toContain('9 New Street');
    expect(app.quoteService.get(draft.id).customerSnapshot).toBeFalsy(); // drafts have no snapshot and show the live customer
    expect(app.quoteService.get(completed.id).customerSnapshot).toMatchObject({ name: 'Thandi Nkosi' });
    expect(q.finalTotal).toBe('4500.00'); // prices stay frozen
  });

  it('changing the customer updates the invoice of that customer and keeps the quote delivery method (owner decision, #376)', () => {
    const app = memoryApp();
    const { customer, quote } = acceptedQuote(app, { deliveryMethod: 'COURIER' } as never, { shippingAddress: '1 Ship Street' });
    const inv = app.invoiceService.convertFromQuote(quote.id);
    app.customerService.update(customer.id, { ...customer, name: 'Anande Oberholzer' });
    expect(app.invoiceService.get(inv.id).customerSnapshot).toMatchObject({ name: 'Anande Oberholzer' });
    expect(app.quoteService.get(quote.id).customerSnapshot).toMatchObject({ name: 'Anande Oberholzer', deliveryMethod: 'COURIER' });
  });

  it('changing business settings does not change an issued quote PDF model', () => {
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), businessName: 'Old Name Leather' });
    const { quote } = seedQuote(app);
    app.quoteService.issue(quote.id);
    app.settingsService.update({ ...app.settingsService.load(), businessName: 'New Name Leather' });
    expect(app.pdfService.quoteModel(quote.id).sellerLines[0]).toBe('Old Name Leather');
  });

  it('issued quotes are locked against edits', () => {
    const app = memoryApp();
    const { quote, customer } = seedQuote(app);
    app.quoteService.issue(quote.id);
    expect(() => app.quoteService.updateDraft(quote.id, { customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'x', unitPrice: '1', quantity: '1' }] })).toThrow(/locked|draft/i);
  });

  it('a quote-specific override does not change the product master', () => {
    const app = memoryApp();
    const { product, customer } = seedQuote(app);
    const q = app.quoteService.createDraft({ customerId: customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: product.id, quantity: '2', unitPrice: '300', description: 'Special order' }] });
    expect(q.items[0]).toMatchObject({ unitPrice: '300', descriptionSnapshot: 'Special order', lineTotal: '600.00' });
    expect(app.productService.get(product.id)).toMatchObject({ defaultUnitPrice: '450.00', description: 'Full-grain, hand stitched' });
  });

  it('selecting a product fills the current defaults', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    expect(quote.items[0]).toMatchObject({ productNameSnapshot: 'Leather Belt', unitLabelSnapshot: 'each', unitPrice: '450.00' });
  });

  it('draft reloads exactly what was saved', () => {
    const app = memoryApp();
    const { quote, customer } = seedQuote(app, { subject: 'Belts for staff', discountType: 'PERCENT', discountValue: '10', notes: 'N', terms: 'T' });
    const again = app.quoteService.get(quote.id);
    expect(again).toEqual(quote);
    expect(again).toMatchObject({ customerId: customer.id, subject: 'Belts for staff', discountAmount: '450.00', finalTotal: '4050.00', status: 'DRAFT' });
  });
});

describe('conversion', () => {
  it('copies values exactly and links the source quote', () => {
    const app = memoryApp();
    const { quote, product } = acceptedQuote(app, { discountType: 'FIXED', discountValue: '500', subject: 'Order' });
    app.productService.update(product.id, { ...product, defaultUnitPrice: '1.00' }); // must not leak in
    const q = app.quoteService.get(quote.id);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect(inv).toMatchObject({
      sourceQuoteId: quote.id, invoiceNumber: 'INV-000001', status: 'DRAFT', subtotal: q.subtotal, discountAmount: q.discountAmount,
      finalTotal: q.finalTotal, balanceDue: q.finalTotal, paymentMade: '0.00', currencyCode: q.currencyCode, notes: q.notes, terms: q.terms,
    });
    // The invoice copies every printed value of the lines. The merchant's private production time stays on the quote only (ticket #241).
    expect(inv.items.map(({ id: _i, ...r }) => r)).toEqual(q.items.map(({ id: _i, productionValue: _v, productionUnit: _u, ...r }) => r));
    expect(inv.customerSnapshot).toEqual(q.customerSnapshot);
    expect(app.quoteService.get(quote.id).status).toBe('INVOICED');
  });

  it('only accepted quotes can convert', () => {
    const app = memoryApp();
    const { quote } = seedQuote(app);
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(/accepted/i);
    app.quoteService.issue(quote.id);
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(/accepted/i);
  });

  it('prevents duplicate conversion', () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    app.invoiceService.convertFromQuote(quote.id);
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow(/already/i);
    expect(app.invoiceService.search()).toHaveLength(1);
  });

  it('a failed conversion rolls back fully: no invoice, quote status and number unchanged', () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    const repo = app.repositories.quotes;
    const real = repo.setStatus.bind(repo);
    repo.setStatus = () => { throw new Error('disk full'); }; // fails AFTER the invoice row + number were created
    expect(() => app.invoiceService.convertFromQuote(quote.id)).toThrow('disk full');
    repo.setStatus = real;
    expect(app.invoiceService.search()).toHaveLength(0);
    expect(app.quoteService.get(quote.id).status).toBe('ACCEPTED');
    expect(app.invoiceService.convertFromQuote(quote.id).invoiceNumber).toBe('INV-000001'); // number was not burned
  });

  it('due date follows payment terms', () => {
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), defaultPaymentTerms: 'Net 30' });
    const { quote } = acceptedQuote(app);
    expect(app.invoiceService.convertFromQuote(quote.id)).toMatchObject({ invoiceDate: '2026-03-01', dueDate: '2026-03-31' });
  });

  it('due on receipt defaults to the invoice date', () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    expect(app.invoiceService.convertFromQuote(quote.id).dueDate).toBe('2026-03-01');
  });
});

describe('invoice payments', () => {
  const issued = () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    return { app, inv };
  };
  it('partial then full payment updates balance and status', () => {
    const { app, inv } = issued();
    expect(app.invoiceService.recordPayment(inv.id, '1000')).toMatchObject({ paymentMade: '1000.00', balanceDue: '3500.00', status: 'PARTIALLY_PAID' });
    expect(app.invoiceService.recordPayment(inv.id, '4500')).toMatchObject({ balanceDue: '0.00', status: 'PAID' });
  });
  it('rejects overpayment and negative payment', () => {
    const { app, inv } = issued();
    expect(() => app.invoiceService.recordPayment(inv.id, '4500.01')).toThrow();
    expect(() => app.invoiceService.recordPayment(inv.id, '-1')).toThrow();
  });
  it('draft invoices cannot take payments', () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    const inv = app.invoiceService.convertFromQuote(quote.id);
    expect(() => app.invoiceService.recordPayment(inv.id, '10')).toThrow(/issue/i);
  });
});
