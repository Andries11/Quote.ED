// #483 (owner request): Customers > Find duplicates lists customers with the same cell and email; nothing merges until the owner confirms.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  let keep, dupe;

  await step('two customers with the same cell and email (typed differently) are listed as one group (#483)', async () => {
    keep = await call('CustomerService', 'create', { name: 'Merge Mia', phone: '071 900 1234', email: 'mia.merge@example.com' });
    dupe = await call('CustomerService', 'create', { name: 'M Merge', phone: '+27 71 900 1234', email: 'MIA.merge@Example.com' });
    await win.click('nav a:has-text("Customers")');
    await win.click('button:has-text("Find duplicates")');
    await win.waitForSelector('.modal li[data-customer="Merge Mia"]');
    assert.equal(await win.locator('.modal li[data-customer="M Merge"]').count(), 1);
  });
  await step('Cancel on the confirmation changes nothing; Merge deactivates the other customer (#483)', async () => {
    await win.click('.modal button:has-text("Merge this group")');
    await win.waitForSelector('.modal:has-text("Merge customers")');
    await win.click('.modal:has-text("Merge customers") button:has-text("Cancel")');
    assert.equal((await call('CustomerService', 'get', dupe.id)).active, true, 'nothing merged without the confirmation');
    await win.click('.modal button:has-text("Merge this group")');
    await win.click('.modal:has-text("Merge customers") button:has-text("Merge")');
    await win.waitForSelector('.modal [data-empty="duplicates"]');
    assert.equal((await call('CustomerService', 'get', dupe.id)).active, false);
    assert.equal((await call('CustomerService', 'get', keep.id)).active, true);
    await win.click('.modal button:has-text("Close")');
  });
}
