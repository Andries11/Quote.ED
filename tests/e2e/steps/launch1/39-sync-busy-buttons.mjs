// Ticket #420: Join can take up to 12 s, and a second click started a second join. While Join (or Start) runs, both buttons are off.
// No PC answers this code on the CI runner, so the join ends as "not found" after its 12 s search and changes nothing.
// Ticket #544: the step used to wait for `#sync-join:disabled`. That state lasts only as long as the search, so a join that ends at once (for
// example a failed network start on a runner, which the app reports as "not found") was missed and the wait ran out its 30 s. Now the code is
// typed, Join is clicked and the buttons are read in ONE page task, right after the click, so the check does not depend on how long the search takes.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('Join and Start are off while a join runs, and on again when it ends (#420)', async () => {
    await win.waitForSelector('#sync-join');
    const during = await win.evaluate(() => {
      const code = document.querySelector('#sync-code'), join = document.querySelector('#sync-join'), start = document.querySelector('#sync-start');
      code.value = 'K7QM-3XRD-9PWA';
      join.click();
      return { join: join.disabled, start: start.disabled };
    });
    assert.deepEqual(during, { join: true, start: true });
    await win.waitForSelector('#sync-message:has-text("No PC with this code was found")', { timeout: 30000 });
    assert.equal(await win.isDisabled('#sync-join'), false);
    assert.equal(await win.isDisabled('#sync-start'), false);
    assert.equal(await win.evaluate(() => window.lq.call('SyncService', 'status').then(r => r.value.setUp)), false);
  });
}
