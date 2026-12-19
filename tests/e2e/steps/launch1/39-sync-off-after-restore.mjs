// Ticket #415 with the owner decision (19 Dec 2026, "switch sync off"): restoring a backup on a PC in a sync group switches sync off there and
// keeps the group and its code; the restore question and the Sync screen say so; switching sync on again asks first, because the restored data
// is then copied to the other PCs, and Cancel changes nothing. The step backs up the data as it is now, so restoring that backup changes no
// data, and it leaves the group at the end, so the steps after it start as before.
import assert from 'node:assert/strict';
import { join } from 'node:path';

export default async function (t) {
  const { win, app, step, userData, stubSave } = t;
  const status = () => win.evaluate(() => window.lq.call('SyncService', 'status').then(r => r.value));
  const openSettings = async () => {
    await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")');
    await win.evaluate(() => { location.hash = '#/settings'; }); await win.waitForSelector('#sync-panel');
  };

  await step('a restore on a PC in a sync group switches sync off, keeps the group and code, and the Sync screen says why (#415)', async () => {
    await openSettings();
    await win.click('#sync-start');
    await win.click('.modal button:has-text("Start syncing")');
    await win.waitForSelector('#sync-code-shown');
    const code = (await status()).code;

    const backup = join(userData, 'e2e-sync-restore.sqlite');
    await stubSave(backup);
    await win.click('nav a:has-text("Backup & restore")');
    await win.click('button:has-text("Create backup")');
    await win.click('.modal button:has-text("Choose where to save")');
    await win.waitForSelector('.toast-ok:has-text("e2e-sync-restore.sqlite")');
    await app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
      dialog.showMessageBox = async () => ({ response: 0 });
    }, backup);
    await win.click('button:has-text("Restore backup")');
    assert.match(await win.textContent('.modal'), /If this PC syncs with other PCs, sync is switched off here\./, 'the restore question says so');
    await win.click('.modal button:has-text("Yes, replace my data")');
    await win.waitForSelector('h1:has-text("Dashboard")');

    assert.deepEqual(await status().then(s => [s.setUp, s.on, s.restored, s.code]), [true, false, true, code]);
    await openSettings();
    await win.waitForSelector('#sync-restored:has-text("Sync was switched off on this PC because a backup was restored.")');
    assert.equal(await win.isChecked('#sync-toggle'), false);
  });

  await step('switching sync on again asks first: Cancel keeps it off with the notice; confirming switches it on and clears the notice (#415)', async () => {
    await win.click('#sync-toggle');
    await win.waitForSelector('.modal:has-text("If you switch it on again, the restored data is copied to the other PCs.")');
    await win.click('.modal button:has-text("Cancel")');
    await win.waitForSelector('.modal', { state: 'detached' });
    assert.equal(await win.isChecked('#sync-toggle'), false);
    assert.deepEqual(await status().then(s => [s.on, s.restored]), [false, true]);
    await win.waitForSelector('#sync-restored');

    await win.click('#sync-toggle');
    await win.click('.modal button:has-text("Switch sync on")');
    await win.waitForFunction(() => window.lq.call('SyncService', 'status').then(r => r.value.on === true && r.value.restored === false));
    await win.waitForSelector('#sync-restored', { state: 'detached' });
    assert.equal(await win.isChecked('#sync-toggle'), true);

    await win.click('#sync-leave');
    await win.click('.modal button:has-text("Leave")');
    await win.waitForSelector('#sync-start');
    assert.equal((await status()).setUp, false);
  });
}
