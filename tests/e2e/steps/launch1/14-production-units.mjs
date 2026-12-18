// Settings > Production units: the one master list (#174). Units are added, renamed and removed there; the quote drop-down only offers that list.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step, shot } = t;

  await step('Settings lists days, weeks and months; a new unit can be added, renamed and removed (#174)', async () => {
    await win.evaluate(() => { location.hash = '#/settings'; });
    await win.waitForSelector('#unit-list .unit-row');
    const names = async () => (await win.locator('#unit-list .unit-name').allTextContents());
    assert.deepEqual((await names()).slice(0, 3), ['days', 'weeks', 'months']);
    await win.fill('#unit-new', 'fortnights');
    await win.click('#unit-add');
    await win.waitForSelector('#unit-list .unit-row[data-unit="fortnights"]');
    await win.click('#unit-list .unit-row[data-unit="fortnights"] button:has-text("Rename")');
    await win.fill('.modal input[name=unit]', 'two weeks');
    await win.click('.modal button:has-text("Rename")');
    await win.waitForSelector('#unit-list .unit-row[data-unit="two weeks"]');
    await shot(win, 'settings-production-units');
    await win.click('#unit-list .unit-row[data-unit="two weeks"] button:has-text("Remove")');
    await win.click('.modal button:has-text("Remove")');
    await win.waitForSelector('#unit-list .unit-row[data-unit="two weeks"]', { state: 'detached' });
  });

  await step('the quote builder offers the list as a drop-down, and production time is a number field (#174)', async () => {
    await win.evaluate(() => { location.hash = '#/quotes/new'; });
    await win.waitForSelector('#qb-productionUnit');
    assert.equal(await win.evaluate(() => document.querySelector('#qb-productionUnit').tagName), 'SELECT', 'the unit cannot be typed');
    assert.equal(await win.getAttribute('#qb-productionValue', 'type'), 'number');
    const offered = await win.locator('#qb-productionUnit option').allTextContents();
    assert.deepEqual(offered.filter(o => ['days', 'weeks', 'months'].includes(o)), ['days', 'weeks', 'months']);
  });
}
