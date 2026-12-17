// Ticket #253, migration 9: structured billing and shipping address columns on customer. Additive only (docs/DATABASE-CHANGES.md).
//   M1  Nothing in a version-8 database is lost
//   M2  The old address text is untouched and the ten new fields start empty
//   M3  The safety copy of the version-8 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function old() {
  const { file } = databaseAtVersion(8);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 8)); db.open();
  db.raw.prepare("INSERT INTO customer (name, billingAddress, shippingAddress, createdDate, updatedDate) VALUES ('C', '12 Tannery Rd, Paarl', '5 Harbour Rd', 'd', 'd')").run();
  const before = dumpAll(db); db.close();
  return { file, before };
}

describe('migration 9: structured customer address (#253)', () => {
  it('M1: nothing is lost', () => { const { file, before } = old(); const n = new Database(file); n.open(); expect(lostData(before, dumpAll(n))).toEqual([]); n.close(); });
  it('M2: the old text is kept and the new fields are empty', () => {
    const { file } = old(); const n = new Database(file); n.open();
    const r = n.raw.prepare('SELECT * FROM customer').get() as Record<string, string>;
    expect([r.billingAddress, r.shippingAddress]).toEqual(['12 Tannery Rd, Paarl', '5 Harbour Rd']);
    for (const k of ['Street', 'Suburb', 'City', 'Province', 'PostalCode']) { expect(r[`billing${k}`], k).toBe(''); expect(r[`shipping${k}`], k).toBe(''); }
    n.close();
  });
  it('M3: the safety copy is kept', () => { const { file } = old(); const n = new Database(file); n.open(); n.close(); expect(existsSync(`${file}.pre-migration-v8.bak`)).toBe(true); });
});
