import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { customerInput, memoryApp, productInput, seedQuote, tempDir } from './helpers';

describe('customers', () => {
  it('create / edit / search / deactivate', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput());
    expect(app.customerService.search('nkosi')).toHaveLength(1);
    expect(app.customerService.update(c.id, { ...customerInput(), name: 'Thandi N.' }).name).toBe('Thandi N.');
    app.customerService.deactivate(c.id);
    expect(app.customerService.search('')).toHaveLength(0);
    expect(app.customerService.search('', true)).toHaveLength(1);
    app.customerService.reactivate(c.id);
    expect(app.customerService.search('')).toHaveLength(1);
  });
  it('validates name and email, and treats % and _ in search literally', () => {
    const app = memoryApp();
    expect(() => app.customerService.create(customerInput({ name: ' ' }))).toThrow(/name/i);
    expect(() => app.customerService.create(customerInput({ email: 'nope' }))).toThrow(/email/i);
    app.customerService.create(customerInput());
    expect(app.customerService.search('%')).toHaveLength(0);
  });
  it('shows prior quotes and invoices', () => {
    const app = memoryApp();
    const { customer, quote } = seedQuote(app);
    expect(app.customerService.history(customer.id).quotes.map(q => q.id)).toEqual([quote.id]);
  });
  it('shipping address is optional and appears in the PDF model only when present', () => {
    const app = memoryApp();
    // Ticket #234: the delivery method decides what prints. This test is about the Courier case, so it asks for it (Collection is covered in deliveryMethod.test.ts).
    const { quote } = seedQuote(app, { deliveryMethod: 'COURIER' });
    expect(app.pdfService.quoteModel(quote.id).shipTo).toBeNull();
    const c2 = app.customerService.create(customerInput({ name: 'Ship Me', shippingAddress: '1 Depot Rd', deliveryMethod: 'COURIER' }));
    const q2 = app.quoteService.createDraft({ customerId: c2.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ name: 'a', unitPrice: '1', quantity: '1' }] });
    expect(app.pdfService.quoteModel(q2.id).shipTo).toEqual(['Ship Me', '1 Depot Rd']);
  });
});

describe('products and materials', () => {
  it('products: normalise price, search, deactivate rather than delete', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput({ defaultUnitPrice: '12' }));
    expect(p.defaultUnitPrice).toBe('12.00');
    expect(app.productService.search('belt')).toHaveLength(1);
    app.productService.deactivate(p.id);
    expect(app.productService.search('belt')).toHaveLength(0);
    expect(app.productService.get(p.id).active).toBe(false);
    expect(() => app.productService.create(productInput({ defaultUnitPrice: '-1' }))).toThrow(/negative/i);
  });
  it('materials can be linked to products with quantities', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput());
    const m = app.materialService.create({ name: 'Veg-tan hide', description: '', unitOfMeasure: 'sq ft', currentUnitCost: '85' });
    const rows = app.productService.setMaterials(p.id, [{ materialId: m.id, quantityRequired: '1.5' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ materialName: 'Veg-Tan Hide', quantityRequired: '1.5' });
    expect(() => app.productService.setMaterials(p.id, [{ materialId: m.id, quantityRequired: '0' }])).toThrow(/greater than zero/);
    expect(() => app.productService.setMaterials(p.id, [{ materialId: m.id, quantityRequired: '1' }, { materialId: m.id, quantityRequired: '2' }])).toThrow(/once/);
    expect(app.productService.getMaterials(p.id)).toHaveLength(1); // failed replace left the recipe intact
  });
  it('material names and costs never appear on customer PDFs', () => {
    const app = memoryApp();
    const { product, quote } = seedQuote(app);
    const m = app.materialService.create({ name: 'SecretHide-XYZ', description: '', unitOfMeasure: 'sq ft', currentUnitCost: '777.77' });
    app.productService.setMaterials(product.id, [{ materialId: m.id, quantityRequired: '2' }]);
    const text = JSON.stringify(app.pdfService.quoteModel(quote.id));
    expect(text).not.toContain('SecretHide');
    expect(text).not.toContain('777.77');
  });
});

describe('settings', () => {
  it('reloads saved settings', () => {
    const app = memoryApp();
    app.settingsService.update({ ...app.settingsService.load(), businessName: 'Hide Co', salesPerson: 'Sipho', bankingDetails: 'Bank 1' });
    expect(app.settingsService.load()).toMatchObject({ businessName: 'Hide Co', salesPerson: 'Sipho', bankingDetails: 'Bank 1' });
  });
  it('handles invalid logo paths without crashing', () => {
    const app = memoryApp();
    const s = app.settingsService.load();
    expect(app.settingsService.validateLogoPath('/no/such/file.png')).toMatch(/not found/i);
    expect(() => app.settingsService.update({ ...s, logoPath: '/no/such/file.png' })).toThrow(/logo/i);
    const txt = join(tempDir(), 'logo.txt'); writeFileSync(txt, 'x');
    expect(app.settingsService.validateLogoPath(txt)).toMatch(/PNG or JPEG/);
    expect(app.settingsService.validateLogoPath('')).toBeNull();
  });
  it('rejects bad currency and expiry', () => {
    const app = memoryApp();
    const s = app.settingsService.load();
    expect(() => app.settingsService.update({ ...s, currencyCode: 'RAND' })).toThrow(/currency/i);
    expect(() => app.settingsService.update({ ...s, defaultExpiryDays: 9999 })).toThrow(/expiry/i);
  });
});
