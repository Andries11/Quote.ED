import { describe, expect, it } from 'vitest';
import { customerInput, memoryApp, productInput } from './helpers';

/** Owner request #391: names of materials, products and clients get a capital letter on every word, automatically. */
describe('auto-capitalised names (#391)', () => {
  it('a material name gets a capital on each word; the rest is left as typed', () => {
    const app = memoryApp();
    const m = app.materialService.create({ name: 'veg-tan hide', description: '', unitOfMeasure: 'each', currentUnitCost: '85' });
    expect(m.name).toBe('Veg-Tan Hide');
    const n = app.materialService.create({ name: '  brass  buckle UV ', description: '', unitOfMeasure: 'each', currentUnitCost: '5' });
    expect(n.name).toBe('Brass Buckle UV');
  });

  it('a product name is capitalised on create and on update', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput({ name: 'leather belt' }));
    expect(p.name).toBe('Leather Belt');
    expect(app.productService.update(p.id, { ...productInput(), name: 'card holder' }).name).toBe('Card Holder');
  });

  it('a client name is capitalised on create and on update, and a letter after an apostrophe is kept as typed', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput({ name: 'anande oberholzer' }));
    expect(c.name).toBe('Anande Oberholzer');
    expect(app.customerService.update(c.id, { ...customerInput(), name: "thandi o'neil" }).name).toBe("Thandi O'neil");
  });
});
