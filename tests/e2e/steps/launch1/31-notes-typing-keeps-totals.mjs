// Typing in Notes or Terms must not empty and refill the totals box, which made the screen jump up and down (#373).
// Notes and terms do not change any figure, so nothing about the totals box may change while typing there.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('typing in Notes leaves the totals box untouched (#373)', async () => {
    await win.click('nav a:has-text("Quotes")');
    await win.click('a:has-text("New quote"), button:has-text("New quote")');
    await win.waitForSelector('#qb-customer');
    await win.fill('.item-row input[aria-label=Item]', 'Jump belt');
    await win.fill('.item-row input[aria-label="Unit price"]', '90');
    await win.waitForSelector('.totals-host:has-text("90.00")');            // the final figures are showing (1 x 90), so no recalculation is still pending
    await win.evaluate(() => { window.__totalsChanges = 0; new MutationObserver(m => { window.__totalsChanges += m.length; }).observe(document.querySelector('.totals-host'), { childList: true, subtree: true }); });
    await win.locator('textarea').first().pressSequentially('Thank you for your order', { delay: 20 });
    await win.waitForTimeout(600);                                           // longer than the 250 ms wait before totals are recalculated
    assert.equal(await win.evaluate(() => window.__totalsChanges), 0, 'the totals box was not emptied or refilled while typing notes');
    await win.click('nav a:has-text("Quotes")');                              // leaves (saves the unsaved draft, as the other steps do)
  });
}
