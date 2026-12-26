// Sweep (updates, Homelander): an upgrade that cannot finish, a big database, and real backup files. Requirements (docs/DATABASE-CHANGES.md, CLAUDE.md "never lost"):
//   F2 If a migration fails, no row is lost or changed and the safety copy opens with the old app.
//   L1 A shop with tens of thousands of rows upgrades without losing any row.
//   R1 Real backups from the project (read only; copies are used): they open with the current code, with every row unchanged; an older app refuses them untouched;
//      the app's own services can read them.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { Database } from '../src/infra/Database';
import { BackupService } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { MIGRATIONS, LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { NewerDatabaseError } from '../src/domain/errors';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { fakePlatform, FixedClock, tempDir } from './helpers';

const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const upTo = (v: number) => MIGRATIONS.filter(m => m.version <= v);
const seed = (db: Database) => {
  db.raw.prepare("INSERT INTO customer (name, phone, createdDate, updatedDate) VALUES ('Thandi Nkosi','082 555 0100','d','d'), ('Zanele','083','d','d')").run();
  db.raw.prepare("INSERT INTO quote (quoteNumber, customerId, quoteDate, status, subtotal, finalTotal, createdAt, updatedAt) VALUES ('Q-0001',1,'2026-01-01','DRAFT','4500.00','4500.00','a','b')").run();
};

describe('F2 a migration fails', () => {
  const bad = (version: number) => ({ version, name: 'bad', sql: "ALTER TABLE customer ADD COLUMN extra TEXT NOT NULL DEFAULT ''; INSERT INTO no_such_table VALUES (1);" });
  it('the failing migration leaves no trace (its first statement is rolled back), every row is intact, and the safety copy opens with the old app', () => {
    const from = 10;
    const { file } = databaseAtVersion(from);
    const old = new Database(file, undefined, upTo(from)); old.open(); seed(old); const before = dumpAll(old); old.close();
    expect(() => new Database(file, undefined, [...MIGRATIONS, bad(LATEST_SCHEMA_VERSION + 1)]).open()).toThrow();
    const probe = new Database(file); probe.open();
    expect(probe.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect((probe.raw.prepare('PRAGMA table_info(customer)').all() as { name: string }[]).map(c => c.name)).not.toContain('extra');
    const expected = structuredClone(before); expected.invoice = [];
    expect(lostData(expected, dumpAll(probe))).toEqual([]);
    probe.close();
    const copy = join(tempDir(), 'old.sqlite'); copyFileSync(`${file}.pre-migration-v${from}.bak`, copy);
    const oldApp = new Database(copy, undefined, upTo(from)); oldApp.open();
    expect(dumpAll(oldApp)).toEqual(before); oldApp.close();
  });
});

describe('L1 a big shop upgrades', () => {
  it('5,000 customers, 30,000 quotes with 90,000 lines and 15,000 invoices from version 1: every row and total is kept (checked with sums worked out by hand)', () => {
    const { file } = databaseAtVersion(1);
    const old = new Database(file, undefined, upTo(1)); old.open();
    old.transaction(() => {
      old.raw.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 5000)
        INSERT INTO customer (name, createdDate, updatedDate) SELECT 'Customer ' || i, 'd', 'd' FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 30000)
        INSERT INTO quote (quoteNumber, customerId, quoteDate, status, subtotal, finalTotal, createdAt, updatedAt)
          SELECT 'Q-' || i, 1 + (i % 5000), '2026-01-01', CASE WHEN i <= 15000 THEN 'INVOICED' ELSE 'DRAFT' END, '300.00', '300.00', 'a', 'b' FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 90000)
        INSERT INTO quote_item (quoteId, position, productNameSnapshot, quantity, unitPrice, lineTotal) SELECT 1 + ((i-1) % 30000), 1 + ((i-1) / 30000), 'Belt', '1', '100.00', '100.00' FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 15000)
        INSERT INTO invoice (invoiceNumber, sourceQuoteId, customerId, invoiceDate, dueDate, status, subtotal, paymentMade, finalTotal, balanceDue, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
          SELECT 'INV-' || i, i, 1 + (i % 5000), '2026-02-01', '2026-03-01', CASE WHEN i % 3 = 0 THEN 'CANCELLED' ELSE 'ISSUED' END, '300.00', '0.00', '300.00', '300.00', '{}', '{}', 'a', 'b' FROM n;`);
    });
    old.close();
    const db = new Database(file); db.open();
    const c = (sql: string) => (db.raw.prepare(sql).get() as { c: number }).c;
    expect(c('SELECT COUNT(*) c FROM customer')).toBe(5000);
    expect(c('SELECT COUNT(*) c FROM quote')).toBe(30000);
    expect(c('SELECT COUNT(*) c FROM quote_item')).toBe(90000);
    expect(c('SELECT COUNT(*) c FROM invoice')).toBe(15000);
    expect(c("SELECT SUM(CAST(lineTotal AS REAL)) c FROM quote_item")).toBe(9_000_000);               // 90,000 x R100
    expect(c("SELECT COUNT(*) c FROM quote WHERE finalTotal = '300.00'")).toBe(30000);
    expect(c("SELECT COUNT(*) c FROM invoice WHERE status='CANCELLED' AND balanceDue='0.00'")).toBe(5000);   // every third invoice, migration 11 (#180)
    expect(c("SELECT COUNT(*) c FROM invoice WHERE status='ISSUED' AND balanceDue='300.00'")).toBe(10000);
    expect(db.raw.pragma('integrity_check', { simple: true })).toBe('ok');
    db.close();
    expect(statSync(`${file}.pre-migration-v1.bak`).size).toBeGreaterThan(1_000_000);
  });
});

const ZOHO = '/mnt/project-files/zoho-import/';
const LARGE = '/mnt/project-files/backups-215/';
describe.skipIf(!existsSync(`${ZOHO}Quote.ED-From-ZOHO-backup.sqlite`))('R1 the real ZOHO import backups (copies only)', () => {
  for (const name of ['Quote.ED-From-ZOHO-backup.sqlite', 'Quote.ED-From-ZOHO-backup-fixed.sqlite']) {
    it(`${name}: opens with the current code, every row unchanged, older app refuses it untouched, the services read it, a restore into a fresh app keeps it all`, async () => {
      const dir = tempDir(); const file = join(dir, 'data.sqlite'); copyFileSync(`${ZOHO}${name}`, file);
      const ro = new BetterSqlite3(file, { readonly: true });
      const tables = (ro.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map(t => t.name);
      const before: Record<string, unknown[]> = {}; for (const t of tables) before[t] = ro.prepare(`SELECT * FROM "${t}"`).all();
      const version = ro.pragma('user_version', { simple: true }) as number; ro.close();
      const h = sha(file);
      // an app one version older refuses it and leaves the bytes alone
      if (version === LATEST_SCHEMA_VERSION) {
        expect(() => new Database(file, undefined, MIGRATIONS.slice(0, -1)).open()).toThrow(NewerDatabaseError);
        expect(sha(file)).toBe(h);
      }
      const db = new Database(file); db.open();
      const after = dumpAll(db);
      expect(lostData(before as never, after)).toEqual([]);
      for (const t of tables) expect(after[t].length, t).toBe(before[t].length);
      expect(db.raw.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(db.raw.pragma('foreign_key_check')).toEqual([]);
      const app = new AppContainer(db, undefined, new FixedClock('2026-12-26'), fakePlatform());
      const quotes = app.quoteService.search(''); expect(quotes).toHaveLength(before.quote.length);
      for (const q of quotes) expect(() => app.quoteService.get(q.id), q.quoteNumber).not.toThrow();
      expect(() => app.dashboardService.load()).not.toThrow(); expect(() => app.dashboardService.jobBoard()).not.toThrow();
      expect(() => app.financeService.sales()).not.toThrow();
      // restore it into another live app
      const live = new Database(join(tempDir(), 'live.sqlite')); live.open();
      await new BackupService(live, new Logger(null)).restoreBackup(file);
      expect(lostData(before as never, dumpAll(live))).toEqual([]);
      live.close(); db.close();
    });
  }
});

describe.skipIf(!existsSync(`${LARGE}Quote.ED-large-backup.sqlite`))('R1 the real large backup (copy only)', () => {
  it('opens with the current code with nothing lost, and the older app refuses it untouched', () => {
    const dir = tempDir(); const file = join(dir, 'data.sqlite'); copyFileSync(`${LARGE}Quote.ED-large-backup.sqlite`, file);
    const ro = new BetterSqlite3(file, { readonly: true });
    const count = (t: string) => (ro.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;
    const before = { customer: count('customer'), quote: count('quote'), quote_item: count('quote_item'), invoice: count('invoice'), product: count('product'), material: count('material') };
    const sums = ro.prepare("SELECT SUM(CAST(finalTotal AS REAL)) q FROM quote").get();
    const version = ro.pragma('user_version', { simple: true }) as number; ro.close();
    if (version === LATEST_SCHEMA_VERSION) { const h = sha(file); expect(() => new Database(file, undefined, MIGRATIONS.slice(0, -1)).open()).toThrow(NewerDatabaseError); expect(sha(file)).toBe(h); }
    const db = new Database(file); db.open();
    for (const [t, n] of Object.entries(before)) expect((db.raw.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c, t).toBe(n);
    expect(db.raw.prepare("SELECT SUM(CAST(finalTotal AS REAL)) q FROM quote").get()).toEqual(sums);
    expect(db.raw.pragma('quick_check', { simple: true })).toBe('ok');
    db.close(); rmSync(dir, { recursive: true, force: true });
  }, 120_000);   // 465 MB copy plus a full check; the db pool's 30 s is too short for a file this size, and nothing is weakened
});
