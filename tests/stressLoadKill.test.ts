// Load/durability sweep (Kimiko-2). Requirement: owner "the data is safe, stored and never lost"; NFR-07. A REAL second process runs the app's own services
// (compiled with tsc from src/) and is killed with SIGKILL (no clean shutdown, no close, no checkpoint) at a random moment while it is busy saving quotes and
// payments. Every operation it reported as done ("OK n" is printed only AFTER the service call returned) must be in the file afterwards, the file must pass
// the integrity check, and nothing may be half-saved. Starts processes, so it is listed in tests/heavy-tests.json.
import { describe, it, expect, beforeAll } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { Database } from '../src/infra/Database';

let dist = '', script = '';
beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), 'lq-kill-'));
  dist = join(root, 'dist');
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', resolve('tsconfig.main.json'), '--outDir', dist], { stdio: 'pipe' });
  script = join(root, 'worker.cjs');
  writeFileSync(script, `
const { Database } = require(${JSON.stringify(join(dist, 'infra/Database.js'))});
const { AppContainer } = require(${JSON.stringify(join(dist, 'main/AppContainer.js'))});
const db = new Database(process.argv[2]); db.open();
const app = new AppContainer(db, undefined, { today: () => '2026-03-01' });
const c = app.customerService.create({ name: 'Killed Co', companyName: '', phone: '', email: '', billingAddress: '', shippingAddress: '' });
const p = app.productService.create({ name: 'Belt', description: '', defaultUnitPrice: '450.00', unitLabel: 'each', defaultProductionValue: '1', defaultProductionUnit: 'days' });
console.log('READY');
let n = 0;
for (;;) {
  n++;
  const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: String(n) }], productionValue: '1', productionUnit: 'days' });
  console.log('Q ' + n + ' ' + q.id);
  app.quoteService.issue(q.id); app.quoteService.changeStatus(q.id, 'ACCEPTED');
  const inv = app.invoiceService.convertFromQuote(q.id); app.invoiceService.changeStatus(inv.id, 'ISSUED');
  console.log('I ' + n + ' ' + inv.id);
  app.invoiceService.recordPayment(inv.id, '100.00');
  console.log('P ' + n + ' ' + inv.id);
}
`);
}, 120_000);

/** Runs the worker, waits until it has finished `after` quotes plus a random extra delay, kills it hard, and returns what it reported. */
async function killedRun(file: string, ops: number, extraMs: number): Promise<string[]> {
  const child = spawn(process.execPath, [script, file], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_PATH: resolve('node_modules') } });
  const lines: string[] = []; let buf = ''; let err = '';
  child.stderr.on('data', d => { err += d; });
  const gotEnough = new Promise<void>(res => { child.stdout.on('data', d => { buf += d; const parts = buf.split('\n'); buf = parts.pop()!; for (const l of parts) { lines.push(l); if (lines.filter(x => x.startsWith('P ')).length >= ops) res(); } }); child.on('exit', () => res()); });
  await gotEnough; await new Promise(r => setTimeout(r, extraMs));
  if (child.exitCode === null && child.signalCode === null) { const exited = new Promise(r => child.on('exit', r)); child.kill('SIGKILL'); await exited; }
  expect(err, 'worker crashed on its own').toBe('');
  return lines;
}

describe('a process killed with SIGKILL while saving loses nothing it had confirmed', () => {
  it.each([[3, 0], [10, 7], [25, 31]])('K%# worker killed after %i finished quote cycles + %i ms: every confirmed quote, invoice and payment is in the file; the file is sound', async (ops, extra) => {
    const file = join(mkdtempSync(join(tmpdir(), 'lq-kill-db-')), 'killed.sqlite');
    const lines = await killedRun(file, ops, extra);
    const confirmed = { Q: lines.filter(l => l.startsWith('Q ')), I: lines.filter(l => l.startsWith('I ')), P: lines.filter(l => l.startsWith('P ')) };
    expect(confirmed.P.length).toBeGreaterThanOrEqual(ops);
    const probe = new BetterSqlite3(file);                                   // opens with whatever log the dead process left
    expect(probe.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(probe.pragma('foreign_key_check')).toEqual([]);
    for (const l of confirmed.Q) { const [, n, id] = l.split(' '); expect(probe.prepare('SELECT finalTotal FROM quote WHERE id = ?').get(Number(id)), `quote ${n} confirmed but missing`).toEqual({ finalTotal: `${450 * Number(n)}.00` }); }   // n x R450
    for (const l of confirmed.I) { const [, n, id] = l.split(' '); expect(probe.prepare('SELECT status, finalTotal FROM invoice WHERE id = ?').get(Number(id)), `invoice ${n} confirmed but missing`).toMatchObject({ finalTotal: `${450 * Number(n)}.00` }); }
    for (const l of confirmed.P) {
      const [, n, id] = l.split(' ');
      const row = probe.prepare('SELECT paymentMade, balanceDue, status FROM invoice WHERE id = ?').get(Number(id)) as { paymentMade: string; balanceDue: string; status: string };
      expect(row.paymentMade, `payment ${n} confirmed but missing`).toBe('100.00');
      expect(row.balanceDue).toBe(`${450 * Number(n) - 100}.00`);
      expect(row.status).toBe(Number(n) === 1 ? 'PARTIALLY_PAID' : 'PARTIALLY_PAID');
    }
    // nothing half-done: every invoice has exactly the lines of its quote, every non-draft quote has its snapshot, balance = total - paid on every invoice
    expect(probe.prepare('SELECT COUNT(*) n FROM invoice i WHERE (SELECT COUNT(*) FROM invoice_item WHERE invoiceId = i.id) != (SELECT COUNT(*) FROM quote_item WHERE quoteId = i.sourceQuoteId)').get()).toEqual({ n: 0 });
    expect(probe.prepare("SELECT COUNT(*) n FROM quote WHERE status != 'DRAFT' AND (customerSnapshot IS NULL OR sellerSnapshot IS NULL)").get()).toEqual({ n: 0 });
    expect(probe.prepare("SELECT COUNT(*) n FROM invoice WHERE CAST(finalTotal AS REAL) - CAST(paymentMade AS REAL) - CAST(balanceDue AS REAL) NOT BETWEEN -0.005 AND 0.005 AND status != 'CANCELLED'").get()).toEqual({ n: 0 });
    probe.close();
    // and the app itself opens the leftovers and carries on
    const db = new Database(file); db.open();
    expect(db.raw.pragma('integrity_check', { simple: true })).toBe('ok');
    db.close();
  }, 120_000);
});
