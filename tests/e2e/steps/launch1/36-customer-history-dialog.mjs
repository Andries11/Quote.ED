// Owner design (#400, #402): clicking a customer's name opens a read-only History dialog; Edit and Deactivate buttons stay.
// Quote rows offer Preview and Download, plus Edit only while DRAFT, ACCEPTED (To do) or IN_PRODUCTION. Invoice rows: Preview and Download only.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('customer keeps Edit and Deactivate buttons (owner design, #400)', async () => {
    await win.evaluate(() => { location.hash = '#/customers'; });
    await win.waitForSelector('tr:has-text("Thandi Nkosi")');
    assert.equal(await win.locator('tr:has-text("Thandi Nkosi") button:has-text("Edit")').count(), 1);
    assert.equal(await win.locator('tr:has-text("Thandi Nkosi") button:has-text("Deactivate")').count(), 1);
  });
  await step('name opens the history dialog; invoiced quote and invoice have no Edit (#402)', async () => {
    await win.click('tr:has-text("Thandi Nkosi") a.name-link');
    await win.waitForSelector('.modal li[data-quote="QT-000001"]');
    await win.waitForSelector('.modal li[data-invoice="INV-000001"]');
    for (const sel of ['li[data-quote="QT-000001"]', 'li[data-invoice="INV-000001"]']) {
      assert.equal(await win.locator(`.modal ${sel} button:has-text("Preview")`).count(), 1, `${sel} Preview`);
      assert.equal(await win.locator(`.modal ${sel} button:has-text("Download")`).count(), 1, `${sel} Download`);
      assert.equal(await win.locator(`.modal ${sel} a:has-text("Edit")`).count(), 0, `${sel} has no Edit (INVOICED is locked)`);
    }
    await win.click('.modal button:has-text("Close")');
  });
  await step('clicking the row (not a button) also opens the dialog', async () => {
    await win.click('tr:has-text("Thandi Nkosi") td:nth-child(2)');
    await win.waitForSelector('.modal li[data-quote="QT-000001"]');
    await win.click('.modal button:has-text("Close")');
  });
}
