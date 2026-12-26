// #177 (owner: "ask before saving"): editing a customer who has quotes or invoices asks first, because every change reaches all their documents (#376).
//   K1 A customer with a quote: Save shows the question; Cancel saves nothing. K2 Confirming saves. K3 A customer with no documents saves without a question.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  let withDoc, without;

  await step('K1 saving a customer who has a quote asks first; Cancel saves nothing (#177)', async () => {
    withDoc = await call('CustomerService', 'create', { name: 'Ask Anna', phone: '082 111 0001' });
    without = await call('CustomerService', 'create', { name: 'Ask Nobody', phone: '082 111 0002' });
    await call('QuoteService', 'createDraft', { customerId: withDoc.id, quoteDate: '2026-11-28', expiryDate: null, subject: 'Ask', productionValue: '1', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Strap', description: '', unitLabel: 'each', quantity: '1', unitPrice: '10' }] });
    await win.click('nav a:has-text("Customers")');
    await win.fill('input[type=search]', 'Ask Anna');
    await win.click('tr:has-text("Ask Anna") button:has-text("Edit")');
    await win.fill('.modal input[name="phone"]', '082 111 9999');
    await win.waitForTimeout(2500);
    assert.equal((await call('CustomerService', 'get', withDoc.id)).phone, '082 111 0001', 'no silent autosave for a customer with documents');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('.modal:has-text("Change this customer everywhere?")');
    await win.click('.modal:has-text("Change this customer everywhere?") button:has-text("Cancel")');
    assert.equal((await call('CustomerService', 'get', withDoc.id)).phone, '082 111 0001');
  });
  await step('K2 confirming saves the change (#177)', async () => {
    await win.click('.modal button:has-text("Save")');
    await win.click('.modal:has-text("Change this customer everywhere?") button:has-text("Save the change")');
    await win.waitForFunction(() => !document.querySelector('.modal'));
    assert.equal((await call('CustomerService', 'get', withDoc.id)).phone, '082 111 9999');
  });
  await step('K3 a customer with no quotes or invoices saves without a question (#177)', async () => {
    await win.fill('input[type=search]', 'Ask Nobody');
    await win.click('tr:has-text("Ask Nobody") button:has-text("Edit")');
    await win.fill('.modal input[name="phone"]', '082 111 8888');
    await win.click('.modal button:has-text("Save")');
    await win.waitForFunction(() => !document.querySelector('.modal'));
    assert.equal((await call('CustomerService', 'get', without.id)).phone, '082 111 8888');
  });
}
