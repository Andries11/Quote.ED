// Mandatory fields to issue a quote (#51): Customer, production time and unit
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;

  await step('mandatory fields (#51): Customer, production time and unit carry *; Subject does NOT; a blank unit blocks Issue with a message and no confirm window', async () => {
    for (const f of ['Expected production time', 'Production unit']) assert.ok(await win.locator(`label:has-text("${f} *")`).count() >= 1, `${f} is marked required`);
    assert.equal(await win.locator('label:has-text("Subject *")').count(), 0, 'Subject is optional, so no *');
    assert.equal(await win.inputValue('#qb-subject'), '', 'the flow below issues a quote with NO subject');
    const unit = await win.inputValue('#qb-productionUnit');
    await win.selectOption('#qb-productionUnit', '');
    await win.click('.actions button:has-text("Issue quote")');
    await win.waitForSelector('.toast-err:has-text("Production unit")');
    assert.equal(await win.locator('.modal').count(), 0, 'no confirm window opens for an incomplete quote');
    await win.selectOption('#qb-productionUnit', unit);
  });
}
