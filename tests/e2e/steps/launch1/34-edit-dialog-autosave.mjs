// Edit dialogs save quietly after the user pauses typing, for an existing record only (#395).
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('editing an existing customer saves without pressing Save (#395)', async () => {
    await win.evaluate(() => { location.hash = '#/customers'; });
    await win.click('tr:has-text("Thandi Nkosi") button:has-text("Edit")');
    await win.fill('.modal input[name=phone]', '0821112233');
    await win.waitForTimeout(2500);
    const found = await call('CustomerService', 'search', 'Thandi', false);
    assert.equal(found.find(c => c.name === 'Thandi Nkosi').phone, '0821112233', 'autosaved after the pause');
    await win.click('.modal button:has-text("Cancel")');
  });

  await step('a new customer dialog is never autosaved (#395)', async () => {
    const before = (await call('CustomerService', 'search', '', false)).length;
    await win.click('button:has-text("New customer")');
    await win.fill('.modal input[name=name]', 'Half Typed');
    await win.waitForTimeout(2500);
    await win.click('.modal button:has-text("Cancel")');
    assert.equal((await call('CustomerService', 'search', '', false)).length, before, 'no junk record');
  });
}
