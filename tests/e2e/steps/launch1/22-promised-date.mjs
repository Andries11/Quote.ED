// Promised completion date (#248): a started job with a 1 day promise is already "nearing" its date, so the Dashboard, the quote screen
// and the Job card warn, and the quote shows the promised date. Before production starts the quote says the date is set when it starts.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('a started job nearing its promised date is flagged on the quote, the dashboard and the job card (#248)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Promise Client', companyName: '', phone: '', email: '', billingAddress: '1 Road', shippingAddress: '' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-12-01', expiryDate: null, subject: 'Promise test', productionValue: '1', productionUnit: 'days', discountType: 'NONE', discountValue: '0',
      items: [{ productId: null, name: 'Belt', description: '', unitLabel: 'each', quantity: '1', unitPrice: '100.00' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    await win.click('nav a:has-text("Help")'); await win.evaluate(id => { location.hash = `#/quotes/${id}`; }, q.id);
    await win.waitForSelector('.panel:has-text("Promised completion")');
    assert.match(await win.locator('.panel', { hasText: 'Promised completion' }).first().innerText(), /Promised completion\s+Set when production starts/);
    await call('QuoteService', 'changeStatus', q.id, 'IN_PRODUCTION');
    await win.click('nav a:has-text("Help")'); await win.evaluate(id => { location.hash = `#/quotes/${id}`; }, q.id);
    await win.waitForSelector('p.promise-soon');
    assert.match(await win.locator('p.promise-soon').first().innerText(), /Nearing the promised date: 1 day left \(promised \d{4}-\d{2}-\d{2}\)/);
    await win.click('nav a:has-text("Dashboard")');
    await win.waitForSelector('.promise-list li:has-text("Promise Client")');
    await win.click('nav a:has-text("Job cards")');
    await win.waitForSelector('.job-card p.promise-soon');
    // Finish the job so later steps (which expect no start-up window) are not affected by a job that is still nearing its date.
    await call('QuoteService', 'changeStatus', q.id, 'COMPLETED');
  });
}
