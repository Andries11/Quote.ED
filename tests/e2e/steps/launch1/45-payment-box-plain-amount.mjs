// #562 (Andries, v0.9.0): the Record payment box shows the BALANCE DUE (not the invoice total) and takes only digits: "e", "+" and "-" cannot be typed.
//   A1 With R1,000 already paid on R4,500, the label says "balance due R3,500.00". A2 Typing "1e-3+" leaves only "13". A3 Correcting the R1,000 payment shows
//   the balance plus that payment (R4,500.00). A4 An over-limit amount shows a message about the payments adding up, not "Payment made cannot exceed".
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  let invoiceId;

  await step('A1/A2 the amount box names the balance due and refuses e, + and - (#562)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Balance Bea', phone: '082 333 0001' });
    const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-11-28', expiryDate: null, subject: 'Bal', productionValue: '1', productionUnit: 'days', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Strap', description: '', unitLabel: 'each', quantity: '10', unitPrice: '450' }] });
    await call('QuoteService', 'issue', q.id); await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
    const inv = await call('InvoiceService', 'convertFromQuote', q.id); invoiceId = inv.id;
    await call('InvoiceService', 'changeStatus', inv.id, 'ISSUED');
    await call('InvoiceService', 'addPayment', inv.id, { date: '2026-12-01', amount: '1000', method: 'EFT', note: '' });
    await win.evaluate(id => { location.hash = `#/invoices/${id}`; }, inv.id);
    await win.click('button:has-text("Record payment")');
    await win.waitForSelector('.modal input[name=amount]');
    assert.match(await win.textContent('.modal'), /balance due R3,500\.00/);
    assert.doesNotMatch(await win.textContent('.modal'), /invoice total/);
    await win.focus('.modal input[name=amount]');
    await win.keyboard.type('1e-3+');
    assert.equal(await win.inputValue('.modal input[name=amount]'), '13');
  });
  await step('A4 an over-limit amount is explained in words about the payments (#562)', async () => {
    await win.fill('.modal input[name=amount]', '3500.01');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('.toast-err, .toast-error, [role=alert]');
    const text = await win.textContent('body');
    assert.match(text, /more than the invoice total/i);
    assert.doesNotMatch(text, /Payment made cannot exceed/);
    await win.click('.modal button:has-text("Cancel")');
  });
  await step('A3 correcting a payment allows the balance plus that payment (#562)', async () => {
    await win.click('[data-panel=payments] tr[data-payment] button:has-text("Edit")');
    await win.waitForSelector('.modal input[name=amount]');
    assert.match(await win.textContent('.modal'), /balance due R4,500\.00/);
    await win.click('.modal button:has-text("Cancel")');
    await call('InvoiceService', 'changeStatus', invoiceId, 'CANCELLED');   // leave the shared app data as it was (later steps count unpaid invoices)
  });
}
