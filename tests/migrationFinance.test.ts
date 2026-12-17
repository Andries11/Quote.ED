// Ticket #255, migration 10: cost columns on product, quote_item and invoice_item. Additive only (docs/DATABASE-CHANGES.md).
//   M1  Nothing in a version-9 database is lost
//   M2  Old products and lines get an empty cost ("not set"), their prices are untouched
//   M3  The safety copy of the version-9 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function old() {
  const { file } = databaseAtVersion(9);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 9)); db.open();
  db.raw.prepare("INSERT INTO product (name, defaultUnitPrice) VALUES ('Wallet', '850.00')").run();
  const before = dumpAll(db); db.close();
  return { file, before };
}

describe('migration 10: product and line cost (#255)', () => {
  it('M1: nothing is lost', () => { const { file, before } = old(); const n = new Database(file); n.open(); expect(lostData(before, dumpAll(n))).toEqual([]); n.close(); });
  it('M2: old products have no cost and keep their price', () => {
    const { file } = old(); const n = new Database(file); n.open();
    const r = n.raw.prepare('SELECT * FROM product').get() as Record<string, string>;
    expect([r.defaultUnitPrice, r.defaultUnitCost]).toEqual(['850.00', '']);
    for (const t of ['quote_item', 'invoice_item']) expect((n.raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map(c => c.name)).toContain('unitCost');
    n.close();
  });
  it('M3: the safety copy is kept', () => { const { file } = old(); const n = new Database(file); n.open(); n.close(); expect(existsSync(`${file}.pre-migration-v9.bak`)).toBe(true); });
});
