// Dark mode (#197): the choice made in launch 1 (Dark) is remembered after the app restarts; then it is put back to System.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;

  await step('after a restart the window is still Dark, and one more click cycles back to System', async () => {
    const state = await win.evaluate(() => ({ attr: document.documentElement.getAttribute('data-theme'), label: document.getElementById('theme-label').textContent.trim() }));
    assert.deepEqual(state, { attr: 'dark', label: 'Dark' });
    await win.click('#theme-toggle');
    assert.equal(await win.evaluate(() => document.documentElement.getAttribute('data-theme')), null);
    assert.equal((await win.textContent('#theme-label')).trim(), 'System');
  });
}
