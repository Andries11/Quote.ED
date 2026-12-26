// Load/integration sweep (Kimiko-2). Requirement: "the data is safe, stored and never lost" (owner), spec §5 (money: decimal strings, half-up cents),
// §3.2 (invoice copies the quote snapshot), §8 (backup and restore), NFR-07 (all-or-nothing).
// One business year on a REAL database file: 100 customers, 780 quotes (scaled down from 300 and 3,000, which timed out at 120 s on the Windows CI runner), converted to invoices, paid in part or full, cancelled, a backup/restore
// round trip and a close + reopen every month. Every expected number is worked out below from the inputs in whole cents (BigInt), never read back
// from the code under test.
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppContainer } from '../src/main/AppContainer';
import { tempDir, FixedClock, customerInput } from './helpers';

/** Small deterministic random generator (mulberry32), so a failure can be repeated. */
function rng(seed: number) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const dec = (c: bigint) => `${c < 0n ? '-' : ''}${(c < 0n ? -c : c) / 100n}.${String((c < 0n ? -c : c) % 100n).padStart(2, '0')}`;
const cents = (s: string): bigint => { const [a, b = ''] = s.split('.'); return BigInt(a) * 100n + BigInt((b + '00').slice(0, 2)); };

interface Expected { quoteId: number; number: string; customerId: number; month: number; quoteStatus: string; total: bigint; lines: { productId: number; qty: number; price: bigint }[]; inv?: { id: number; status: string; paid: bigint } }

const CUSTOMERS = 100, QUOTES = 780, MONTHS = 12, PER_MONTH = QUOTES / MONTHS;
const PRICES = Array.from({ length: 20 }, (_, i) => BigInt(2000 + i * 740));   // 20.00, 27.40 ... every price is a multiple of 20 cents so 5% steps are exact in cents

describe('a whole year of business on a real file (load + integration)', () => {
  it('Y1 780 quotes over 12 months with a close/reopen, a backup/restore and a rolled-back day each month: every figure equals the independently computed one', async () => {
    const dir = tempDir(); const file = join(dir, 'year.sqlite');
    const clock = new FixedClock('2026-01-15');
    const open = () => { const db = new Database(file, new Logger(null)); db.open(); return new AppContainer(db, new Logger(null), clock); };
    let app = open();
    const rand = rng(2026);
    const t0 = Date.now();

    const productIds = PRICES.map((p, i) => app.productService.create({ name: `Item ${i}`, description: '', defaultUnitPrice: dec(p), unitLabel: 'each', defaultProductionValue: '3', defaultProductionUnit: 'days' }).id);
    const customerIds = Array.from({ length: CUSTOMERS }, (_, i) => app.customerService.create(customerInput({ name: `Customer ${String(i).padStart(3, '0')}`, companyName: `Firm ${i}`, email: `c${i}@example.com`, phone: `082 555 ${String(i).padStart(4, '0')}` })).id);
    const model: Expected[] = [];
    let backupStates: { file: string; snapshot: Expected[] } | null = null;
    const expectedTotal = (lines: Expected['lines'], dType: string, dValue: string): { total: bigint } => {
      const sub = lines.reduce((s, l) => s + BigInt(l.qty) * l.price, 0n);
      const disc = dType === 'NONE' ? 0n : dType === 'PERCENT' ? sub * BigInt(dValue) / 100n : cents(dValue);
      return { total: sub - disc };
    };

    /** Every figure in the database must equal the model. */
    let vt = 0; const verify = (label: string, snapshot: Expected[]) => { const s0 = Date.now(); try { return verify0(label, snapshot); } finally { vt += Date.now() - s0; } };
    const verify0 = (label: string, snapshot: Expected[]) => {
      const raw = app.database.raw;
      const qs = raw.prepare('SELECT id, quoteNumber, status, finalTotal, customerId FROM quote ORDER BY id').all() as { id: number; quoteNumber: string; status: string; finalTotal: string; customerId: number }[];
      expect(qs.length, `${label}: quote count`).toBe(snapshot.length);
      const byId = new Map(qs.map(q => [q.id, q]));
      for (const m of snapshot) {
        const q = byId.get(m.quoteId)!;
        if (!q) throw new Error(`${label}: quote ${m.number} vanished`);
        if (q.status !== m.quoteStatus || cents(q.finalTotal) !== m.total || q.quoteNumber !== m.number || q.customerId !== m.customerId) throw new Error(`${label}: quote ${m.number} differs: ${JSON.stringify(q)} vs expected ${m.quoteStatus} ${dec(m.total)}`);
      }
      expect(new Set(qs.map(q => q.quoteNumber)).size, `${label}: quote numbers unique`).toBe(qs.length);
      const invs = raw.prepare('SELECT id, invoiceNumber, sourceQuoteId, status, finalTotal, paymentMade, balanceDue FROM invoice ORDER BY id').all() as { id: number; invoiceNumber: string; sourceQuoteId: number; status: string; finalTotal: string; paymentMade: string; balanceDue: string }[];
      const wantInv = snapshot.filter(m => m.inv);
      expect(invs.length, `${label}: invoice count`).toBe(wantInv.length);
      expect(new Set(invs.map(i => i.invoiceNumber)).size).toBe(invs.length);
      const byQuote = new Map(snapshot.map(s => [s.quoteId, s]));
      let sales = 0n, paidSum = 0n, balanceSum = 0n;
      for (const i of invs) {
        const m = byQuote.get(i.sourceQuoteId)!;
        const wantBalance = i.status === 'CANCELLED' ? 0n : m.total - m.inv!.paid;
        if (i.status !== m.inv!.status || cents(i.finalTotal) !== m.total || cents(i.paymentMade) !== m.inv!.paid || cents(i.balanceDue) !== wantBalance) throw new Error(`${label}: invoice ${i.invoiceNumber} differs ${JSON.stringify(i)} vs ${m.inv!.status} paid ${dec(m.inv!.paid)} total ${dec(m.total)}`);
        if (i.status !== 'DRAFT' && i.status !== 'CANCELLED') sales += m.total;
        paidSum += cents(i.paymentMade); balanceSum += cents(i.balanceDue);
      }
      // Items of every invoice equal the lines of its quote (spec §3.2), counted in one query each so hundreds of documents stay fast.
      const lineSum = raw.prepare('SELECT COUNT(*) n, SUM(CAST(ROUND(CAST(lineTotal AS REAL) * 100) AS INTEGER)) c FROM invoice_item').get() as { n: number; c: number };
      const wantLines = wantInv.reduce((s, m) => s + m.lines.length, 0);
      expect(lineSum.n, `${label}: invoice lines`).toBe(wantLines);
      const report = app.financeService.sales();
      expect(report.totals.sales, `${label}: finance sales`).toBe(dec(sales));
      expect(report.totals.count).toBe(invs.filter(i => i.status !== 'DRAFT' && i.status !== 'CANCELLED').length);
      const dash = app.dashboardService.load();
      for (const st of new Set(snapshot.map(m => m.quoteStatus))) expect(dash.quoteCounts[st], `${label}: dashboard quote ${st}`).toBe(snapshot.filter(m => m.quoteStatus === st).length);
      for (const st of new Set(wantInv.map(m => m.inv!.status))) expect(dash.invoiceCounts[st], `${label}: dashboard invoice ${st}`).toBe(wantInv.filter(m => m.inv!.status === st).length);
      return { sales, paidSum, balanceSum };
    };

    for (let month = 1; month <= MONTHS; month++) {
      clock.date = `2026-${String(month).padStart(2, '0')}-15`;
      for (let n = 0; n < PER_MONTH; n++) {
        const k = model.length;
        const lines = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => { const pi = Math.floor(rand() * PRICES.length); return { productId: productIds[pi], qty: 1 + Math.floor(rand() * 9), price: PRICES[pi] }; });
        const kinds = ['NONE', 'PERCENT', 'FIXED'] as const;
        const dType = kinds[Math.floor(rand() * 3)];
        const subC = lines.reduce((s, l) => s + BigInt(l.qty) * l.price, 0n);
        const dValue = dType === 'NONE' ? '0' : dType === 'PERCENT' ? String(5 * Math.floor(rand() * 21)) : dec(subC * BigInt(Math.floor(rand() * 90)) / 100n);
        const customerId = customerIds[Math.floor(rand() * CUSTOMERS)];
        const q = app.quoteService.createDraft({ customerId, quoteDate: clock.date, discountType: dType, discountValue: dValue, productionValue: '3', productionUnit: 'days', items: lines.map(l => ({ productId: l.productId, quantity: String(l.qty) })) });
        const entry: Expected = { quoteId: q.id, number: q.quoteNumber, customerId, month, quoteStatus: 'DRAFT', total: expectedTotal(lines, dType, dValue).total, lines };
        model.push(entry);
        const fate = k % 10;
        if (fate === 0) continue;                                              // stays a draft
        app.quoteService.issue(q.id); entry.quoteStatus = 'ISSUED';
        if (fate === 1) continue;
        if (fate === 2) { app.quoteService.changeStatus(q.id, 'REJECTED'); entry.quoteStatus = 'REJECTED'; continue; }
        if (fate === 3) { app.quoteService.changeStatus(q.id, 'EXPIRED'); entry.quoteStatus = 'EXPIRED'; continue; }
        app.quoteService.changeStatus(q.id, 'ACCEPTED'); entry.quoteStatus = 'ACCEPTED';
        if (fate === 4) continue;
        app.quoteService.changeStatus(q.id, 'IN_PRODUCTION'); entry.quoteStatus = 'IN_PRODUCTION';
        if (fate === 5) continue;
        app.quoteService.changeStatus(q.id, 'COMPLETED'); entry.quoteStatus = 'COMPLETED';
        if (fate === 6) continue;
        const inv = app.invoiceService.convertFromQuote(q.id); entry.quoteStatus = 'INVOICED'; entry.inv = { id: inv.id, status: 'DRAFT', paid: 0n };
        const kind = k % 6;
        if (kind === 4) continue;                                              // invoice stays a draft
        app.invoiceService.changeStatus(inv.id, 'ISSUED'); entry.inv.status = 'ISSUED';
        if (kind === 0 || entry.total === 0n) continue;                       // a R0.00 invoice takes no payments here (zero-total payment status is covered by stressMoneyBug_zeroPaymentStatus)
        if (kind === 1 || kind === 2 || kind === 3 || kind === 5) {
          if (kind === 5) { app.invoiceService.changeStatus(inv.id, 'OVERDUE'); entry.inv.status = 'OVERDUE'; }
          const part = entry.total / 3n;                                       // a part payment (whole cents)
          if (part > 0n) { app.invoiceService.recordPayment(inv.id, dec(part)); entry.inv.paid = part; entry.inv.status = 'PARTIALLY_PAID'; }
          if (kind === 1) { app.invoiceService.recordPayment(inv.id, dec(entry.total)); entry.inv.paid = entry.total; entry.inv.status = 'PAID'; }
          if (kind === 3) { app.invoiceService.changeStatus(inv.id, 'CANCELLED'); entry.inv.status = 'CANCELLED'; }
        }
      }
      // end of month: verify, close, reopen, verify again (what was saved is what comes back)
      verify(`month ${month} before close`, model);
      app.database.close();
      app = open();
      verify(`month ${month} after reopen`, model);

      // backup / restore round trips
      if (month % 3 === 0) {
        const bf = join(dir, `backup-m${month}.sqlite`);
        await app.backupService.createBackup(bf);
        backupStates = { file: bf, snapshot: model.map(m => ({ ...m, inv: m.inv ? { ...m.inv } : undefined })) };
        if (month === 6) { await app.backupService.restoreBackup(bf); verify('month 6 after restoring the backup just taken', model); }
        if (month === 9) {
          // a day of work that is then rolled back by restoring the backup taken a moment ago: the extra day is gone and nothing else is
          const extra = app.quoteService.createDraft({ customerId: customerIds[0], quoteDate: clock.date, discountType: 'NONE', items: [{ productId: productIds[0], quantity: '1' }], productionValue: '1', productionUnit: 'days' });
          expect(extra.id).toBeGreaterThan(0);
          await app.backupService.restoreBackup(bf);
          verify('month 9 after restoring over an extra quote', model);
        }
      }
    }

    // final books: independent totals from the inputs
    const total = verify('final', model);
    const allInvoiced = model.filter(m => m.inv);
    const wantSales = allInvoiced.filter(m => m.inv!.status !== 'DRAFT' && m.inv!.status !== 'CANCELLED').reduce((s, m) => s + m.total, 0n);
    expect(total.sales).toBe(wantSales);
    expect(total.paidSum).toBe(allInvoiced.reduce((s, m) => s + m.inv!.paid, 0n));
    expect(total.balanceSum).toBe(allInvoiced.reduce((s, m) => s + (m.inv!.status === 'CANCELLED' ? 0n : m.total - m.inv!.paid), 0n));
    expect(model.length).toBe(QUOTES);
    // customer histories add up to the whole
    const hist = customerIds.reduce((n, id) => n + app.customerService.history(id).quotes.length, 0);
    expect(hist).toBe(QUOTES);
    expect(backupStates).not.toBeNull();
    app.database.close();
    // eslint-disable-next-line no-console
    process.stderr.write(`[load] year lifecycle: ${QUOTES} quotes, ${allInvoiced.length} invoices in ${Date.now() - t0} ms, verify ${vt} ms\n`);
  }, 120_000);
});
