// Owner decision (#402): "To do" = ACCEPTED. A quote in To do can be edited (items added/removed) from its detail page and from the customer history dialog; status and number stay.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('an ACCEPTED (To do) quote is editable from the customer history dialog and keeps its status (#402)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Todo Client', companyName: '', phone: '', email: '', billingAddress: '8 Road', shippingAddress: '' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-12-01', expiryDate: null, subject: 'To do test', productionValue: '3', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Todo belt', description: '', unitLabel: 'each', quantity: '3', unitPrice: '450.00' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    // Step 36 leaves the app on #/customers, so setting the same hash again would not reload the list: go elsewhere first.
    await win.evaluate(() => { location.hash = '#/products'; });
    await win.waitForTimeout(300);
    await win.evaluate(() => { location.hash = '#/customers'; });
    await win.waitForSelector('tr:has-text("Todo Client")');
    await win.click('tr:has-text("Todo Client") a.name-link');
    await win.waitForSelector(`.modal li[data-quote="${q.quoteNumber}"] a:has-text("Edit")`);
    await win.click(`.modal li[data-quote="${q.quoteNumber}"] a:has-text("Edit")`);
    await win.waitForSelector('.item-row input[aria-label="Unit price"]');
    await win.fill('.item-row input[aria-label="Unit price"]', '500');
    await win.click('button:has-text("Save changes")');
    await win.waitForTimeout(600);
    const after = await call('QuoteService', 'get', q.id);
    assert.equal(after.status, 'ACCEPTED');
    assert.equal(after.quoteNumber, q.quoteNumber);
    assert.equal(after.finalTotal, '1500.00', '3 x R500 = R1,500.00');
  });
}
