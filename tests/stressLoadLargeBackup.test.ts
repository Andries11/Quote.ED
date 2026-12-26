// Load sweep (Kimiko-2), OPTIONAL: needs the 444 MB sample backup, which CI does not have. It runs only when the environment variable
// QUOTED_LARGE_BACKUP points at that file (the shared file is NEVER touched: it is copied once into a temp folder and the copy is used and deleted).
//   QUOTED_LARGE_BACKUP=/mnt/project-files/backups-215/Quote.ED-large-backup.sqlite npx vitest run tests/stressLoadLargeBackup.test.ts
// Requirement: ticket #215 (restore and lists on large data) and "the data is never lost": open, migrate (none needed at the latest schema), search,
// finance, dashboard, backup and a restore round trip all keep every row and every cent.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppContainer } from '../src/main/AppContainer';
import { BACKUP_SCRATCH_NAME } from '../src/infra/BackupService';
import { FixedClock } from './helpers';

const SOURCE = process.env.QUOTED_LARGE_BACKUP ?? '';
const enabled = SOURCE !== '' && existsSync(SOURCE);
const times: [string, number][] = [];
const rows = (db: BetterSqlite3.Database, sql: string) => db.prepare(sql).get() as Record<string, number>;

describe.skipIf(!enabled)('the 444 MB sample backup (optional, run by hand)', () => {
  let dir = '', live = '', facts: { quotes: number; items: number; invoices: number; invItems: number; customers: number; sales: number; invoiced: number };
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'lq-large-'));
    live = join(dir, 'live.sqlite');
    let t = performance.now(); copyFileSync(SOURCE, live); times.push(['copy of the sample', Math.round(performance.now() - t)]);
    // the expected numbers come straight from the file with plain SQL (independent of the app's code)
    const c = new BetterSqlite3(live, { readonly: true });
    const one = (s: string) => Object.values(rows(c, s))[0];
    facts = { quotes: one('SELECT COUNT(*) FROM quote'), items: one('SELECT COUNT(*) FROM quote_item'), invoices: one('SELECT COUNT(*) FROM invoice'), invItems: one('SELECT COUNT(*) FROM invoice_item'), customers: one('SELECT COUNT(*) FROM customer'),
      sales: one("SELECT SUM(CAST(REPLACE(finalTotal, '.', '') AS INTEGER)) FROM invoice WHERE status NOT IN ('DRAFT', 'CANCELLED')"), invoiced: one("SELECT COUNT(*) FROM quote WHERE status = 'INVOICED'") };
    c.close();
  }, 120_000);
  afterAll(() => {
    process.stderr.write(`\n${times.map(([n, ms]) => `[large]   ${n.padEnd(40)} ${String(ms).padStart(7)} ms`).join('\n')}\n`);
    if (dir) rmSync(dir, { recursive: true, force: true });                         // delete the copy
  });

  it('LB1 opens with the current code in under 5 s, nothing changes, and every query is fast and right', async () => {
    let t = performance.now();
    const db = new Database(live, new Logger(null)); db.open();
    times.push(['open + migrate', Math.round(performance.now() - t)]); expect(performance.now() - t).toBeLessThan(5000);
    const app = new AppContainer(db, new Logger(null), new FixedClock('2026-12-26'));
    const q = (name: string, limitMs: number, fn: () => unknown) => { const s = performance.now(); const v = fn(); const ms = performance.now() - s; times.push([name, Math.round(ms)]); expect(ms, name).toBeLessThan(limitMs); return v; };
    expect((q('quote search ""', 1000, () => app.quoteService.search('')) as unknown[]).length).toBe(500);
    q('quote search by name (miss)', 3000, () => app.quoteService.search('zzzzqqq'));
    q('quote search "Nkosi"', 3000, () => app.quoteService.search('Nkosi'));
    q('invoice search "van Wyk"', 3000, () => app.invoiceService.search('van Wyk'));
    q('customer search', 1000, () => app.customerService.search('Thandi'));
    const dash = q('dashboard.load', 1500, () => app.dashboardService.load()) as ReturnType<typeof app.dashboardService.load>;
    expect(Object.values(dash.quoteCounts).reduce((a, b) => a + b, 0)).toBe(facts.quotes);
    expect(dash.quoteCounts.INVOICED).toBe(facts.invoiced);
    const board = q('dashboard.jobBoard', 3000, () => app.dashboardService.jobBoard()) as ReturnType<typeof app.dashboardService.jobBoard>;
    expect(board.done.length).toBeLessThanOrEqual(10);
    const fin = q('finance.sales (all)', 5000, () => app.financeService.sales()) as ReturnType<typeof app.financeService.sales>;
    expect(fin.totals.sales.replace('.', '')).toBe(String(facts.sales));
    q('customer.duplicateGroups', 5000, () => app.customerService.duplicateGroups());
    q('customer.history(1)', 1000, () => app.customerService.history(1));
    expect(db.raw.prepare('SELECT COUNT(*) n FROM quote').get()).toEqual({ n: facts.quotes });
    // a quote with ~150 lines renders to a PDF
    const big = db.raw.prepare('SELECT quoteId FROM quote_item GROUP BY quoteId ORDER BY COUNT(*) DESC LIMIT 1').get() as { quoteId: number };
    t = performance.now(); const pdf = await app.pdfService.renderQuote(big.quoteId); times.push(['pdf of the longest quote', Math.round(performance.now() - t)]);
    expect(Buffer.from(pdf.data as Uint8Array).subarray(0, 5).toString()).toBe('%PDF-'); expect(performance.now() - t).toBeLessThan(10_000);
    db.close();
  }, 120_000);

  it('LB2 backup -> change -> restore round trip on the big file: backup is one file, restore brings back the exact counts and finance total, integrity ok', async () => {
    const db = new Database(live, new Logger(null)); db.open();
    const scratch = join(dir, BACKUP_SCRATCH_NAME); mkdirSync(scratch, { recursive: true });
    const app = new AppContainer(db, new Logger(null), new FixedClock('2026-12-26'));
    const bk = join(dir, 'round.sqlite');
    let t = performance.now(); await app.backupService.createBackup(bk); times.push(['backup create (444 MB)', Math.round(performance.now() - t)]);
    expect(existsSync(`${bk}-wal`)).toBe(false);
    expect(statSync(bk).size).toBeGreaterThan(300 * 1048576);
    const extra = app.quoteService.createDraft({ customerId: 1, quoteDate: '2026-12-26', discountType: 'NONE', productionValue: '1', productionUnit: 'days', items: [{ name: 'X', quantity: '1', unitPrice: '1.00' }] });
    t = performance.now(); app.backupService.validateBackup(bk); times.push(['validate backup', Math.round(performance.now() - t)]);
    t = performance.now(); await app.backupService.restoreBackup(bk); times.push(['restore (444 MB)', Math.round(performance.now() - t)]);
    expect(db.raw.prepare('SELECT COUNT(*) n FROM quote WHERE id = ?').get(extra.id)).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) n FROM quote').get()).toEqual({ n: facts.quotes });
    expect(db.raw.prepare('SELECT COUNT(*) n FROM quote_item').get()).toEqual({ n: facts.items });
    expect(db.raw.prepare('SELECT COUNT(*) n FROM invoice_item').get()).toEqual({ n: facts.invItems });
    expect(app.financeService.sales().totals.sales.replace('.', '')).toBe(String(facts.sales));
    t = performance.now(); expect(db.raw.pragma('integrity_check', { simple: true })).toBe('ok'); times.push(['integrity_check', Math.round(performance.now() - t)]);
    db.close();
  }, 300_000);
});
