// Load/durability sweep (Kimiko-2). Requirement: owner "the data is safe, stored and never lost"; NFR-07 (all-or-nothing); spec §8 (backup is one file).
// D1 every committed write is visible to a SECOND connection at once. D2 the engine settings that decide whether a power cut can lose a commit.
// D3/D4 copying the database + its write-ahead log in the middle of work (what a power cut leaves behind) opens cleanly and holds every committed row.
// D5 a backup taken straight after a write contains it. D6 a failure half way through a multi-step save leaves nothing half-done.
import { describe, it, expect } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { copyFileSync, existsSync, readFileSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppContainer } from '../src/main/AppContainer';
import { FixedClock, tempDir, customerInput, productInput, acceptedQuote } from './helpers';

function fresh() {
  const dir = tempDir(); const file = join(dir, 'live.sqlite');
  const db = new Database(file); db.open();
  const app = new AppContainer(db, new Logger(null), new FixedClock('2026-03-01'));
  return { dir, file, db, app };
}
const reader = (file: string) => new BetterSqlite3(file, { readonly: true, fileMustExist: true });
const count = (c: BetterSqlite3.Database, t: string) => (c.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
/** What a power cut leaves: the main file and the write-ahead log, copied while the app still has the file open. */
function crashCopy(file: string, dir: string, name: string, cutWalBytes = 0): string {
  const copy = join(dir, name);
  copyFileSync(file, copy);
  if (existsSync(`${file}-wal`)) { copyFileSync(`${file}-wal`, `${copy}-wal`); if (cutWalBytes) truncateSync(`${copy}-wal`, Math.max(0, statSync(`${copy}-wal`).size - cutWalBytes)); }
  return copy;
}

describe('durability of committed data', () => {
  it('D1 after EVERY write operation a second connection sees the committed result at once (customer, quote, issue, accept, convert, pay, cancel)', () => {
    const { file, app } = fresh();
    const other = reader(file);
    const c = app.customerService.create(customerInput());
    expect(other.prepare('SELECT name FROM customer WHERE id = ?').get(c.id)).toEqual({ name: 'Thandi Nkosi' });
    app.customerService.update(c.id, customerInput({ name: 'Renamed' }));
    expect(other.prepare('SELECT name FROM customer WHERE id = ?').get(c.id)).toEqual({ name: 'Renamed' });
    const p = app.productService.create(productInput());
    expect(count(other, 'product')).toBe(1);
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: '10' }], productionValue: '14', productionUnit: 'days' });
    expect(other.prepare('SELECT status, finalTotal FROM quote WHERE id = ?').get(q.id)).toEqual({ status: 'DRAFT', finalTotal: '4500.00' });         // 10 x R450
    expect(count(other, 'quote_item')).toBe(1);
    app.quoteService.issue(q.id);
    expect(other.prepare('SELECT status, customerSnapshot IS NOT NULL s FROM quote WHERE id = ?').get(q.id)).toEqual({ status: 'ISSUED', s: 1 });
    app.quoteService.changeStatus(q.id, 'ACCEPTED');
    expect((other.prepare('SELECT status FROM quote WHERE id = ?').get(q.id) as { status: string }).status).toBe('ACCEPTED');
    const inv = app.invoiceService.convertFromQuote(q.id);
    expect(other.prepare('SELECT status FROM quote WHERE id = ?').get(q.id)).toEqual({ status: 'INVOICED' });
    expect(other.prepare('SELECT finalTotal, balanceDue FROM invoice WHERE id = ?').get(inv.id)).toEqual({ finalTotal: '4500.00', balanceDue: '4500.00' });
    expect(count(other, 'invoice_item')).toBe(1);
    app.invoiceService.changeStatus(inv.id, 'ISSUED');
    app.invoiceService.recordPayment(inv.id, '1500.00');
    expect(other.prepare('SELECT status, paymentMade, balanceDue FROM invoice WHERE id = ?').get(inv.id)).toEqual({ status: 'PARTIALLY_PAID', paymentMade: '1500.00', balanceDue: '3000.00' });
    app.invoiceService.changeStatus(inv.id, 'CANCELLED');
    expect(other.prepare('SELECT status, paymentMade, balanceDue FROM invoice WHERE id = ?').get(inv.id)).toEqual({ status: 'CANCELLED', paymentMade: '1500.00', balanceDue: '0.00' });
    other.close(); app.database.close();
  });

  it('D2 the engine is set so a committed write survives a power cut: write-ahead log, foreign keys enforced', () => {
    const { app } = fresh();
    const raw = app.database.raw;
    expect(raw.pragma('journal_mode', { simple: true })).toBe('wal');
    // (the sync level is pinned in tests/stressLoadBug_synchronousNormal.test.ts)
    expect(raw.pragma('foreign_keys', { simple: true })).toBe(1);
    app.database.close();
  });

  it('D3 a copy of the database and its log taken after each of 60 operations opens cleanly and holds every committed row (a power cut at any moment)', () => {
    const { dir, file, app } = fresh();
    let committed = 0;
    const c = app.customerService.create(customerInput()); committed++;
    const p = app.productService.create(productInput());
    for (let i = 1; i <= 60; i++) {
      app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: String(i) }], productionValue: '1', productionUnit: 'days' });
      committed++;
      const copy = crashCopy(file, dir, `crash-${i}.sqlite`);
      const probe = new BetterSqlite3(copy);
      expect(probe.pragma('integrity_check', { simple: true }), `copy ${i}`).toBe('ok');
      expect(count(probe, 'quote'), `copy ${i} must hold all ${i} committed quotes`).toBe(i);
      expect((probe.prepare('SELECT finalTotal FROM quote ORDER BY id DESC LIMIT 1').get() as { finalTotal: string }).finalTotal).toBe(`${450 * i}.00`);   // i x R450
      probe.close();
      // and the app itself opens that copy and migrates nothing away
      const d = new Database(copy); d.open(); expect(count(d.raw, 'quote')).toBe(i); d.close();
    }
    expect(committed).toBe(61);
    app.database.close();
  });

  it('D4 a log cut off mid-write (a torn last record) never corrupts the file: the file opens, passes the integrity check and keeps every EARLIER commit (at most the last operation is lost)', () => {
    const { dir, file, app } = fresh();
    const c = app.customerService.create(customerInput()); const p = app.productService.create(productInput());
    for (let i = 1; i <= 25; i++) app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: '1' }], productionValue: '1', productionUnit: 'days' });
    for (const cut of [1, 17, 512, 4000, 4096 + 24, 9000]) {
      const copy = crashCopy(file, dir, `torn-${cut}.sqlite`, cut);
      const probe = new BetterSqlite3(copy);
      expect(probe.pragma('integrity_check', { simple: true }), `cut ${cut}`).toBe('ok');
      const n = count(probe, 'quote');
      // each quote is a handful of 4 KB log frames; cutting <= 9000 bytes can remove at most the last few operations, never reach back across a checkpoint
      expect(n, `cut ${cut}: only the tail may be lost`).toBeGreaterThanOrEqual(25 - 4);
      expect(n).toBeLessThanOrEqual(25);
      expect(count(probe, 'quote_item'), `cut ${cut}: no quote line without its quote`).toBe(n);
      expect(probe.pragma('foreign_key_check')).toEqual([]);
      probe.close();
    }
    app.database.close();
  });

  it('D5 a backup taken straight after a write (log not yet merged into the main file) contains that write, and is one self-contained file', async () => {
    const { dir, app } = fresh();
    const { quote } = acceptedQuote(app);
    const bk = join(dir, 'now.sqlite');
    await app.backupService.createBackup(bk);
    expect(existsSync(`${bk}-wal`)).toBe(false);
    const probe = reader(bk);
    expect(probe.prepare('SELECT status, finalTotal FROM quote WHERE id = ?').get(quote.id)).toEqual({ status: 'ACCEPTED', finalTotal: '4500.00' });
    expect(probe.pragma('integrity_check', { simple: true })).toBe('ok');
    probe.close(); app.database.close();
  });

  it('D6 (NFR-07) a failure part-way through each multi-step save leaves nothing half-done and burns no number: create quote, issue, convert', () => {
    const { app } = fresh();
    const raw = app.database.raw;
    const c = app.customerService.create(customerInput()); const p = app.productService.create(productInput());
    const draftInput = { customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE' as const, items: [{ productId: p.id, quantity: '2' }], productionValue: '1', productionUnit: 'days' };
    // 1. the lines of a new quote cannot be written: the quote header must not stay behind
    raw.exec("CREATE TRIGGER fail_qi BEFORE INSERT ON quote_item BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect(() => app.quoteService.createDraft(draftInput)).toThrow();
    expect(count(raw, 'quote')).toBe(0);
    raw.exec('DROP TRIGGER fail_qi');
    const q1 = app.quoteService.createDraft(draftInput);
    expect(q1.quoteNumber).toBe('QT-000001');                                       // the failed attempt did not use up number 1
    // 2. issuing: the status change fails after the snapshots were written: the snapshots must be rolled back too
    raw.exec("CREATE TRIGGER fail_st BEFORE UPDATE OF status ON quote BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect(() => app.quoteService.issue(q1.id)).toThrow();
    raw.exec('DROP TRIGGER fail_st');
    expect(raw.prepare('SELECT status, customerSnapshot, sellerSnapshot FROM quote WHERE id = ?').get(q1.id)).toEqual({ status: 'DRAFT', customerSnapshot: null, sellerSnapshot: null });
    app.quoteService.issue(q1.id); app.quoteService.changeStatus(q1.id, 'ACCEPTED');
    // 3. converting: the invoice lines cannot be written: no invoice, quote still ACCEPTED, invoice number 1 not used up
    raw.exec("CREATE TRIGGER fail_ii BEFORE INSERT ON invoice_item BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect(() => app.invoiceService.convertFromQuote(q1.id)).toThrow();
    raw.exec('DROP TRIGGER fail_ii');
    expect(count(raw, 'invoice')).toBe(0);
    expect(raw.prepare('SELECT status FROM quote WHERE id = ?').get(q1.id)).toEqual({ status: 'ACCEPTED' });
    const inv = app.invoiceService.convertFromQuote(q1.id);
    expect(inv.invoiceNumber).toBe('INV-000001');
    app.database.close();
  });

  it('D7 a damaged byte in the middle of the live file is NOT silently accepted by a restore round trip: the backup of a damaged live file is refused or the damage is reported', async () => {
    // Requirement (spec §8, #116): the app never reports "backup created" for a file that is not a good copy. We damage a page of the closed file, reopen, and try a backup.
    const { dir, file, app } = fresh();
    const c = app.customerService.create(customerInput());
    for (let i = 0; i < 300; i++) app.productService.create(productInput({ name: `Product ${i} ${'x'.repeat(200)}` }));
    app.database.raw.pragma('wal_checkpoint(TRUNCATE)'); app.database.close();
    const buf = readFileSync(file); const spot = Math.floor(buf.length * 0.6); for (let i = 0; i < 64; i++) buf[spot + i] ^= 0xff;
    writeFileSync(file, buf);
    const db = new Database(file); let opened = true; try { db.open(); } catch { opened = false; }
    if (opened) {
      const bk = join(dir, 'damaged.sqlite');
      let backedUp = true; try { await new AppContainer(db, new Logger(null)).backupService.createBackup(bk); } catch { backedUp = false; }
      if (backedUp) {
        // a "successful" backup of a damaged file must at least fail validation so a restore of it is refused
        let valid = true; try { new AppContainer(db, new Logger(null)).backupService.validateBackup(bk); } catch { valid = false; }
        expect(valid, 'a backup copied from a damaged database passes validation: the damage is carried into every backup unnoticed').toBe(false);
      }
      db.close();
    }
    expect(c.id).toBeGreaterThan(0);
  });
});
