import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import type { Scenario } from '../lib/types.ts';
import type { AppSession } from '../lib/Session.ts';
import { acceptAndConvert, createCustomer, createProduct, fillQuote, issueQuote, mainText, nav } from '../lib/ui.ts';

type S = Scenario<AppSession>;

export const s12: S = { id: 'S12', title: 'After an update the app says so and lists the changes, once', run: async c => {
  await c.step('start as an existing install that last saw an older version', async () => {
    writeFileSync(c.session.dataFile('preferences.json'), JSON.stringify({ autoUpdate: true, lastSeenVersion: '0.0.1' }));
    await c.session.restart();
  });
  await c.step('the "updated to version" window appears and lists the changes since that version', async () => {
    const { win } = c.session;
    await win.waitForSelector('.modal .whatsnew');
    assert.match((await win.textContent('.modal h2'))!, /^Updated to version \d+\.\d+\.\d+$/);
    assert.match((await win.textContent('.modal .whatsnew'))!, /updated from version 0\.0\.1/);
    const items = await win.locator('.modal .whatsnew li').allTextContents();
    c.note(`${items.length} change(s) listed`, items.slice(0, 5));
    assert.ok(items.length >= 1, 'at least one change is listed');
    await c.session.shot('whats-new');
    await win.click('.modal button:has-text("Got it")');
    await win.waitForSelector('.modal', { state: 'detached' });
  });
  await c.step('it does not come back on the next start', async () => {
    await c.session.restart();
    await c.session.win.waitForTimeout(800);
    assert.equal(await c.session.win.locator('.modal').count(), 0);
  });
} };

export const s13: S = { id: 'S13', title: 'Hardening: the page cannot reach Node, internals, or outside hosts', run: async c => {
  const { win } = c.session;
  await c.step('the page has no access to Node or the process', async () => {
    assert.equal(await win.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await win.evaluate(() => typeof window.process), 'undefined');
  });
  await c.step('services that are not exposed, and methods that are not allowed, are refused', async () => {
    // The example method must be one the page is NOT allowed to call. CustomerService.get was used first but became allowed (#316), so the first real run (#48) failed on it.
    const backup = await win.evaluate(() => window.lq.call('BackupService', 'restoreBackup', '/x'));
    const notListed = await win.evaluate(() => window.lq.call('CustomerService', 'refreshDocumentsOf', [1]));
    const proto = await win.evaluate(() => window.lq.call('CustomerService', 'hasOwnProperty', 'x'));
    for (const r of [backup, notListed, proto]) assert.deepEqual(r, { ok: false, message: 'Unknown operation.' });
  });
  await c.step('the page only allows itself: no outside host in its security policy', async () => {
    const csp = await win.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'));
    assert.match(csp, /default-src 'self'/);
    assert.doesNotMatch(csp, /https?:|\*/);
  });
  await c.step('the app produced no console or page errors during the checks', async () => {
    assert.deepEqual(c.session.consoleErrors, []);
  });
} };

export const s14: S = { id: 'S14', title: 'Upgrade: data made by an older version is intact and usable in the version under test', startWith: 'upgradeFrom', run: async c => {
  const { win } = c.session;
  await c.step('the OLDER version creates a customer, a product and an issued quote', async () => {
    c.note(`older version: ${await c.session.appVersion()}`);
    await createCustomer(win, 'Upgrade Customer');
    await createProduct(win, 'Upgrade Belt');
    await fillQuote(win, { customer: 'Upgrade Customer', item: 'Upgrade Belt', qty: '10', discountType: 'PERCENT', discountValue: '10', expectTotal: 'R4,050.00' });
    await issueQuote(win);
  });
  await c.step('switch to the version under test, on the SAME data', async () => {
    await c.session.restart({ mode: c.options.mode, exe: c.options.exe });
    c.note(`version under test: ${await c.session.appVersion()}`);
  });
  await c.step('observe the "what is new" window (an upgrade from a version that did not record versions should show it)', async () => {
    const w = c.session.win;
    await w.waitForTimeout(1200);
    if (await w.locator('.modal .whatsnew').count()) {
      c.note('the "updated to version" window was shown', await w.textContent('.modal h2'));
      await w.click('.modal button:has-text("Got it")');
      await w.waitForSelector('.modal', { state: 'detached' });
    } else c.note('no "updated to version" window (the older version already recorded its version)');
  });
  await c.step('the older version\'s data is all there with the same numbers', async () => {
    const w = c.session.win;
    await nav(w, 'Quotes');
    await w.waitForSelector('tr:has-text("QT-"):has-text("Upgrade Customer"):has-text("Issued"):has-text("R4,050.00")');
    await nav(w, 'Customers'); await w.waitForSelector('td:has-text("Upgrade Customer")');
    await nav(w, 'Products'); await w.waitForSelector('td:has-text("Upgrade Belt")');
  });
  await c.step('the new version can carry that old quote on to an invoice', async () => {
    const w = c.session.win;
    await nav(w, 'Quotes');
    await w.click('tr:has-text("Upgrade Customer")');
    await w.waitForSelector('h1:has-text("QT-")');
    await acceptAndConvert(w);
    assert.match(await mainText(w), /Balance due\s*R4,050\.00/);
    await c.session.shot('upgraded-invoice');
  });
} };
