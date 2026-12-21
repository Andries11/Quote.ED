// Business settings follow the main PC (#458). On this CI machine the app is either in no group or the one that started it, so the
// settings are editable; the read-only screen of a PC that joined needs a second PC and is tested by hand (TEST 35, #446).
//   R1 on the PC that started the group the business settings are editable and there is no "set on the main PC" note
//   R2 the Sync status says the settings are not locked
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('on the PC that started the group, business settings stay editable (#458)', async () => {
    await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")');
    await win.evaluate(() => { location.hash = '#/settings'; }); await win.waitForSelector('input[name=phone]');
    assert.equal(await win.isDisabled('input[name=phone]'), false);
    assert.equal(await win.locator('#settings-locked').count(), 0);
    assert.equal(await win.locator('button:has-text("Save settings")').count(), 1);
    const s = (await win.evaluate(() => window.lq.call('SyncService', 'status'))).value;
    assert.equal(s.settingsLocked, false);
  });
}
