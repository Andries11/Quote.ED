// Customer address (#253, owner request): billing and shipping have the same fields as Business settings (street, suburb, city, province list, postal code).
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('the customer form has structured billing and shipping fields, and they are saved (#253)', async () => {
    await win.click('nav a:has-text("Customers")');
    await win.click('button:has-text("New customer")');
    await win.fill('.modal input[name=name]', 'Address Client');
    for (const p of ['billing', 'shipping']) {
      for (const k of ['Street', 'Suburb', 'City', 'PostalCode']) assert.equal(await win.locator(`.modal input[name=${p}${k}]`).count(), 1, `${p}${k}`);
      const provinces = await win.$$eval(`.modal select[name=${p}Province] option`, os => os.map(o => o.value).filter(Boolean));
      assert.equal(provinces.length, 9); assert.ok(provinces.includes('Gauteng'));
    }
    await win.fill('.modal input[name=billingStreet]', '1 Main Road'); await win.fill('.modal input[name=billingCity]', 'Pretoria');
    await win.selectOption('.modal select[name=billingProvince]', 'Gauteng'); await win.fill('.modal input[name=billingPostalCode]', '0002');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('td:has-text("Address Client")');
    const c = (await call('CustomerService', 'search', 'Address Client', true))[0];
    assert.deepEqual([c.billingStreet, c.billingCity, c.billingProvince, c.billingPostalCode], ['1 Main Road', 'Pretoria', 'Gauteng', '0002']);
  });
}
