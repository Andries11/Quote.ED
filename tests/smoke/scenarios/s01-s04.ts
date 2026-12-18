import assert from 'node:assert/strict';
import type { Scenario } from '../lib/types.ts';
import type { AppSession } from '../lib/Session.ts';
import { createCustomer, createProduct, nav, saveInModal } from '../lib/ui.ts';

type S = Scenario<AppSession>;

export const s01: S = { id: 'S01', title: 'First launch: opens on the Dashboard, no login, a visible version, no update notice on a fresh install', run: async c => {
  const { win } = c.session;
  await c.step('opens straight to the Dashboard with New Quote visible and no login', async () => {
    assert.equal(await win.textContent('h1'), 'Dashboard');
    assert.ok(await win.isVisible('a:has-text("+ New Quote")'), 'New Quote button is visible');
    assert.equal(await win.locator('input[type=password]').count(), 0, 'no password field anywhere');
    await c.session.shot('dashboard');
  });
  await c.step('a fresh install shows no "what is new" window', async () => {
    await win.waitForTimeout(800);
    assert.equal(await win.locator('.modal').count(), 0);
  });
  await c.step('Settings shows the app version', async () => {
    await nav(win, 'Business settings');
    await win.waitForSelector('#update-version');
    const v = (await win.textContent('#update-version'))!;
    assert.match(v, /^Version \d+\.\d+\.\d+$/);
    c.note(`app reports: ${v}`);
  });
} };

export const s02: S = { id: 'S02', title: 'Business settings save and are still there after a restart', run: async c => {
  const { win } = c.session;
  await c.step('save business details', async () => {
    await nav(win, 'Business settings');
    await win.fill('input[name=businessName]', 'Smoke Leatherworks');
    await win.fill('input[name=salesPerson]', 'Smoke Sales');
    await win.fill('textarea[name=bankingDetails]', 'Smoke Bank 0000');
    await win.click('button:has-text("Save settings")');
    await win.waitForSelector('.toast-ok:has-text("Settings saved")');
  });
  await c.step('they are still there after closing and reopening the app', async () => {
    await c.session.restart();
    await nav(c.session.win, 'Business settings');
    await c.session.win.waitForSelector('input[name=businessName]');
    assert.equal(await c.session.win.inputValue('input[name=businessName]'), 'Smoke Leatherworks');
    assert.equal(await c.session.win.inputValue('input[name=salesPerson]'), 'Smoke Sales');
    assert.equal(await c.session.win.inputValue('textarea[name=bankingDetails]'), 'Smoke Bank 0000');
  });
  await c.step('an invalid email is refused with a friendly message and nothing is lost', async () => {
    const w = c.session.win;
    await w.fill('input[name=email]', 'not-an-email');
    await w.click('button:has-text("Save settings")');
    await w.waitForSelector('.toast-err:has-text("Email")');
    assert.equal(await w.inputValue('input[name=businessName]'), 'Smoke Leatherworks');
  });
} };

export const s03: S = { id: 'S03', title: 'Customers: create, search, edit, deactivate and bring back', run: async c => {
  const { win } = c.session;
  await c.step('create two customers', async () => { await createCustomer(win, 'Alpha Customer'); await createCustomer(win, 'Beta Customer'); });
  await c.step('search narrows the list', async () => {
    await win.fill('input[type=search]', 'alpha');
    await win.waitForSelector('td:has-text("Alpha Customer")');
    await win.waitForFunction(() => !document.body.innerText.includes('Beta Customer'));
    await win.fill('input[type=search]', '');
    await win.waitForSelector('td:has-text("Beta Customer")');
  });
  await c.step('edit a customer', async () => {
    await win.click('tr:has-text("Beta Customer") button:has-text("Edit")');
    await win.fill('.modal input[name=name]', 'Beta Customer Renamed');
    await saveInModal(win);
    await win.waitForSelector('td:has-text("Beta Customer Renamed")');
  });
  await c.step('deactivate hides a customer; "Show inactive" shows it; Reactivate brings it back', async () => {
    await win.click('tr:has-text("Alpha Customer") button:has-text("Deactivate")');
    await win.waitForFunction(() => !document.body.innerText.includes('Alpha Customer'));
    await win.click('label:has-text("Show inactive") input');
    await win.waitForSelector('tr.inactive:has-text("Alpha Customer")');
    await win.click('tr:has-text("Alpha Customer") button:has-text("Reactivate")');
    await win.click('label:has-text("Show inactive") input');
    await win.waitForSelector('tr:has-text("Alpha Customer") button:has-text("Deactivate")');
  });
  await c.step('an empty name is refused with a friendly message', async () => {
    await win.click('button:has-text("New customer")');
    await saveInModal(win);
    await win.waitForSelector('.toast-err:has-text("name is required")');
    await win.click('.modal button:has-text("Cancel")');
  });
} };

export const s04: S = { id: 'S04', title: 'Products and materials: create, and keep a material recipe on a product', run: async c => {
  const { win } = c.session;
  await c.step('create a material', async () => {
    await nav(win, 'Materials');
    await win.click('button:has-text("New material")');
    await win.fill('.modal input[name=name]', 'Smoke Hide');
    await win.fill('.modal input[name=currentUnitCost]', '85');
    await saveInModal(win);
    await win.waitForSelector('td:has-text("Smoke Hide")');
  });
  await c.step('create a product', async () => { await createProduct(win, 'Recipe Belt'); });
  await c.step('attach the material to the product with a quantity', async () => {
    await win.click('tr:has-text("Recipe Belt") button:has-text("Materials")');
    await win.click('.modal button:has-text("Add material")');
    await win.selectOption('.modal .recipe-row select', { label: 'Smoke Hide (each)' });
    await win.fill('.modal .recipe-row input', '2');
    await saveInModal(win);
    await win.waitForSelector('.toast-ok:has-text("Materials saved")');
  });
  await c.step('the recipe is still there when reopened', async () => {
    await win.click('tr:has-text("Recipe Belt") button:has-text("Materials")');
    await win.waitForSelector('.modal .recipe-row');
    assert.equal(await win.inputValue('.modal .recipe-row input'), '2');
    await win.click('.modal button:has-text("Cancel")');
  });
  await c.step('a negative price is refused with a friendly message', async () => {
    await nav(win, 'Products');
    await win.click('button:has-text("New product")');
    await win.fill('.modal input[name=name]', 'Bad Price');
    await win.fill('.modal input[name=defaultUnitPrice]', '-5');
    await saveInModal(win);
    await win.waitForSelector('.toast-err:has-text("negative")');
    await win.click('.modal button:has-text("Cancel")');
  });
} };
