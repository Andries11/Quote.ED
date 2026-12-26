// Job cards board (#199, owner request): accepted quotes as cards in To do / In production / Completed.
// To do has no start or finish date. Moving a card to In production makes THAT DAY its start date, and finish by = start + the quote's production time.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
  const localDay = (plusDays = 0) => { const d = new Date(); d.setDate(d.getDate() + plusDays); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const card = (text) => win.locator('.job-card', { hasText: text });
  const column = status => win.locator(`.board-col[data-status="${status}"]`);
  const openBoard = async () => {
    await win.click('nav a:has-text("Dashboard")'); await win.waitForSelector('h1:has-text("Dashboard")');   // leave first, so the board is built fresh from the database
    await win.click('nav a:has-text("Job cards")'); await win.waitForSelector('h1:has-text("Job cards")'); await win.waitForSelector('#job-board .board-col'); };

  let strap;
  await step('the Job cards tab shows accepted quotes in To do with client, product, created date and price, and no start or finish date (#199)', async () => {
    const c = await call('CustomerService', 'create', { name: 'Board Customer', companyName: 'Board Co', phone: '', email: '', billingAddress: '1 Board Rd', shippingAddress: '' });
    const make = async (subject, value, unit, qty, price, accept = true) => {
      const q = await call('QuoteService', 'createDraft', { customerId: c.id, quoteDate: '2026-11-20', expiryDate: null, subject, productionValue: value, productionUnit: unit, discountType: 'NONE', discountValue: '0', notes: '', terms: '',
        items: [{ productId: null, name: `${subject} item`, description: '', unitLabel: 'each', quantity: qty, unitPrice: price }] });
      await call('QuoteService', 'issue', q.id);
      if (accept) await call('QuoteService', 'changeStatus', q.id, 'ACCEPTED');
      return q;
    };
    strap = await make('Board strap order', '2', 'weeks', '3', '450.00');     // 3 x R450 = R1,350.00
    await make('Board draft only', '1', 'days', '1', '10.00', false);          // issued but not accepted: must NOT be on the board
    await openBoard();
    assert.deepEqual(await win.locator('.board-col h2').evaluateAll(els => els.map(e => e.firstChild.textContent.trim())), ['To do', 'In production', 'Completed']);
    const c1 = card('Board strap order');
    assert.equal(await column('ACCEPTED').locator('.job-card', { hasText: 'Board strap order' }).count(), 1, 'it is in To do');
    const text = await c1.innerText();
    assert.match(text, new RegExp(`${strap.quoteNumber} · Board strap order`));
    assert.match(text, /Client\s+Board Customer/); assert.match(text, /Product\s+Board strap order item/); assert.match(text, /Created\s+2026-11-20/); assert.match(text, /R1,350\.00/);
    assert.match(text, /Not started yet/);
    assert.doesNotMatch(text, /Started|Finish by/, 'no start date and no finish date while in To do');
    assert.equal(await card('Board draft only').count(), 0, 'a quote that is not accepted is not a job');
  });

  await step('pressing Start production moves the card and records today as the start date; finish by = start + 2 weeks', async () => {
    await card('Board strap order').locator('button:has-text("Start production")').click();
    await win.waitForSelector('.toast:has-text("moved to In production")');
    const c1 = column('IN_PRODUCTION').locator('.job-card', { hasText: 'Board strap order' });
    await c1.waitFor();
    const text = await c1.innerText();
    assert.match(text, new RegExp(`Started\\s+${localDay(0)}`), 'started today');
    assert.match(text, new RegExp(`Finish by\\s+${localDay(14)}`), '2 weeks after today');
    assert.doesNotMatch(text, /Not started yet/);
  });

  await step('a card can only go forward: dropping a To do card on Completed does nothing; dragging In production to Completed works', async () => {
    const other = await call('QuoteService', 'createDraft', { customerId: strap.customerId, quoteDate: '2026-11-21', expiryDate: null, subject: 'Board second job', productionValue: '1', productionUnit: 'months', discountType: 'NONE', discountValue: '0', notes: '', terms: '',
      items: [{ productId: null, name: 'Second item', description: '', unitLabel: 'each', quantity: '1', unitPrice: '99.00' }] });
    await call('QuoteService', 'issue', other.id); await call('QuoteService', 'changeStatus', other.id, 'ACCEPTED');
    await openBoard();
    await card('Board second job').dragTo(column('COMPLETED'));
    await win.waitForTimeout(400);
    assert.equal(await column('ACCEPTED').locator('.job-card', { hasText: 'Board second job' }).count(), 1, 'skipping a step is refused: still in To do');
    await card('Board strap order').dragTo(column('COMPLETED'));
    await column('COMPLETED').locator('.job-card', { hasText: 'Board strap order' }).waitFor();
    const done = card('Board strap order');
    assert.equal(await done.locator('button:has-text("Start production"), button:has-text("Mark completed")').count(), 0, 'a completed card has no next step');
    assert.equal(await done.locator('button:has-text("Preview invoice")').count(), 1); assert.equal(await done.locator('button:has-text("Download invoice PDF")').count(), 1);
    assert.match(await done.innerText(), /No invoice yet/);
    assert.match(await card('Board strap order').innerText(), new RegExp(`Started\\s+${localDay(0)}`), 'completing keeps the start date');
    await openBoard();   // the new state is in the database, not only on screen
    assert.equal(await column('COMPLETED').locator('.job-card', { hasText: 'Board strap order' }).count(), 1);
  });

  await step('a completed job has Preview invoice and Download invoice PDF; with no invoice yet it asks first, then makes it', async () => {
    const { app, userData } = t;
    const pdfWindows = () => app.windows().filter(w => /\.pdf(\?|#|$)/i.test(w.url()));   // previews open in the app's own window (#570)
    const before = pdfWindows().map(w => w.url());
    const done = () => column('COMPLETED').locator('.job-card', { hasText: 'Board strap order' });
    await done().locator('button:has-text("Preview invoice")').click();
    await win.waitForSelector('.modal:has-text("Create the invoice now?")');
    await win.click('.modal button:has-text("Cancel")');                                    // saying no changes nothing
    assert.match(await done().innerText(), /No invoice yet/);
    assert.equal((await call('InvoiceService', 'search', '')).filter(i => i.sourceQuoteId === strap.id).length, 0, 'no invoice was made');
    await done().locator('button:has-text("Preview invoice")').click();
    await win.click('.modal button:has-text("Create invoice")');
    await win.waitForSelector('.toast:has-text("created")');
    await win.waitForFunction(() => [...document.querySelectorAll('.job-card')].some(c => c.textContent.includes('Board strap order') && c.textContent.includes('Invoice INV-')));
    for (let i = 0; i < 100 && !pdfWindows().some(w => !before.includes(w.url())); i++) await win.waitForTimeout(100);   // the preview opens right after the invoice is made
    const opened = pdfWindows().map(w => w.url()).filter(u => !before.includes(u));
    assert.equal(opened.length, 1, 'the invoice PDF was opened in the preview window'); assert.match(opened[0], /\.pdf$/i);
    const text = await done().innerText();
    assert.match(text, /Invoice INV-\d+ · Draft/, 'the card names its invoice and status and stays in Completed');
    assert.match(text, new RegExp(`Started\\s+${localDay(0)}`));
    assert.equal(await done().locator('button:has-text("Preview invoice")').count(), 1, 'the buttons stay');
    const saved = `${userData}/job-invoice.pdf`;
    await t.stubSave(saved);
    await done().locator('button:has-text("Download invoice PDF")').click();
    await win.waitForSelector('.toast-ok:has-text("PDF saved to")');
    assert.equal((await import('node:fs')).readFileSync(saved).subarray(0, 5).toString(), '%PDF-');
    assert.equal((await call('InvoiceService', 'search', '')).filter(i => i.sourceQuoteId === strap.id).length, 1, 'exactly one invoice, however many times the buttons are used');
  });

  await step('months are calendar months, a card title opens its quote, and the board picture is saved', async () => {
    const second = (await call('QuoteService', 'search', 'Board second job'))[0];
    await call('QuoteService', 'changeStatus', second.id, 'IN_PRODUCTION');
    await openBoard();
    const oneMonthOn = (() => { const d = new Date(); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();
    assert.match(await column('IN_PRODUCTION').locator('.job-card', { hasText: 'Board second job' }).innerText(), new RegExp(`Finish by\\s+${oneMonthOn}`), '1 month after today');
    await t.shot(win, 'job-cards-board');
    await card('Board second job').locator('h3 a').click();
    await win.waitForSelector(`h1:has-text("${second.quoteNumber}")`);
  });
}
