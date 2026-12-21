// Business settings save quietly after the user pauses typing (#454), like the edit windows (#395). Requirements (ticket #454):
//   A1 a valid edit is saved about 1.5 s after the last keystroke, with no "Settings saved" message
//   A2 an edit that is not valid yet (a 2-digit account number) is not saved, and the Save settings button still says why
//   A3 an edit made just before leaving the screen is saved on leaving
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const load = async () => (await win.evaluate(() => window.lq.call('SettingsService', 'load'))).value;
  const open = async () => {
    await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")');
    await win.evaluate(() => { location.hash = '#/settings'; }); await win.waitForSelector('input[name=phone]');
  };
  const before = { phone: '', notes: '' };

  await step('a valid settings edit saves by itself, without a message (#454 A1)', async () => {
    await open();
    const s = await load(); before.phone = s.phone; before.notes = s.defaultNotes;
    await win.fill('input[name=phone]', '0831230000');
    assert.equal((await load()).phone, before.phone, 'not saved before the pause');
    await win.waitForTimeout(2500);
    assert.equal((await load()).phone, '0831230000', 'saved after the pause');
    assert.equal(await win.locator('.toast-ok:has-text("Settings saved")').count(), 0, 'a quiet save shows no message');
  });

  await step('an edit that is not valid yet is not saved, and Save settings says why (#454 A2)', async () => {
    await win.fill('input[name=bankAccountNumber]', '12');
    await win.waitForTimeout(2500);
    assert.notEqual((await load()).bankAccountNumber, '12', 'a 2-digit account number is never stored');
    await win.click('button:has-text("Save settings")');
    await win.waitForSelector('.toast-err:has-text("Account number")');
    await win.fill('input[name=bankAccountNumber]', '');
  });

  await step('an edit made just before leaving the screen is saved on leaving (#454 A3)', async () => {
    await win.fill('textarea[name=defaultNotes]', 'Autosave note');
    await win.evaluate(() => { location.hash = '#/dashboard'; });
    await win.waitForSelector('h1:has-text("Dashboard")');
    await win.waitForTimeout(500);
    assert.equal((await load()).defaultNotes, 'Autosave note');
  });

  await step('put the settings back as they were', async () => {
    await open();
    await win.fill('input[name=phone]', before.phone);
    await win.fill('textarea[name=defaultNotes]', before.notes);
    await win.click('button:has-text("Save settings")');
    await win.waitForSelector('.toast-ok:has-text("Settings saved")');
  });
}
