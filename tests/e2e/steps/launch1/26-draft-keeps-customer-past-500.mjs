// A draft keeps its customer when that customer is past the first 500 in the customer list (#316)
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;

  await step('a draft for the 501st customer keeps its customer when opened, edited and left; lists show its name (#316)', async () => {
    const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
    // 500 customers that sort after every customer of the earlier steps but before the one under test, so it lies past the list's 500 rows.
    await win.evaluate(async () => {
      for (let i = 0; i < 500; i++) {
        const r = await window.lq.call('CustomerService', 'create', { name: `Zz Filler ${String(i).padStart(3, '0')}`, companyName: '', phone: '', email: '', billingAddress: '', shippingAddress: '' });
        if (!r.ok) throw new Error(JSON.stringify(r));
      }
    });
    const c = await call('CustomerService', 'create', { name: 'Zzz Late Rider', companyName: 'Late Tack', phone: '', email: '', billingAddress: '1 End Rd', shippingAddress: '' });
    assert.equal((await call('CustomerService', 'search', '', true)).some(x => x.id === c.id), false, 'set-up: the customer is past the 500 the list returns');
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-12-17', expiryDate: null, subject: 'Past 500', productionValue: '1', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Girth', description: '', unitLabel: 'each', quantity: '1', unitPrice: '10' }] });

    await win.evaluate(id => { location.hash = `#/quotes/${id}/edit`; }, q.id);
    await win.waitForSelector('#qb-customer');
    const chosen = () => win.evaluate(() => document.querySelector('#qb-customer').selectedOptions[0].textContent);
    assert.match(await chosen(), /Zzz Late Rider/, 'the draft shows its customer');
    await win.fill('#qb-subject', 'Past 500, edited');                       // an edit marks the form changed, so leaving saves it (#242)
    await win.evaluate(() => { location.hash = '#/quotes'; });
    await win.waitForSelector(`tr:has-text("${q.quoteNumber}")`);
    const saved = await call('QuoteService', 'get', q.id);
    assert.equal(saved.subject, 'Past 500, edited', 'leaving saved the edit');
    assert.equal(saved.customerId, c.id, 'leaving did not wipe the customer');
    assert.match(await win.textContent(`tr:has-text("${q.quoteNumber}")`), /Zzz Late Rider/, 'the Quotes list shows the draft customer');

    await win.evaluate(id => { location.hash = `#/quotes/${id}`; }, q.id);
    await win.waitForSelector(`#view .page-head h1:has-text("${q.quoteNumber}")`);
    assert.match(await win.textContent('#view'), /Zzz Late Rider — Late Tack/, 'the quote screen shows the draft customer');
  });
}
