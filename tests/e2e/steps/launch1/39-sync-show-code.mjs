// Ticket #421, owner decision (19 Dec 2026): "show the code on request". The group's code stays hidden until "Show code" is pressed, so it is not
// on screen or in a screenshot by accident; the choice holds while Settings stays open (the section redraws itself when the sync status changes),
// and the code is hidden again when the person comes back to Settings. Changing the code and removing a PC come later (#422).
import assert from 'node:assert/strict';

const HIDDEN = '••••-••••-••••';

export default async function (t) {
  const { win, step } = t;
  const status = () => win.evaluate(() => window.lq.call('SyncService', 'status').then(r => r.value));
  const codeText = async () => (await win.textContent('#sync-code-shown')).trim();
  const buttonText = async () => (await win.textContent('#sync-show-code')).trim();
  const open = async () => {
    await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")');
    await win.evaluate(() => { location.hash = '#/settings'; }); await win.waitForSelector('#sync-panel');
  };

  await step('the group code is nowhere on screen until "Show code"; "Hide code" hides it again (#421)', async () => {
    await open();
    await win.click('#sync-start');
    await win.click('.modal button:has-text("Start syncing")');
    await win.waitForSelector('#sync-show-code');
    const { code } = await status();
    assert.equal(await codeText(), HIDDEN);
    assert.equal(await win.evaluate(c => document.body.innerHTML.includes(c), code), false, 'the code is not anywhere on the screen');
    await win.click('#sync-show-code');
    assert.equal(await codeText(), code);
    assert.equal(await buttonText(), 'Hide code');
    await win.click('#sync-show-code');
    assert.equal(await codeText(), HIDDEN);
    assert.equal(await buttonText(), 'Show code');
  });

  await step('a shown code stays shown when the section redraws while Settings is open (#421)', async () => {
    const { code } = await status();
    await win.click('#sync-show-code');
    await win.click('#sync-toggle');                                          // sync off: the status changes, so the section is drawn again
    await win.waitForSelector('#sync-now[disabled]');                         // only the redrawn section has "Sync now" switched off
    assert.equal(await codeText(), code);
    assert.equal(await buttonText(), 'Hide code');
  });

  await step('the code is hidden again when the person comes back to Settings (#421)', async () => {
    await open();
    await win.waitForSelector('#sync-show-code');
    assert.equal(await codeText(), HIDDEN);
    assert.equal(await buttonText(), 'Show code');
  });

  await step('leaving the group again, so the steps after this one start without a group', async () => {
    await win.click('#sync-leave');
    await win.click('.modal button:has-text("Leave")');
    await win.waitForSelector('#sync-start');
    assert.equal((await status()).setUp, false);
  });
}
