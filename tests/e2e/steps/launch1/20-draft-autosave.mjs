// Quotes (#242, owner request): a quote you started is saved as a Draft when you leave it (so it shows in the Quotes list and
// "New quote" opens blank), and starting a new quote for a customer who already has a draft asks whether to carry on with it.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  let client;
  await step('leaving a started quote saves it as a Draft in the list, and New quote opens blank (#242)', async () => {
    client = await call('CustomerService', 'create', { name: 'Draft Client', companyName: '', phone: '', email: '', billingAddress: '1 Road', shippingAddress: '' });
    await win.click('nav a:has-text("Quotes")');
    await win.click('a:has-text("New quote"), button:has-text("New quote")');
    await win.waitForSelector('#qb-customer');
    await win.selectOption('#qb-customer', String(client.id));
    await win.fill('.item-row input[aria-label=Item]', 'Draft belt');
    await win.fill('.item-row input[aria-label="Unit price"]', '100');
    await win.click('nav a:has-text("Products")'); await win.waitForSelector('h1:has-text("Products")');
    await win.click('nav a:has-text("Quotes")');
    await win.waitForSelector('tr:has-text("Draft Client")');
    assert.match(await win.locator('tr', { hasText: 'Draft Client' }).first().innerText(), /Draft/i);
    await win.click('a:has-text("New quote"), button:has-text("New quote")');
    await win.waitForSelector('#qb-customer');
    assert.equal(await win.inputValue('.item-row input[aria-label=Item]'), '');
    assert.equal(await win.inputValue('#qb-customer'), '');
  });

  await step('choosing that customer on a new quote asks, and both answers work (#242)', async () => {
    await win.selectOption('#qb-customer', String(client.id));
    await win.waitForSelector('.modal:has-text("already has a draft quote")');
    await win.click('.modal button:has-text("Start a new quote")');
    assert.equal(await win.locator('.modal').count(), 0);
    await win.selectOption('#qb-customer', ''); await win.selectOption('#qb-customer', String(client.id));
    assert.equal(await win.locator('.modal').count(), 0, 'asked only once per customer on a form');
    // A fresh form asks again; this time carry on with the draft.
    await win.click('nav a:has-text("Dashboard")'); await win.click('nav a:has-text("Quotes")');
    await win.click('a:has-text("New quote"), button:has-text("New quote")'); await win.waitForSelector('#qb-customer');
    await win.selectOption('#qb-customer', String(client.id));
    await win.click('.modal button:has-text("Carry on with")');
    await win.waitForSelector('h1:has-text("Edit quote")');
    assert.equal(await win.inputValue('.item-row input[aria-label=Item]'), 'Draft belt');
  });
}
