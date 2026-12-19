// Ticket #420: Join can take up to 12 s, and a second click started a second join. While Join (or Start) runs, both buttons are off.
// No PC answers this code on the CI runner, so the join ends as "not found" after its 12 s search and changes nothing.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('Join and Start are off while a join runs, and on again when it ends (#420)', async () => {
    await win.waitForSelector('#sync-join');
    await win.fill('#sync-code', 'K7QM-3XRD-9PWA');
    await win.click('#sync-join');
    await win.waitForSelector('#sync-join:disabled');
    assert.equal(await win.isDisabled('#sync-start'), true);
    await win.waitForSelector('#sync-message:has-text("No PC with this code was found")', { timeout: 30000 });
    assert.equal(await win.isDisabled('#sync-join'), false);
    assert.equal(await win.isDisabled('#sync-start'), false);
    assert.equal(await win.evaluate(() => window.lq.call('SyncService', 'status').then(r => r.value.setUp)), false);
  });
}
