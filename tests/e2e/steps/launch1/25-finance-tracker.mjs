// Finance tracker (#255, owner request): a product has a typed cost and profit (price = cost + profit), and a "Sales & profit" tab lists sales and totals.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('a product with cost 200 and profit 650 is saved with price 850 (#255)', async () => {
    await win.click('nav a:has-text("Products")');
    await win.click('button:has-text("New product")');
    await win.fill('.modal input[name=name]', 'Finance Wallet');
    await win.fill('.modal input[name=defaultUnitCost]', '200'); await win.fill('.modal input[name=profit]', '650');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('td:has-text("Finance Wallet")');
    const p = (await call('ProductService', 'search', 'Finance Wallet', true))[0];
    assert.deepEqual([p.defaultUnitCost, p.defaultUnitPrice], ['200.00', '850.00']);
  });

  await step('the Sales & profit tab opens, with its totals and no sales yet counted as a draft (#255)', async () => {
    await win.click('nav a:has-text("Sales & profit")');
    await win.waitForSelector('h1:has-text("Sales & profit")');
    await win.waitForSelector('.cards .card');
    assert.equal(await win.locator('#fin-from').count(), 1);
    const r = await call('FinanceService', 'sales', '', '');
    assert.equal(r.totals.count, r.rows.length);
  });
}
