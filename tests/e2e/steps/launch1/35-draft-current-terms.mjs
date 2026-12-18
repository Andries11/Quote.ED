// A draft shows the CURRENT default notes and terms from Business settings; an issued quote keeps its own (#396). Untested until Windows CI.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('a draft reopens with the new default terms after they change in settings (#396)', async () => {
    const settings = await call('SettingsService', 'load');
    await call('SettingsService', 'update', { ...settings, defaultTerms: 'Terms version one' });
    const c = await call('CustomerService', 'create', { name: 'Terms Client', companyName: '', phone: '', email: '', billingAddress: '9 Road', shippingAddress: '' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-12-01', expiryDate: null, subject: 'Terms test', productionValue: '3', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: 'Terms version one',
      items: [{ productId: null, name: 'Terms belt', description: '', unitLabel: 'each', quantity: '1', unitPrice: '50.00' }] });
    await call('SettingsService', 'update', { ...settings, defaultTerms: 'Terms version two' });
    await win.evaluate(id => { location.hash = `#/quotes/${id}/edit`; }, q.id);
    await win.waitForSelector('.item-row input[aria-label="Unit price"]');
    const shown = await win.locator('textarea').evaluateAll(els => els.map(e => e.value));
    assert.ok(shown.includes('Terms version two'), `the draft form should show the new terms, got ${JSON.stringify(shown)}`);
    await call('SettingsService', 'update', settings);
  });
}
