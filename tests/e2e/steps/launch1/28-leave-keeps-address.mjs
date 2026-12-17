// Leaving a new quote that is saved as a draft keeps the address of the page you went to (#341); Save draft on a new quote
// still moves the address to the saved draft, because you stay on that screen (#242).
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  const hash = () => win.evaluate(() => location.hash);
  const startQuote = async (customerId, item) => {
    await win.click('nav a:has-text("Quotes")');
    await win.click('a:has-text("New quote"), button:has-text("New quote")');
    await win.waitForSelector('#qb-customer');
    await win.selectOption('#qb-customer', String(customerId));
    await win.fill('.item-row input[aria-label=Item]', item);
    await win.fill('.item-row input[aria-label="Unit price"]', '90');
  };
  const draftOf = async customerId => (await call('QuoteService', 'search', '', 'DRAFT')).filter(q => q.customerId === customerId);

  await step('leaving a started new quote for Products: the address is Products, and the draft\'s own address opens the draft (#341)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Address Client', companyName: '', phone: '', email: '', billingAddress: '3 Road', shippingAddress: '' });
    await startQuote(c.id, 'Address belt');
    await win.click('nav a:has-text("Products")'); await win.waitForSelector('h1:has-text("Products")');   // the screen changes only after leaving has saved
    assert.equal(await hash(), '#/products', 'the address is the page on screen');
    const [draft] = await draftOf(c.id);
    assert.ok(draft, 'set-up: leaving saved the quote as a draft (#242)');
    await win.evaluate(id => { location.hash = `#/quotes/${id}/edit`; }, draft.id);
    await win.waitForSelector('#qb-customer');
    assert.equal(await win.inputValue('.item-row input[aria-label=Item]'), 'Address belt', 'the draft opened');
  });

  await step('Save draft on a new quote moves the address to the saved draft, which stays on screen (#242)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Save Address Client', companyName: '', phone: '', email: '', billingAddress: '4 Road', shippingAddress: '' });
    await startQuote(c.id, 'Saved belt');
    await win.click('button:has-text("Save draft")');
    await win.waitForSelector('.toast-ok:has-text("saved")');
    const [draft] = await draftOf(c.id);
    assert.equal(await hash(), `#/quotes/${draft.id}/edit`);
    assert.equal(await win.inputValue('.item-row input[aria-label=Item]'), 'Saved belt', 'still the same screen');
    await win.click('nav a:has-text("Dashboard")'); await win.waitForSelector('h1:has-text("Dashboard")');
  });
}
