// Ticket #384 (sync part 3) with the owner decisions on #380 and #385 and the CLAUDE.md network rule: sync is off until the owner starts or
// joins a group; Settings shows a code to type on the other PCs (hidden until "Show code", owner decision on #421); the first PC keeps its
// numbers; leaving keeps the data.
// No second PC exists on the CI runner, so "No other PC found yet" is the expected state.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const status = () => win.evaluate(() => window.lq.call('SyncService', 'status').then(r => r.value));
  const open = async () => {
    await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")');
    await win.evaluate(() => { location.hash = '#/settings'; }); await win.waitForSelector('#sync-panel');
  };

  await step('Settings has "Sync between PCs", and sync is off until started or joined (#384, CLAUDE.md network rule)', async () => {
    await open();
    await win.waitForSelector('#sync-start');
    await win.waitForSelector('#sync-join');
    const s = await status();
    assert.equal(s.setUp, false); assert.equal(s.on, false); assert.equal(s.code, null);
  });

  await step('a typed text that is not a code is refused with a plain message', async () => {
    await win.fill('#sync-code', 'hello');
    await win.click('#sync-join');
    await win.waitForSelector('#sync-message:has-text("That is not a sync code")');
    assert.equal((await status()).setUp, false);
  });

  await step('starting a group shows the code hidden until "Show code" (#421), then a 12-character code; keeps the usual numbers, and says no other PC is found yet', async () => {
    await win.click('#sync-start');
    await win.click('.modal button:has-text("Start syncing")');
    await win.waitForSelector('#sync-code-shown');
    assert.equal((await win.textContent('#sync-code-shown')).trim(), '••••-••••-••••', 'owner decision #421: the code stays hidden until Show code is pressed');
    await win.click('#sync-show-code');
    const code = (await win.textContent('#sync-code-shown')).trim();
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/, 'XXXX-XXXX-XXXX from the unambiguous alphabet');
    assert.equal(await win.isChecked('#sync-toggle'), true);
    assert.match(await win.textContent('#sync-letter'), /as before \(QT-000125 and so on\)/, 'owner decision #385: the first PC keeps its numbers');
    await win.waitForSelector('#sync-help:has-text("No other PC found yet")');
    assert.deepEqual(await status().then(s => [s.setUp, s.on, s.code, s.letter]), [true, true, code, '']);
  });

  await step('sync can be switched off and on again; the code stays', async () => {
    const code = (await status()).code;
    await win.click('#sync-toggle');
    await win.waitForFunction(() => window.lq.call('SyncService', 'status').then(r => r.value.on === false));
    await win.click('#sync-toggle');
    await win.waitForFunction(() => window.lq.call('SyncService', 'status').then(r => r.value.on === true));
    assert.equal((await status()).code, code);
  });

  await step('leaving the group goes back to Start and Join, and keeps the data', async () => {
    const before = await win.evaluate(() => window.lq.call('QuoteService', 'search', '').then(r => r.value.length));
    await win.click('#sync-leave');
    await win.click('.modal button:has-text("Leave")');
    await win.waitForSelector('#sync-start');
    assert.equal((await status()).setUp, false);
    assert.equal(await win.evaluate(() => window.lq.call('QuoteService', 'search', '').then(r => r.value.length)), before);
  });
}
