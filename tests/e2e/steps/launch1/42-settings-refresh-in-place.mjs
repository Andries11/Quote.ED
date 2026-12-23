// Ticket #473 (owner request): business settings that arrive by sync appear on the open Business settings screen by themselves,
// WITHOUT the screen going blank or being rebuilt (the form keeps the same elements; only the changed text changes).
//   F1 a change made behind the open screen (the same call a sync makes) shows in the box within a few seconds
//   F2 the screen was not rebuilt: the very same input element is still on the page
//   F3 text the person has typed but not saved is never overwritten
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  const open = async () => { await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")'); await win.evaluate(() => { location.hash = '#/settings'; }); await win.waitForSelector('input[name=phone]'); };

  await step('a settings change that arrives while the screen is open shows by itself, in the same form (#473)', async () => {
    await open();
    await win.evaluate(() => { document.querySelector('input[name=phone]').dataset.same = 'yes'; });   // marks THIS element
    const s = await call('SettingsService', 'load');
    await call('SettingsService', 'update', { ...s, phone: '011 555 0473' });                         // what a sync pull does behind the screen
    await win.waitForFunction(() => document.querySelector('input[name=phone]')?.value === '011 555 0473', null, { timeout: 8000 });
    assert.equal(await win.locator('input[name=phone]').getAttribute('data-same'), 'yes', 'the form was not rebuilt');
  });

  await step('unsaved typing is never overwritten by a refresh (#473)', async () => {
    await open();
    await win.fill('input[name=phone]', '000 TYPED');                                                   // typed, not yet saved
    const s = await call('SettingsService', 'load');
    await call('SettingsService', 'update', { ...s, phone: '011 555 0474' });
    await win.waitForTimeout(4500);                                                                     // longer than one refresh
    assert.equal(await win.inputValue('input[name=phone]'), '000 TYPED');
    await win.waitForTimeout(1500);                                                                     // let the quiet autosave settle before the next steps
  });
}
