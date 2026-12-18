// Job cards (#199, owner requests): a job in production can go back to To do, where it shows no start or finish date (the stored date is kept in the
// database, not shown); starting it again shows the new dates. Clicking a card opens the quote with its full details.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  const localDay = (plusDays = 0) => { const d = new Date(); d.setDate(d.getDate() + plusDays); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const column = status => win.locator(`.board-col[data-status="${status}"]`);
  const card = text => win.locator('.job-card', { hasText: text });
  const board = async () => { await win.click('nav a:has-text("Help")'); await win.waitForSelector('h1:has-text("Help")'); await win.click('nav a:has-text("Job cards")'); await win.waitForSelector('#job-board .board-col'); };

  let q;
  await step('a started job moved back to To do shows no start or finish date, keeps the date in the database, and shows new dates when started again (#199)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Back Customer', companyName: 'Back Co', phone: '', email: '', billingAddress: '2 Back Rd', shippingAddress: '' });
    q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-11-24', expiryDate: null, subject: 'Back and forth', productionValue: '1', productionUnit: 'weeks', discountType: 'NONE', discountValue: '0', notes: 'Some notes', terms: '',
      items: [{ productId: null, name: 'First item', description: 'Hand stitched', unitLabel: 'each', quantity: '2', unitPrice: '50.00' }, { productId: null, name: 'Second item', description: '', unitLabel: 'each', quantity: '1', unitPrice: '25.00' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    await board();
    await card('Back and forth').locator('button:has-text("Start production")').click();
    await column('IN_PRODUCTION').locator('.job-card', { hasText: 'Back and forth' }).waitFor();
    let text = await card('Back and forth').innerText();
    assert.match(text, new RegExp(`Started\\s+${localDay(0)}`)); assert.match(text, new RegExp(`Finish by\\s+${localDay(7)}`));

    await card('Back and forth').locator('button:has-text("Back to To do")').click();
    await column('ACCEPTED').locator('.job-card', { hasText: 'Back and forth' }).waitFor();
    text = await card('Back and forth').innerText();
    assert.doesNotMatch(text, /Started|Finish by/, 'no start or finish date while back in To do');
    assert.match(text, /Not started yet/);
    const stored = await call('QuoteService', 'get', q.id);
    assert.equal(stored.status, 'ACCEPTED', 'the quote itself is back to Accepted');
    assert.equal(stored.startedAt, localDay(0), 'the earlier start date is not deleted from the database');

    await card('Back and forth').locator('button:has-text("Start production")').click();
    await column('IN_PRODUCTION').locator('.job-card', { hasText: 'Back and forth' }).waitFor();
    text = await card('Back and forth').innerText();
    assert.match(text, new RegExp(`Started\\s+${localDay(0)}`), 'dates show again after starting again'); assert.match(text, new RegExp(`Finish by\\s+${localDay(7)}`));
  });

  await step('dragging an In production card back to To do works too; a Completed card cannot go back', async () => {
    await board();
    await card('Back and forth').dragTo(column('ACCEPTED'));
    await column('ACCEPTED').locator('.job-card', { hasText: 'Back and forth' }).waitFor();
    assert.equal((await call('QuoteService', 'get', q.id)).status, 'ACCEPTED');
    await card('Back and forth').locator('button:has-text("Start production")').click();
    await column('IN_PRODUCTION').locator('.job-card', { hasText: 'Back and forth' }).waitFor();
    await card('Back and forth').locator('button:has-text("Mark completed")').click();
    await column('COMPLETED').locator('.job-card', { hasText: 'Back and forth' }).waitFor();
    assert.equal(await card('Back and forth').locator('button:has-text("Back to To do")').count(), 0, 'no way back from Completed');
    await card('Back and forth').dragTo(column('ACCEPTED'));
    await win.waitForTimeout(400);
    assert.equal((await call('QuoteService', 'get', q.id)).status, 'COMPLETED', 'a drop on To do is refused');
  });

  await step('clicking a card opens the quote with its full details', async () => {
    await board();
    await card('Back and forth').locator('.job-row', { hasText: 'Client' }).click();        // not the title link: anywhere on the card
    await win.waitForSelector(`h1:has-text("${q.quoteNumber}")`);
    const page = await win.locator('main').innerText();
    for (const expected of ['Back Customer', 'Back and forth', 'Expected production', 'First item', 'Second item', 'Hand stitched', 'Some notes', 'Total']) assert.ok(page.includes(expected), `the quote page shows "${expected}"`);
    assert.match(page, /R125\.00/, '2 x R50 + R25 = R125.00');
    await board();
    await card('Back and forth').locator('button:has-text("Preview invoice")').click();         // a button on the card does its own job and does not open the quote
    await win.waitForSelector('.modal:has-text("Create the invoice now?")');
    await win.click('.modal button:has-text("Cancel")');
    assert.equal(await win.locator('h1:has-text("Job cards")').count(), 1, 'still on the board');
  });
}
