// #178 (owner: "add history"): an invoice lists its payments (date, amount, method, note), and a payment can be corrected or removed.
//   N1 Two payments (R1,000 and R500) show as two rows and the balance follows. N2 Correcting the first to R700 changes the balance. N3 Removing the second does too.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  let invoiceId;

  await step('N1 two payments show as two rows (#178)', async () => {
    const c = await call('CustomerService', 'create', { name: 'History Hana', phone: '082 222 0001' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-11-28', expiryDate: null, subject: 'Pay', productionValue: '1', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Strap', description: '', unitLabel: 'each', quantity: '10', unitPrice: '450' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    const inv = await call('InvoiceService', 'convertFromQuote', q.id); invoiceId = inv.id;
    await call('InvoiceService', 'changeStatus', inv.id, 'ISSUED');
    await win.evaluate(id => { location.hash = `#/invoices/${id}`; }, inv.id);
    await win.click('button:has-text("Record payment")');
    await win.fill('.modal input[name=date]', '2026-12-01'); await win.fill('.modal input[name=amount]', '1000'); await win.fill('.modal input[name=note]', 'deposit');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('[data-panel=payments] tr[data-payment]');
    await win.click('button:has-text("Record payment")');
    await win.fill('.modal input[name=date]', '2026-12-10'); await win.fill('.modal input[name=amount]', '500');
    await win.click('.modal button:has-text("Save")');
    await win.waitForFunction(() => document.querySelectorAll('[data-panel=payments] tr[data-payment]').length === 2);
    assert.match(await win.textContent('[data-panel=payments]'), /2026-12-01[\s\S]*R1,000\.00[\s\S]*deposit/);
    assert.match(await win.textContent('main'), /Balance due\s*R3,000\.00/);          // R4,500 - R1,500
  });
  await step('N2 correcting a payment changes the balance (#178)', async () => {
    await win.click('[data-panel=payments] tr[data-payment]:first-child button:has-text("Edit")');
    await win.fill('.modal input[name=amount]', '700');
    await win.click('.modal button:has-text("Save")');
    await win.waitForFunction(() => /Balance due\s*R3,300\.00/.test(document.querySelector('main').textContent));   // R4,500 - R700 - R500
  });
  await step('N3 removing a payment changes the balance (#178)', async () => {
    await win.click('[data-panel=payments] tr[data-payment]:last-child button:has-text("Remove")');
    await win.click('.modal button:has-text("Remove payment")');
    await win.waitForFunction(() => /Balance due\s*R3,800\.00/.test(document.querySelector('main').textContent));   // R4,500 - R700
    assert.equal((await call('InvoiceService', 'get', invoiceId)).payments.length, 1);
    await call('InvoiceService', 'changeStatus', invoiceId, 'CANCELLED');   // leave the shared app data as it was: later steps count the unpaid invoices
  });
}
