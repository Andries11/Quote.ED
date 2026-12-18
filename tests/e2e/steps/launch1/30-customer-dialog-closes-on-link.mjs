// Clicking a quote in the customer's History closes the Edit customer dialog and shows only the quote (#371, same idea as #343)
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('history link in the Edit customer dialog closes the dialog and shows the quote (#371)', async () => {
    await win.click('nav a:has-text("Customers")');
    await win.click('tr:has-text("Thandi Nkosi") button:has-text("Edit")');
    await win.click('.modal .history a:has-text("QT-000001")');
    await win.waitForSelector('#view h1:has-text("QT-000001")');
    assert.equal(await win.locator('.modal').count(), 0, 'the dialog closed, so the quote is not hidden behind it');
  });
}
