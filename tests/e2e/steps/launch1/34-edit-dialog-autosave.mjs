// Edit dialogs save quietly after the user pauses typing, for an existing record only (#395).
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('editing an existing customer saves without pressing Save (#395)', async () => {
    // A customer WITHOUT quotes or invoices: one with documents is deliberately not autosaved but asks first (#177, step 43), because a change reaches all their documents.
    await call('CustomerService', 'create', { name: 'Autosave Ayanda', phone: '0820000000' });
    await win.evaluate(() => { location.hash = '#/customers'; });
    await win.click('tr:has-text("Autosave Ayanda") button:has-text("Edit")');
    await win.fill('.modal input[name=phone]', '0821112233');
    await win.waitForTimeout(2500);
    const found = await call('CustomerService', 'search', 'Autosave', false);
    assert.equal(found.find(c => c.name === 'Autosave Ayanda').phone, '0821112233', 'autosaved after the pause');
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
