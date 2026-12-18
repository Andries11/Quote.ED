// A quote with an empty extra line (the kind "+ Add item" makes) is saved as a draft when you leave it or press Save draft,
// without that line and without an error; a half-filled line still gets the clear message (#336)
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  const clearToasts = () => win.evaluate(() => document.querySelectorAll('.toast').forEach(e => e.remove()));
  const errors = async () => (await win.locator('.toast-err').allInnerTexts()).join(' | ');

  let draftId;
  await step('leaving a new quote with one complete line and an empty extra line saves the draft without the empty line, and shows no error (#336)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Empty Line Client', companyName: '', phone: '', email: '', billingAddress: '2 Road', shippingAddress: '' });
    await win.click('nav a:has-text("Quotes")');
    await win.click('a:has-text("New quote"), button:has-text("New quote")');
    await win.waitForSelector('#qb-customer');
    assert.equal(await win.locator('.item-row').count(), 1, 'set-up: New quote opens with one line');
    await win.selectOption('#qb-customer', String(c.id));
    await win.fill('.item-row input[aria-label=Item]', 'Key fob');
    await win.fill('.item-row input[aria-label="Unit price"]', '80');
    await win.click('button:has-text("+ Add item")');
    assert.equal(await win.locator('.item-row').count(), 2, 'set-up: a second, empty line');
    await clearToasts();
    await win.click('nav a:has-text("Products")'); await win.waitForSelector('h1:has-text("Products")');
    await win.waitForSelector('.toast');                                     // leaving reports the outcome: saved, or why not
    assert.equal(await errors(), '', 'no error notice after leaving');
    const drafts = (await call('QuoteService', 'search', '', 'DRAFT')).filter(q => q.customerId === c.id);
    assert.equal(drafts.length, 1, 'the draft is in the database, so it is still there after the app is closed');
    draftId = drafts[0].id;
    const saved = await call('QuoteService', 'get', draftId);
    assert.deepEqual(saved.items.map(i => [i.productNameSnapshot, Number(i.unitPrice)]), [['Key fob', 80]], 'only the complete line was saved');
  });

  await step('Save draft with an empty extra line saves too; a line with only a description still says it needs a name (#336)', async () => {
    // Open the draft the way a user does: Quotes list, the draft, Edit draft.
    await win.click('nav a:has-text("Quotes")');
    await win.click('tr:has-text("Empty Line Client")');
    await win.click('a:has-text("Edit draft")');
    await win.waitForSelector('#qb-customer');
    assert.equal(await win.locator('.item-row').count(), 1, 'the saved draft has one line');
    await win.click('button:has-text("+ Add item")');
    await clearToasts();
    await win.click('button:has-text("Save draft")');
    await win.waitForSelector('.toast');
    assert.equal(await errors(), '', 'no error notice after Save draft');
    assert.equal((await call('QuoteService', 'get', draftId)).items.length, 1, 'the empty line was not saved');
    await win.locator('.item-row').nth(1).locator('input[aria-label=Description]').fill('Brown stitching');
    await clearToasts();
    await win.click('button:has-text("Save draft")');
    await win.waitForSelector('.toast-err:has-text("Item 2 needs a name.")');
  });
}
