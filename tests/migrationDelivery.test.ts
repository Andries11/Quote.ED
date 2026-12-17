// Ticket #234, migration 6: customers and quotes get a delivery method, settings get a collection address.
// Policy (docs/DATABASE-CHANGES.md): additive only, nothing lost, safety copy kept.
//   M1  Nothing in a version-5 database is lost or changed when migrated to the latest layout.
//   M2  A customer who already has a shipping address starts on COURIER (so their documents print as before); one without starts on COLLECTION.
//   M3  A quote follows its customer's method; the collection address starts as the owner's address.
//   M4  The safety copy of the version-5 file is kept next to the database.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function oldDatabase() {
  const { file } = databaseAtVersion(5);
  const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 5)); old.open();
  old.raw.prepare("INSERT INTO customer (name, shippingAddress, createdDate, updatedDate) VALUES ('Ships', '5 Harbour Rd', 'd', 'd')").run();
  old.raw.prepare("INSERT INTO customer (name, shippingAddress, createdDate, updatedDate) VALUES ('Collects', '', 'd', 'd')").run();
  old.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, customerId, createdAt, updatedAt) VALUES ('Q-1', '2026-03-01', 1, 'd', 'd')").run();
  old.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, customerId, createdAt, updatedAt) VALUES ('Q-2', '2026-03-01', 2, 'd', 'd')").run();
  const before = dumpAll(old); old.close();
  return { file, before };
}

describe('migration 6: delivery method (#234)', () => {
  it('M1: nothing is lost', () => {
    const { file, before } = oldDatabase();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    now.close();
  });
  it('M2: customers start on Courier only when they already have a shipping address', () => {
    const { file } = oldDatabase();
    const now = new Database(file); now.open();
    const rows = now.raw.prepare('SELECT name, deliveryMethod FROM customer ORDER BY id').all();
    expect(rows).toEqual([{ name: 'Ships', deliveryMethod: 'COURIER' }, { name: 'Collects', deliveryMethod: 'COLLECTION' }]);
    now.close();
  });
  it('M3: quotes follow their customer; the collection address starts as the owner address', () => {
    const { file } = oldDatabase();
    const now = new Database(file); now.open();
    expect(now.raw.prepare('SELECT quoteNumber, deliveryMethod FROM quote ORDER BY id').all()).toEqual([{ quoteNumber: 'Q-1', deliveryMethod: 'COURIER' }, { quoteNumber: 'Q-2', deliveryMethod: 'COLLECTION' }]);
    expect((now.raw.prepare('SELECT collectionAddress FROM seller_settings').get() as { collectionAddress: string }).collectionAddress).toBe('207 Marshall, Polokwane, Limpopo');
    now.close();
  });
  it('M4: the safety copy of the old file is kept', () => {
    const { file } = oldDatabase();
    const now = new Database(file); now.open(); now.close();
    expect(existsSync(`${file}.pre-migration-v5.bak`)).toBe(true);
  });
});
