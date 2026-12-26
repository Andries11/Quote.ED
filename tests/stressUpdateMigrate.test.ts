// Sweep (updates, Homelander): upgrading real data from EVERY earlier schema version. Requirements (docs/DATABASE-CHANGES.md policies 1, 3, 5, 6; CLAUDE.md "never lost"):
//   M1 A database built at schema version N and filled with customers, products, materials, quotes, invoices (with payments), units and numbering
//      keeps every row and every old value after the upgrade to the latest version. The ONLY intended change is migration 11 (owner decision on #180):
//      a cancelled invoice owes 0.00. Expected values are the literals written below (10 x R450 = R4,500 etc.), not read back from the code.
//   M2 The safety copy `<db>.pre-migration-v<N>.bak` exists, holds exactly the old data, and opens with the OLD app (so an upgrade can be undone).
//   M3 Opening again does nothing (no new copy, no change); integrity and foreign keys are clean.
//   M4 Data written by each old version in turn survives the whole chain.
//   M5 A backup made at any old version restores into the current app, with its data, and the file made by a NEWER app is refused with nothing changed.
//   M6 A database a newer app made is refused untouched (no copy, no -wal, no change).
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { BackupService } from '../src/infra/BackupService';
import { Logger } from '../src/infra/Logger';
import { MIGRATIONS, LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { NewerDatabaseError } from '../src/domain/errors';
import { startupFailureMessage } from '../src/main/startupMessage';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { tempDir } from './helpers';

const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const upTo = (v: number) => MIGRATIONS.filter(m => m.version <= v);
const FROM = Array.from({ length: LATEST_SCHEMA_VERSION - 1 }, (_, i) => i + 1);   // 1 .. latest-1

/** A small shop's data written with columns that exist from version 1 on. */
function fill(db: Database): void {
  const r = db.raw;
  r.prepare("UPDATE seller_settings SET businessName='Karoo Leather', phone='021 555 0100', bankingDetails='FNB 62000000001', defaultTerms='50% deposit', defaultExpiryDays=14 WHERE id=1").run();
  const cust = r.prepare("INSERT INTO customer (name, companyName, phone, email, billingAddress, shippingAddress, active, createdDate, updatedDate) VALUES (?,?,?,?,?,?,?,?,?)");
  cust.run('Thandi Nkosi', 'Nkosi Saddlery', '082 555 0100', 'thandi@example.com', '1 Main Rd, Paarl', '', 1, '2026-01-05', '2026-01-05');
  cust.run("Zanele O'Brien-Müller", '', '083 555 0101', '', '2 Kerk St', '9 Courier Lane, Cape Town', 1, '2026-01-06', '2026-02-01');
  cust.run('Retired Client', 'Old Co', '', '', '', '', 0, '2025-01-01', '2025-06-01');
  r.prepare("INSERT INTO product (name, description, defaultUnitPrice, unitLabel, defaultProductionValue, defaultProductionUnit, active) VALUES ('Belt','Full grain','450.00','each','3','days',1)").run();
  r.prepare("INSERT INTO product (name, description, defaultUnitPrice, unitLabel, defaultProductionValue, defaultProductionUnit, active) VALUES ('Wallet','','1250.00','each','2','fortnights',1)").run();
  r.prepare("INSERT INTO material (name, description, unitOfMeasure, currentUnitCost, active) VALUES ('Hide','Cow','rolls','120.50',1)").run();
  r.prepare("INSERT INTO material (name, description, unitOfMeasure, currentUnitCost, active) VALUES ('Thread','','unit','15.00',0)").run();
  r.prepare("INSERT INTO product_material (productId, materialId, quantityRequired) VALUES (1,1,'0.5'),(1,2,'3'),(2,1,'0.25')").run();
  r.prepare("UPDATE sequence SET value=4 WHERE name='quote'").run();
  r.prepare("UPDATE sequence SET value=2 WHERE name='invoice'").run();
  const q = r.prepare(`INSERT INTO quote (quoteNumber, customerId, quoteDate, expiryDate, status, subject, productionValue, productionUnit, discountType, discountValue, discountAmount, subtotal, finalTotal, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  q.run('Q-0001', 1, '2026-02-01', '2026-02-15', 'DRAFT', 'Belts', '', '', 'NONE', '0.00', '0.00', '4500.00', '4500.00', 'n1', 't1', null, null, '2026-02-01T08:00:00.000Z', '2026-02-01T08:00:00.000Z');
  q.run('Q-0002', 2, '2026-02-02', '2026-02-16', 'IN_PRODUCTION', 'Wallets', '3', 'fortnights', 'PERCENT', '10', '125.00', '1250.00', '1125.00', '', '', '{"name":"Zanele"}', '{"businessName":"Karoo Leather"}', '2026-02-02T08:00:00.000Z', '2026-02-10T08:00:00.000Z');
  q.run('Q-0003', 1, '2026-02-03', '2026-02-17', 'INVOICED', 'Belts 2', '', '', 'FIXED', '450.00', '450.00', '4500.00', '4050.00', '', '', '{"name":"Thandi"}', '{"businessName":"Karoo Leather"}', '2026-02-03T08:00:00.000Z', '2026-02-20T08:00:00.000Z');
  q.run('Q-0004', 2, '2026-02-04', '2026-02-18', 'INVOICED', 'Wallet', '', '', 'NONE', '0.00', '0.00', '1250.00', '1250.00', '', '', '{"name":"Zanele"}', '{"businessName":"Karoo Leather"}', '2026-02-04T08:00:00.000Z', '2026-02-21T08:00:00.000Z');
  const qi = r.prepare('INSERT INTO quote_item (quoteId, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal) VALUES (?,?,?,?,?,?,?,?,?)');
  qi.run(1, 1, 1, 'Belt', 'Full grain', 'each', '10', '450.00', '4500.00');
  qi.run(2, 1, 2, 'Wallet', '', 'each', '1', '1250.00', '1250.00');
  qi.run(3, 1, 1, 'Belt', 'Full grain', 'each', '10', '450.00', '4500.00');
  qi.run(4, 1, 2, 'Wallet', '', 'each', '1', '1250.00', '1250.00');
  const inv = r.prepare(`INSERT INTO invoice (invoiceNumber, sourceQuoteId, customerId, invoiceDate, dueDate, status, paymentTerms, subject, discountType, discountValue, discountAmount, subtotal, paymentMade, finalTotal, balanceDue, notes, terms, customerSnapshot, sellerSnapshot, createdAt, updatedAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  inv.run('INV-0001', 3, 1, '2026-02-20', '2026-03-20', 'PARTIALLY_PAID', '30 days', 'Belts 2', 'FIXED', '450.00', '450.00', '4500.00', '1500.00', '4050.00', '2550.00', '', '', '{"name":"Thandi"}', '{"businessName":"Karoo Leather"}', '2026-02-20T08:00:00.000Z', '2026-03-01T08:00:00.000Z');
  inv.run('INV-0002', 4, 2, '2026-02-21', '2026-03-21', 'CANCELLED', '30 days', 'Wallet', 'NONE', '0.00', '0.00', '1250.00', '0.00', '1250.00', '1250.00', '', '', '{"name":"Zanele"}', '{"businessName":"Karoo Leather"}', '2026-02-21T08:00:00.000Z', '2026-03-02T08:00:00.000Z');
  const ii = r.prepare('INSERT INTO invoice_item (invoiceId, position, productId, productNameSnapshot, descriptionSnapshot, unitLabelSnapshot, quantity, unitPrice, lineTotal) VALUES (?,?,?,?,?,?,?,?,?)');
  ii.run(1, 1, 1, 'Belt', 'Full grain', 'each', '10', '450.00', '4500.00');
  ii.run(2, 1, 2, 'Wallet', '', 'each', '1', '1250.00', '1250.00');
}
const one = (db: Database, sql: string, ...p: unknown[]) => db.raw.prepare(sql).get(...p) as Record<string, unknown>;

describe('M1 to M3: upgrade from every earlier schema version', () => {
  for (const from of FROM) {
    it(`from version ${from}: nothing lost, hand-checked values, copy made and usable, second open does nothing`, () => {
      const { file, dir } = databaseAtVersion(from);
      const old = new Database(file, undefined, upTo(from)); old.open(); fill(old);
      const before = dumpAll(old); old.close();

      const db = new Database(file); db.open();
      expect(db.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
      const after = dumpAll(db);
      // the one intended change: from before version 11 a cancelled invoice owes nothing (#180)
      const expected = structuredClone(before);
      if (from < 11) expected.invoice[1].balanceDue = '0.00';
      expect(lostData(expected, after)).toEqual([]);
      for (const t of Object.keys(before)) expect(after[t].length, `${t} row count`).toBe(before[t].length);

      // hand-worked values (10 x R450 = R4,500; less R450 fixed = R4,050; paid R1,500 leaves R2,550)
      expect(one(db, "SELECT finalTotal, subtotal, discountAmount FROM quote WHERE quoteNumber='Q-0003'")).toEqual({ finalTotal: '4050.00', subtotal: '4500.00', discountAmount: '450.00' });
      expect(one(db, "SELECT finalTotal, paymentMade, balanceDue, status FROM invoice WHERE invoiceNumber='INV-0001'")).toEqual({ finalTotal: '4050.00', paymentMade: '1500.00', balanceDue: '2550.00', status: 'PARTIALLY_PAID' });
      expect(one(db, "SELECT finalTotal, paymentMade, balanceDue FROM invoice WHERE invoiceNumber='INV-0002'")).toEqual({ finalTotal: '1250.00', paymentMade: '0.00', balanceDue: from < 11 ? '0.00' : '1250.00' });
      expect(one(db, "SELECT lineTotal, quantity, unitPrice FROM quote_item WHERE quoteId=1")).toEqual({ lineTotal: '4500.00', quantity: '10', unitPrice: '450.00' });
      expect(one(db, "SELECT name FROM customer WHERE id=2").name).toBe("Zanele O'Brien-Müller");
      expect(one(db, "SELECT value FROM sequence WHERE name='quote'").value).toBe(4);
      expect(one(db, "SELECT value FROM sequence WHERE name='invoice'").value).toBe(2);
      expect(one(db, "SELECT COUNT(*) c FROM product_material").c).toBe(3);
      // new columns get sensible values for old rows
      if (from < 5) expect(one(db, "SELECT startedAt FROM quote WHERE quoteNumber='Q-0002'").startedAt).toBe('2026-02-10');
      if (from < 6) { expect(one(db, 'SELECT deliveryMethod d FROM customer WHERE id=2').d).toBe('COURIER'); expect(one(db, 'SELECT deliveryMethod d FROM customer WHERE id=1').d).toBe('COLLECTION'); expect(one(db, "SELECT deliveryMethod d FROM quote WHERE quoteNumber='Q-0002'").d).toBe('COURIER'); }
      if (from < 4) for (const u of ['days', 'weeks', 'months', 'fortnights']) expect(one(db, 'SELECT COUNT(*) c FROM production_unit WHERE name=?', u).c, `production unit ${u}`).toBe(1);
      if (from < 13) for (const u of ['each', 'meter', 'pair', 'rolls', 'unit']) expect(one(db, 'SELECT COUNT(*) c FROM material_unit WHERE name=?', u).c, `material unit ${u}`).toBe(1);
      expect(db.raw.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(db.raw.pragma('foreign_key_check')).toEqual([]);
      db.close();

      // M2: the safety copy holds exactly the old data and the OLD app opens it
      const bak = `${file}.pre-migration-v${from}.bak`;
      expect(existsSync(bak)).toBe(true);
      const copy = join(tempDir(), 'old.sqlite'); copyFileSync(bak, copy);
      const oldApp = new Database(copy, undefined, upTo(from)); oldApp.open();
      expect(dumpAll(oldApp)).toEqual(before);
      expect(oldApp.schemaVersion).toBe(from);
      oldApp.close();

      // M3: opening again changes nothing and makes no new copy
      const files = readdirSync(dir).filter(f => f.endsWith('.bak')).sort();
      const again = new Database(file); again.open();
      expect(dumpAll(again)).toEqual(after);
      again.close();
      expect(readdirSync(dir).filter(f => f.endsWith('.bak')).sort()).toEqual(files);
    });
  }
  it('an up-to-date file makes no safety copy and changes no row', () => {
    const { file, dir } = databaseAtVersion(LATEST_SCHEMA_VERSION);
    const db = new Database(file); db.open(); fill(db); const d = dumpAll(db); db.close();
    const again = new Database(file); again.open(); expect(dumpAll(again)).toEqual(d); again.close();
    expect(readdirSync(dir).filter(f => f.endsWith('.bak'))).toEqual([]);
  });
});

describe('M4 data written by each old version survives the whole chain', () => {
  it('one customer and one quote written while the app was at every version 1..latest are all there after the final upgrade, ids and numbers unchanged', () => {
    const dir = tempDir(); const file = join(dir, 'data.sqlite');
    for (const v of MIGRATIONS.map(m => m.version)) {
      const db = new Database(file, undefined, upTo(v)); db.open();
      db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES (?, 'd', 'd')").run(`Customer from v${v}`);
      db.raw.prepare("INSERT INTO quote (quoteNumber, customerId, quoteDate, status, subtotal, finalTotal, createdAt, updatedAt) VALUES (?, ?, '2026-01-01', 'DRAFT', ?, ?, 'a', 'b')").run(`Q-${String(v).padStart(4, '0')}`, v, `${v}00.50`, `${v}00.50`);
      db.close();
    }
    const db = new Database(file); db.open();
    const rows = db.raw.prepare('SELECT c.id, c.name, q.quoteNumber, q.finalTotal FROM customer c JOIN quote q ON q.customerId = c.id ORDER BY c.id').all() as Record<string, unknown>[];
    expect(rows).toHaveLength(LATEST_SCHEMA_VERSION);
    rows.forEach((r, i) => expect(r).toEqual({ id: i + 1, name: `Customer from v${i + 1}`, quoteNumber: `Q-${String(i + 1).padStart(4, '0')}`, finalTotal: `${i + 1}00.50` }));
    db.close();
  });
});

describe('M5 old backups restore into the current app; newer ones are refused', () => {
  for (const from of [1, 5, 10, 12, 16]) {
    it(`a backup file made at version ${from} restores, is upgraded, keeps its data, and the replaced data is kept as a safety copy`, async () => {
      const { file: bakFile } = databaseAtVersion(from);
      const old = new Database(bakFile, undefined, upTo(from)); old.open(); fill(old); const before = dumpAll(old); old.close();
      const dir = tempDir();
      const live = new Database(join(dir, 'live.sqlite')); live.open();
      live.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Live Customer','d','d')").run();
      const svc = new BackupService(live, new Logger(null));
      await svc.restoreBackup(bakFile);
      expect(live.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
      const expected = structuredClone(before); if (from < 11) expected.invoice[1].balanceDue = '0.00';
      expect(lostData(expected, dumpAll(live))).toEqual([]);
      expect(one(live, "SELECT COUNT(*) c FROM customer WHERE name='Live Customer'").c).toBe(0);
      const safety = new Database(join(dir, 'live.sqlite.before-restore.bak'), undefined, MIGRATIONS); safety.open();
      expect(one(safety, "SELECT COUNT(*) c FROM customer WHERE name='Live Customer'").c).toBe(1);
      safety.close(); live.close();
    });
  }
  it('a backup from a NEWER app (one version higher) is refused with a friendly message and the live data is untouched', async () => {
    const newerApp = [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'future', sql: "ALTER TABLE customer ADD COLUMN nick TEXT NOT NULL DEFAULT '';" }];
    const nf = join(tempDir(), 'newer.sqlite'); const n = new Database(nf, undefined, newerApp); n.open(); n.raw.pragma('journal_mode = DELETE'); n.close();
    const dir = tempDir(); const live = new Database(join(dir, 'live.sqlite')); live.open();
    live.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Mine','d','d')").run();
    const before = dumpAll(live);
    await expect(new BackupService(live, new Logger(null)).restoreBackup(nf)).rejects.toThrow(/newer version/i);
    expect(dumpAll(live)).toEqual(before);
    expect(readdirSync(dir).filter(f => /before-restore|restoring/.test(f))).toEqual([]);
    live.close();
  });
});

describe('M6 a newer database is refused untouched', () => {
  const newerApp = [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'future', sql: "ALTER TABLE customer ADD COLUMN nick TEXT NOT NULL DEFAULT '';" }];
  for (const jump of [1, 2, 1000]) {
    it(`file ${jump} version(s) ahead: friendly message, same bytes, no copy, no -wal/-shm, still opens in the newer app afterwards`, () => {
      const dir = tempDir(); const file = join(dir, 'data.sqlite');
      const n = new Database(file, undefined, newerApp); n.open(); n.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Future Data','d','d')").run();
      n.raw.pragma('wal_checkpoint(TRUNCATE)'); n.raw.pragma('journal_mode = DELETE'); n.raw.pragma(`user_version = ${LATEST_SCHEMA_VERSION + jump}`); n.close();
      const h = sha(file), listing = readdirSync(dir).sort();
      let err: unknown; try { new Database(file).open(); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(NewerDatabaseError);
      expect(startupFailureMessage(err)).toMatch(/newer version/i);
      expect(startupFailureMessage(err)).not.toMatch(/\.sqlite|[A-Z]:\\|\/tmp/);
      expect(sha(file)).toBe(h); expect(readdirSync(dir).sort()).toEqual(listing);
      const data = new Database(file, undefined, [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + jump, name: 'x', sql: 'SELECT 1;' }]); data.open();   // an app that knows that version still reads it
      expect(one(data, "SELECT name FROM customer").name).toBe('Future Data'); data.close();
    });
  }
});
