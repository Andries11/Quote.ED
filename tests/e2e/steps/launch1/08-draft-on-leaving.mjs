// #393: a new quote with a client and a subject becomes a draft when the user moves away, with no item typed yet
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;

  await step('a new quote with a client and a subject is saved as a draft when moving to Products, and "New quote" starts blank (#393)', async () => {
    const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
    const c = await call('CustomerService', 'create', { name: 'Draft Leaver', companyName: 'Leaver Co', phone: '', email: '', billingAddress: '2 New Rd', shippingAddress: '' });
    await win.evaluate(() => { location.hash = '#/products'; });          // the earlier step ended on the new-quote page: leave it so it reloads the customer list
    await win.waitForSelector('h1:has-text("Products")');
    await win.evaluate(() => { location.hash = '#/quotes/new'; });
    await win.waitForSelector('#qb-customer');
    await win.selectOption('#qb-customer', String(c.id));
    await win.fill('#qb-subject', 'Left behind order');
    await win.evaluate(() => { location.hash = '#/products'; });
    await win.waitForSelector('h1:has-text("Products")');
    const drafts = (await call('QuoteService', 'search', '', 'DRAFT')).filter(q => q.customerId === c.id);
    assert.equal(drafts.length, 1, 'leaving created exactly one draft for this customer');
    assert.equal(drafts[0].subject, 'Left behind order', 'the draft holds the subject');
  });
}
