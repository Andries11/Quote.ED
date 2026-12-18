import type { Page } from 'playwright-core';

/** Waits for `expected` to appear in an element. If it does not, fails saying what the element ACTUALLY shows (a bare timeout tells nobody anything). */
export async function expectVisibleText(win: Page, selector: string, expected: string, timeoutMs = 15_000): Promise<void> {
  try {
    await win.waitForSelector(`${selector}:has-text("${expected}")`, { timeout: timeoutMs });
  } catch {
    const actual = await win.locator(selector).first().innerText({ timeout: 2000 }).catch(() => '(element not found)');
    throw new Error(`expected "${expected}" in ${selector}, but it shows: ${JSON.stringify(actual.replace(/\s+/g, ' ').trim().slice(0, 300))}`);
  }
}

/** Shared, deliberately plain UI actions. Each uses the same visible labels a person would click. */
export const nav = (win: Page, label: string) => win.click(`nav a:has-text("${label}")`);

export async function saveInModal(win: Page, button = 'Save'): Promise<void> { await win.click(`.modal button:has-text("${button}")`); }

export async function createCustomer(win: Page, name: string): Promise<void> {
  await nav(win, 'Customers');
  await win.click('button:has-text("New customer")');
  await win.fill('.modal input[name=name]', name);
  await win.fill('.modal textarea[name=billingAddress]', '12 Test Street\nCape Town');
  await saveInModal(win);
  await win.waitForSelector(`td:has-text("${name}")`);
}

export async function createProduct(win: Page, name: string, price = '450', productionValue = '14'): Promise<void> {
  await nav(win, 'Products');
  await win.click('button:has-text("New product")');
  await win.fill('.modal input[name=name]', name);
  await win.fill('.modal input[name=defaultUnitPrice]', price);
  await win.fill('.modal input[name=defaultProductionValue]', productionValue);
  await win.selectOption('.modal select[name=defaultProductionUnit]', 'days');
  await win.fill('.modal textarea[name=description]', 'Smoke test item');
  await saveInModal(win);
  await win.waitForSelector(`td:has-text("${name}")`);
}

export interface QuoteSpec { customer: string; item: string; qty: string; discountType?: 'PERCENT' | 'FIXED'; discountValue?: string; expectTotal: string }

/** Opens the quote builder, fills it in, waits for the service-calculated total, and returns with the form still open. */
export async function fillQuote(win: Page, q: QuoteSpec): Promise<void> {
  await nav(win, 'Dashboard');
  await win.click('a:has-text("+ New Quote")');
  await win.waitForSelector('#qb-customer');
  await win.selectOption('#qb-customer', { label: q.customer });
  await win.fill('.item-row input[aria-label=Item]', q.item);
  await win.fill('.item-row input[aria-label=Quantity]', q.qty);
  // production time and unit are mandatory to issue (#51); the subject is optional
  if (!await win.inputValue('#qb-productionValue')) { await win.fill('#qb-productionValue', '5'); await win.selectOption('#qb-productionUnit', 'days'); }
  if (q.discountType) { await win.selectOption('#qb-discountType', q.discountType); await win.fill('#qb-discountValue', q.discountValue ?? '0'); }
  await expectVisibleText(win, '.totals-host', q.expectTotal);
}

/** From the filled-in builder: issue the quote and land on its detail page. */
export async function issueQuote(win: Page): Promise<void> {
  await win.click('.actions button:has-text("Issue quote")');
  await win.click('.modal button:has-text("Issue quote")');
  await win.waitForSelector('h1:has-text("QT-")');
}

export async function acceptAndConvert(win: Page): Promise<void> {
  await win.click('button:has-text("Mark accepted")');
  await win.waitForSelector('h1:has-text("Accepted")');
  await win.click('button:has-text("Convert to invoice")');
  await win.waitForSelector('h1:has-text("INV-")');
}

export async function recordPayment(win: Page, amount: string): Promise<void> {
  await win.click('button:has-text("Record payment")');
  await win.fill('.modal input[name=amount]', amount);
  await saveInModal(win);
}

/** The whole happy path in one call, for scenarios that only need an invoice to exist. */
export async function makeInvoice(win: Page, customer: string, item: string): Promise<void> {
  await createCustomer(win, customer);
  await createProduct(win, item);
  await fillQuote(win, { customer, item, qty: '10', discountType: 'PERCENT', discountValue: '10', expectTotal: 'R4,050.00' });
  await issueQuote(win);
  await acceptAndConvert(win);
}

export const mainText = (win: Page): Promise<string> => win.locator('main').innerText();
