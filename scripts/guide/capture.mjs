// Takes the pictures for the user guide from the REAL app, filled with the demo data, with numbered marks drawn on the real elements.
// Run: npm run build && node scripts/guide/capture.mjs   (on Linux without a screen: xvfb-run -s "-screen 0 1400x2000x24" node scripts/guide/capture.mjs)
// Output: docs/user-guide/img/<figure id>.png (generated, not committed).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FIGURES } from './figures.mjs';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright-core');
const electronPath = require('electron');
const out = resolve('docs/user-guide/img');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lq-guide-'));

// 1. The demo data, as the single-file backup the app restores.
const demo = join(work, 'demo.sqlite');
execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/seed-demo-data.mjs', demo], { stdio: 'ignore' });
const BetterSqlite3 = require('better-sqlite3');
{ const d = new BetterSqlite3(demo); d.pragma('journal_mode = DELETE'); d.close(); }

const userData = join(work, 'profile');
async function launch() {
  const app = await electron.launch({ executablePath: electronPath, args: [resolve('.'), `--user-data-dir=${userData}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] });
  const win = await app.firstWindow(); await win.waitForSelector('h1');
  return { app, win };
}
const resize = (app, [w, h]) => app.evaluate(({ BrowserWindow }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.setContentSize(w, h); }, [w, h]);

// 2. Steps that put the app into the state a figure shows.
const setups = {
  async newQuote(win) {
    await win.selectOption('#qb-customer', { label: 'Thandi Nkosi — Nkosi Saddlery' });
    // The demo customer has a draft, so the app asks whether to carry on with it: this picture is of a NEW quote.
    const draft = win.locator('.modal button:has-text("Start a new quote")');
    if (await draft.waitFor({ timeout: 2000 }).then(() => true, () => false)) { await draft.click(); await win.waitForSelector('.modal', { state: 'detached' }); }
    await win.fill('#qb-subject', 'Belts for the spring range');
    await win.fill('.item-row input[aria-label=Item]', 'Leather Belt');
    await win.fill('.item-row input[aria-label=Quantity]', '10');
    await win.click('button:has-text("+ Add item")');                        // a second line, so the dustbin button is visible
    await win.selectOption('#qb-discountType', 'PERCENT'); await win.fill('#qb-discountValue', '10');
    await win.waitForSelector('.totals-host:has-text("R4,050.00")');
  },
  // The business address and banking as the structured fields hold them (made-up details); the old free-text boxes are only for older data.
  async settingsFilled(win) {
    const fill = { addressStreet: '1 Workshop Lane', addressSuburb: 'Woodstock', addressCity: 'Cape Town', addressPostalCode: '7925',
      bankAccountOwner: 'Demo Leatherworks', bankName: 'Demo Bank', bankAccountNumber: '0000000000', bankBranchCode: '000000', address: '', bankingDetails: '' };
    for (const [name, value] of Object.entries(fill)) await win.fill(`[name=${name}]`, value);
    await win.selectOption('[name=addressProvince]', 'Western Cape'); await win.selectOption('[name=bankAccountType]', 'Cheque / Current');
    await win.evaluate(() => document.activeElement?.blur());                 // no focus ring on the last box filled
  },
  // A fresh new quote for the demo customer with exactly ONE draft (Johan Botha), so the app asks whether to carry on with it.
  // The Quotes list first: the screen before may already be a new quote, and the same address would not open a fresh one.
  async draftQuestion(win) {
    await win.evaluate(() => { location.hash = '#/quotes'; }); await win.waitForSelector('h1:has-text("Quotes")');
    await win.evaluate(() => { location.hash = '#/quotes/new'; }); await win.waitForSelector('#qb-customer');
    await win.selectOption('#qb-customer', { label: 'Johan Botha' });
    await win.waitForSelector('.modal button:has-text("Carry on with")');
  },
  // A sync group started on this PC (#384): its code, its numbers and the "no other PC found" help. The group is left again after the picture.
  async syncStarted(win) {
    await win.click('#sync-start'); await win.click('.modal button:has-text("Start syncing")');
    await win.waitForSelector('#sync-code-shown'); await win.waitForSelector('#sync-help');
  },
  // The demo data has no job past its promised date, so three accepted demo quotes are started (real status changes) and the screen's clock is then moved 120 days on.
  // This runs after the other pictures that show jobs, because it changes the demo data.
  async overdueDemo(win) {
    await win.evaluate(async () => {
      const found = await window.lq.call('QuoteService', 'search', '', 'ACCEPTED');
      for (const q of found.value.slice(0, 3)) await window.lq.call('QuoteService', 'changeStatus', q.id, 'IN_PRODUCTION');
    });
    await win.clock.install({ time: new Date(Date.now() + 120 * 86400000) });
    await win.evaluate(() => { location.hash = '#/dashboard'; }); await win.waitForSelector('h1:has-text("Dashboard")');
    await win.evaluate(() => { location.hash = '#/overdue'; });
    await win.waitForSelector('#overdue-table');
  },
  async paymentDialog(win) { await win.click('button:has-text("Record payment")'); await win.waitForSelector('.modal input[name=amount]'); },
  async customerDialog(win) { await win.click('button:has-text("New customer")'); await win.waitForSelector('.modal input[name=name]'); },
};

// 3. Draw a red box and a numbered badge on each marked element, take the picture, remove the marks.
async function mark(win, marks) {
  const boxes = [];
  for (const m of marks) {
    const loc = win.locator(m.sel).nth(m.nth ?? 0);
    await loc.waitFor({ state: 'visible', timeout: 5000 }).catch(() => { throw new Error(`mark not found: ${m.sel} #${m.nth ?? 0}`); });
    boxes.push(await loc.boundingBox());
  }
  await win.evaluate(boxes => {
    boxes.forEach((b, i) => {
      const box = document.createElement('div');
      box.className = 'guide-mark';
      Object.assign(box.style, { position: 'fixed', left: b.x - 3 + 'px', top: b.y - 3 + 'px', width: b.width + 6 + 'px', height: b.height + 6 + 'px', border: '3px solid #d32f2f', borderRadius: '6px', zIndex: 99998, pointerEvents: 'none', boxSizing: 'border-box' });
      const dot = document.createElement('div');
      dot.className = 'guide-mark'; dot.textContent = String(i + 1);
      Object.assign(dot.style, { position: 'fixed', left: Math.max(2, b.x - 16) + 'px', top: Math.max(2, b.y - 16) + 'px', width: '26px', height: '26px', borderRadius: '50%', background: '#d32f2f', color: '#fff', font: 'bold 14px sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, pointerEvents: 'none', boxShadow: '0 0 0 2px #fff' });
      document.body.append(box, dot);
    });
  }, boxes);
  return boxes;
}

async function capture(app, win, fig) {
  await resize(app, fig.size);
  // The update notice opens on the start screen by itself; changing the address would close it (dialogs close when the screen changes, #372).
  if (fig.setup !== 'whatsNew') await win.evaluate(r => { location.hash = '#' + r; }, fig.route);
  await win.waitForTimeout(500);
  if (fig.setup && fig.setup !== 'whatsNew') await setups[fig.setup](win);
  await win.waitForTimeout(300);
  await win.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));   // a notice left over from the screen before is not part of this picture
  const boxes = await mark(win, fig.marks);
  let [top, bottom] = [0, fig.size[1]];
  if (fig.region === 'auto') {                                    // just the marked elements, with room for the badges and some context
    top = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.y)) - 60));
    bottom = Math.min(fig.size[1], Math.ceil(Math.max(...boxes.map(b => b.y + b.height)) + 50));
    if (top < 130) top = 0;                                       // near the top: start at the very top rather than cutting the logo in half
  }
  await win.screenshot({ path: join(out, `${fig.id}.png`), clip: { x: 0, y: top, width: fig.size[0], height: bottom - top } });
  await win.evaluate(() => document.querySelectorAll('.guide-mark').forEach(e => e.remove()));
  if (fig.setup === 'paymentDialog' || fig.setup === 'customerDialog') await win.click('.modal button:has-text("Cancel")');
  if (fig.setup === 'draftQuestion') await win.click('.modal button:has-text("Start a new quote")');
  if (fig.setup === 'syncStarted') { await win.click('#sync-leave'); await win.click('.modal button:has-text("Leave")'); await win.waitForSelector('#sync-start'); }
  console.log('  picture:', fig.id, `(${fig.marks.length} marks)`);
}

// Launch 1: restore the demo data, then every figure except the update notice.
let { app, win } = await launch();
await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); dialog.showMessageBox = async () => ({ response: 0 }); }, demo);
await win.click('nav a:has-text("Backup & restore")'); await win.click('button:has-text("Restore backup")'); await win.click('.modal button:has-text("Yes, replace my data")'); await win.waitForSelector('h1:has-text("Dashboard")');
await win.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => undefined);   // let the "Backup restored" message go away, so it is not in the pictures
for (const fig of FIGURES.filter(f => f.setup !== 'whatsNew')) await capture(app, win, fig);
await app.close();

// Launch 2: pretend the app was just updated, so the "Updated to version ..." window opens by itself.
writeFileSync(join(userData, 'data', 'preferences.json'), JSON.stringify({ autoUpdate: true, lastSeenVersion: '0.1.0' }));
({ app, win } = await launch());
await win.waitForSelector('.modal .whatsnew');
for (const fig of FIGURES.filter(f => f.setup === 'whatsNew')) await capture(app, win, { ...fig, route: '/dashboard' });
await app.close();
rmSync(work, { recursive: true, force: true });
console.log('Pictures written to', out);
