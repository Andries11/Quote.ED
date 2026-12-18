// Job cards (#199): the board changes the REAL quote status, so every other screen agrees at once.
// Rules checked (dashboard rules from #88): "Accepted (not started)" and "In production" are separate tiles; a completed quote is in neither.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  // Always visit Help first: opening the screen we are already on does not rebuild it, and these checks need the screen freshly built from the database.
  const go = async (link, heading) => { await win.click('nav a:has-text("Help")'); await win.waitForSelector('h1:has-text("Help")'); await win.click(`nav a:has-text("${link}")`); await win.waitForSelector(`h1:has-text("${heading}")`); };
  const tile = async label => { await go('Dashboard', 'Dashboard'); await win.waitForSelector('.cards .card'); return Number(await win.locator('.cards .card', { has: win.locator('.muted', { hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`) }) }).locator('.card-n').textContent()); };
  const board = async () => { await go('Dashboard', 'Dashboard'); await go('Job cards', 'Job cards'); await win.waitForSelector('#job-board .board-col'); };
  const badge = async quote => { await go('Quotes', 'Quotes'); return (await win.locator('tbody tr', { hasText: quote.quoteNumber }).locator('.badge').textContent()).trim(); };

  await step('moving a card on the board changes the quote itself: quote page, quotes list, filter and dashboard all agree (#199)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Sync Customer', companyName: '', phone: '', email: '', billingAddress: '1 Sync Rd', shippingAddress: '' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-11-22', expiryDate: null, subject: 'Sync job', productionValue: '1', productionUnit: 'weeks', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Sync item', description: '', unitLabel: 'each', quantity: '1', unitPrice: '10.00' }] });
    await call('QuoteService', 'issue', q.id);

    const a0 = await tile('Accepted (not started)'), p0 = await tile('In production');
    await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');                               // accepted: it must appear in To do by itself
    assert.equal(await tile('Accepted (not started)'), a0 + 1);
    await board();
    assert.equal(await win.locator('.board-col[data-status="ACCEPTED"] .job-card', { hasText: 'Sync job' }).count(), 1, 'accepted quote is in To do automatically');

    // To do -> In production on the BOARD
    await win.locator('.job-card', { hasText: 'Sync job' }).locator('button:has-text("Start production")').click();
    await win.waitForSelector('.board-col[data-status="IN_PRODUCTION"] .job-card:has-text("Sync job")');
    assert.equal((await call('QuoteService', 'get', q.id)).status, 'IN_PRODUCTION', 'the quote in the database is In production');
    assert.equal(await badge(q), 'In production', 'Quotes list');
    await win.click(`tr:has-text("${q.quoteNumber}")`); await win.waitForSelector(`h1:has-text("${q.quoteNumber}")`);
    assert.match(await win.textContent('h1'), /In production/i, 'quote page badge');
    assert.equal(await win.locator('button:has-text("Mark completed")').count(), 1, 'the quote page now offers Mark completed');
    assert.equal(await win.locator('button:has-text("Start production")').count(), 0);
    assert.equal(await tile('Accepted (not started)'), a0, 'left the Accepted tile');
    assert.equal(await tile('In production'), p0 + 1, 'is in the In production tile');

    // In production -> Completed on the BOARD
    await board();
    await win.locator('.job-card', { hasText: 'Sync job' }).locator('button:has-text("Mark completed")').click();
    await win.waitForSelector('.board-col[data-status="COMPLETED"] .job-card:has-text("Sync job")');
    assert.equal((await call('QuoteService', 'get', q.id)).status, 'COMPLETED', 'the quote in the database is Completed');
    assert.equal(await badge(q), 'Completed', 'Quotes list');
    await win.selectOption('select[aria-label="Filter by status"]', 'COMPLETED');
    await win.waitForSelector(`tr:has-text("${q.quoteNumber}")`);                                 // found by the Completed filter
    await win.selectOption('select[aria-label="Filter by status"]', 'IN_PRODUCTION');
    await win.waitForTimeout(400);
    assert.equal(await win.locator(`tr:has-text("${q.quoteNumber}")`).count(), 0, 'no longer under the In production filter');
    await win.selectOption('select[aria-label="Filter by status"]', '');
    await win.click(`tr:has-text("${q.quoteNumber}")`); await win.waitForSelector(`h1:has-text("${q.quoteNumber}")`);
    assert.match(await win.textContent('h1'), /Completed/i, 'quote page badge');
    assert.equal(await win.locator('button:has-text("Convert to invoice")').count(), 1, 'a completed quote can be converted, as before');
    assert.equal(await win.locator('button:has-text("Mark completed")').count(), 0);
    assert.equal(await tile('In production'), p0, 'left the In production tile');
    assert.equal(await tile('Accepted (not started)'), a0, 'a completed quote is in neither tile (#88)');
    await go('Dashboard', 'Dashboard');
    assert.match(await win.locator('.two-col section', { hasText: 'Recent quotes' }).locator('li', { hasText: q.quoteNumber }).innerText(), /Completed/i, 'recent quotes on the dashboard show Completed');
  });

  await step('the other direction: a change made on the quote page shows on the board', async () => {
    const c = (await call('CustomerService', 'search', 'Sync Customer'))[0];
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-11-23', expiryDate: null, subject: 'Other way job', productionValue: '2', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Other item', description: '', unitLabel: 'each', quantity: '1', unitPrice: '10.00' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    await go('Quotes', 'Quotes');
    await win.click(`tr:has-text("${q.quoteNumber}")`); await win.waitForSelector(`h1:has-text("${q.quoteNumber}")`);
    await win.click('button:has-text("Start production")');
    await win.waitForSelector('h1:has-text("In production")');
    await board();
    assert.equal(await win.locator('.board-col[data-status="IN_PRODUCTION"] .job-card', { hasText: 'Other way job' }).count(), 1, 'started on the quote page, so in In production on the board');
    assert.match(await win.locator('.job-card', { hasText: 'Other way job' }).innerText(), /Started\s+\d{4}-\d{2}-\d{2}/, 'with a start date too');
  });
}
