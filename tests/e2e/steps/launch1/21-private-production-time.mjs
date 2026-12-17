// Quote production time (#241, owner request): a new quote promises the customer 14 days; each line has a private production time
// taken from its product, which is stored on the quote line and never printed.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('a new quote promises 14 days and a line takes its product time privately (#241)', async () => {
    await call('ProductService', 'create', { name: 'Private Wallet', description: '', defaultUnitPrice: '200.00', unitLabel: 'each', defaultProductionValue: '4', defaultProductionUnit: 'days' });
    await win.click('nav a:has-text("Quotes")');
    await win.click('a:has-text("New quote"), button:has-text("New quote")');
    await win.waitForSelector('#qb-productionValue');
    assert.equal(await win.inputValue('#qb-productionValue'), '14');
    assert.equal(await win.inputValue('#qb-productionUnit'), 'days');
    await win.fill('.item-row input[aria-label=Item]', 'Private Wallet');
    assert.equal(await win.inputValue('input[aria-label="Our production time"]'), '4');
    assert.equal(await win.inputValue('#qb-productionValue'), '14', 'picking a product leaves the promise alone');
  });
}
