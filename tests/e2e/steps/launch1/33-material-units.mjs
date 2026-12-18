// Settings > Material units: the master list of units for materials (#387). Units are added, renamed and removed there; the Materials form offers that list.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step, shot } = t;

  await step('Settings lists each, meter and pair; a new unit can be added, renamed and removed (#387)', async () => {
    await win.evaluate(() => { location.hash = '#/settings'; });
    await win.waitForSelector('#material-unit-list .unit-row');
    const names = async () => (await win.locator('#material-unit-list .unit-name').allTextContents());
    const first = await names();
    for (const u of ['each', 'meter', 'pair']) assert.ok(first.includes(u), `${u} is offered`);
    await win.fill('#material-unit-new', 'roll');
    await win.click('#material-unit-add');
    await win.waitForSelector('#material-unit-list .unit-row[data-material-unit="roll"]');
    await win.click('#material-unit-list .unit-row[data-material-unit="roll"] button:has-text("Rename")');
    await win.fill('.modal input[name=unit]', 'big roll');
    await win.click('.modal button:has-text("Rename")');
    await win.waitForSelector('#material-unit-list .unit-row[data-material-unit="big roll"]');
    await shot(win, 'settings-material-units');
    await win.click('#material-unit-list .unit-row[data-material-unit="big roll"] button:has-text("Remove")');
    await win.click('.modal button:has-text("Remove")');
    await win.waitForSelector('#material-unit-list .unit-row[data-material-unit="big roll"]', { state: 'detached' });
  });

  await step('production units are still their own list (#387)', async () => {
    assert.ok(await win.locator('#unit-list .unit-row[data-unit="days"]').count() > 0, 'days is still a production unit');
  });
}
