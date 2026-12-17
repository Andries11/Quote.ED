// Clicking a job in the start-up window "Jobs nearing the promised date" closes the window and shows that job (#343, window from #248)
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('clicking a job in the start-up window closes the window and shows the job (#343)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Window Client', companyName: '', phone: '', email: '', billingAddress: '5 Road', shippingAddress: '' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-12-01', expiryDate: null, subject: 'Window test', productionValue: '1', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Belt', description: '', unitLabel: 'each', quantity: '1', unitPrice: '100.00' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    await call('QuoteService', 'changeStatus', q.id, 'IN_PRODUCTION');      // started today, promised tomorrow: nearing its date
    await win.reload();                                                     // the app's screen starts again, which is when the window opens
    await win.waitForSelector('.modal:has-text("Jobs nearing the promised date")');
    await win.click(`.modal .promise-list a:has-text("${q.quoteNumber}")`);
    await win.waitForSelector(`#view h1:has-text("${q.quoteNumber}")`);
    assert.equal(await win.locator('.modal').count(), 0, 'the window closed, so the job is not hidden behind it');
    await call('QuoteService', 'changeStatus', q.id, 'COMPLETED');           // so the window does not open at the next starts of this test run
  });
}
