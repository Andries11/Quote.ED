// Delivery (#234, owner request): a customer can be set to Collection or Deliver by courier, a quote shows which, and Business settings holds the collection address
// (starting as 207 Marshall, Polokwane, Limpopo). Courier needs a shipping address before the quote can be issued.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); return r; };
  const ok = async (...a) => { const r = await call(...a); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  let courier;
  await step('the customer form offers Collection and Deliver by courier, and the choice is saved (#234)', async () => {
    await win.click('nav a:has-text("Customers")');
    await win.click('button:has-text("New customer")');
    await win.fill('.modal input[name=name]', 'Courier Client');
    const labels = await win.$$eval('.modal select[name=deliveryMethod] option', os => os.map(o => o.textContent));
    assert.ok(labels.some(l => /^Collection/.test(l)), JSON.stringify(labels));
    assert.ok(labels.some(l => /Deliver by courier/.test(l)), JSON.stringify(labels));
    await win.selectOption('.modal select[name=deliveryMethod]', 'COURIER');
    await win.fill('.modal textarea[name=shippingAddress]', '5 Harbour Rd\nDurban');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('td:has-text("Courier Client")');
    const list = await ok('CustomerService', 'search', 'Courier Client', true);
    courier = list[0];
    assert.equal(courier.deliveryMethod, 'COURIER');
  });

  await step('a new quote starts from the customer default, shows its delivery on the quote screen, and Courier without a shipping address cannot be issued (#234)', async () => {
    const draft = (customerId, deliveryMethod) => ok('QuoteService', 'createDraft', { customerId, quoteDate: '2026-12-01', expiryDate: null, subject: 'Delivery test', productionValue: '2', productionUnit: 'days', discountType: 'NONE', discountValue: '0', ...(deliveryMethod ? { deliveryMethod } : {}),
      items: [{ productId: null, name: 'Belt', description: '', unitLabel: 'each', quantity: '1', unitPrice: '100.00' }] });
    const q = await draft(courier.id);
    assert.equal(q.deliveryMethod, 'COURIER');
    await win.click('nav a:has-text("Help")'); await win.waitForSelector('h1:has-text("Help")');
    await win.evaluate(id => { location.hash = `#/quotes/${id}`; }, q.id);
    await win.waitForSelector('.panel:has-text("Delivery")');
    assert.match(await win.locator('.panel', { hasText: 'Delivery' }).first().innerText(), /Delivery\s+Deliver by courier/);

    const noAddress = await ok('CustomerService', 'create', { name: 'No Address', companyName: '', phone: '', email: '', billingAddress: '1 Road', shippingAddress: '' });
    const q2 = await draft(noAddress.id, 'COURIER');
    const refused = await call('QuoteService', 'issue', q2.id);
    assert.equal(refused.ok, false); assert.match(JSON.stringify(refused), /shipping address/i);
    const q3 = await draft(noAddress.id, 'COLLECTION');
    assert.equal((await ok('QuoteService', 'issue', q3.id)).status, 'ISSUED');
  });

  await step('Business settings holds the collection address, starting as the owner address (#234)', async () => {
    await win.click('nav a:has-text("Business settings")');
    await win.waitForSelector('textarea[name=collectionAddress]');
    assert.equal(await win.inputValue('textarea[name=collectionAddress]'), '207 Marshall, Polokwane, Limpopo');
  });
}
