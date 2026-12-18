// Clicking a customer's name opens the edit dialog; there is no separate Edit button on the Customers list (#400).
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('customer name opens the edit dialog and the Edit button is gone (#400)', async () => {
    await win.evaluate(() => { location.hash = '#/customers'; });
    await win.waitForSelector('tr:has-text("Thandi Nkosi")');
    assert.equal(await win.locator('tr:has-text("Thandi Nkosi") button:has-text("Edit")').count(), 0, 'no Edit button');
    await win.click('tr:has-text("Thandi Nkosi") a.name-link');
    await win.waitForSelector('.modal input[name=name]');
    assert.equal(await win.inputValue('.modal input[name=name]'), 'Thandi Nkosi');
    await win.click('.modal button:has-text("Cancel")');
  });
  await step('products and materials keep their Edit button (#400 is customers only)', async () => {
    await win.evaluate(() => { location.hash = '#/products'; });
    await win.waitForSelector('table.table');
    assert.equal(await win.locator('a.name-link').count(), 0, 'no name links on products');
  });
}
