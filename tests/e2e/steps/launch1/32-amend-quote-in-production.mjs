// A quote that is In production can be amended with an "Edit quote" button; other issued quotes stay locked (#378).
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('an In production quote shows Edit quote, and saved changes keep it In production (#378)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Amend Client', companyName: '', phone: '', email: '', billingAddress: '7 Road', shippingAddress: '' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-12-01', expiryDate: null, subject: 'Amend test', productionValue: '3', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Amend belt', description: '', unitLabel: 'each', quantity: '1', unitPrice: '90.00' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    await call('QuoteService', 'changeStatus', q.id, 'IN_PRODUCTION');
    await win.evaluate(id => { location.hash = `#/quotes/${id}`; }, q.id);
    await win.click('a:has-text("Edit quote")');
    await win.waitForSelector('.item-row input[aria-label="Unit price"]');
    assert.equal(await win.locator('#qb-customer').isDisabled(), true, 'the customer cannot change on an issued quote');
    assert.equal(await win.locator('button:has-text("Issue quote")').count(), 0, 'no Issue button while amending');
    await win.fill('.item-row input[aria-label="Unit price"]', '100');
    await win.click('button:has-text("Save changes")');
    await win.waitForTimeout(600);
    const after = await call('QuoteService', 'get', q.id);
    assert.equal(after.status, 'IN_PRODUCTION');
    assert.equal(after.finalTotal, '100.00');
    // Finish the job: a started job nearing its date opens the start-up window on the next launch (#343), which launch 3 must not see.
    await call('QuoteService', 'changeStatus', q.id, 'COMPLETED');
  });
}
