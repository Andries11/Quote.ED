// Ticket #241, migration 8: private production time on quote lines. Additive only (docs/DATABASE-CHANGES.md).
//   M1  Nothing in a version-7 database is lost
//   M2  Existing quote lines get an empty private time (the old quote-level time is untouched)
//   M3  The safety copy of the version-7 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function old() {
  const { file } = databaseAtVersion(7);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 7)); db.open();
  db.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('C', 'd', 'd')").run();
  db.raw.prepare(`INSERT INTO quote (quoteNumber, customerId, quoteDate, status, productionValue, productionUnit, createdAt, updatedAt) VALUES ('QT-1', 1, '2026-03-01', 'DRAFT', '3', 'days', 'n', 'n')`).run();
  db.raw.prepare(`INSERT INTO quote_item (quoteId, position, productNameSnapshot, quantity, unitPrice, lineTotal) VALUES (1, 1, 'Belt', '1', '10.00', '10.00')`).run();
  const before = dumpAll(db); db.close();
  return { file, before };
}

describe('migration 8: private line production time (#241)', () => {
  it('M1: nothing is lost', () => { const { file, before } = old(); const n = new Database(file); n.open(); expect(lostData(before, dumpAll(n))).toEqual([]); n.close(); });
  it('M2: existing lines start with an empty private time', () => {
    const { file } = old(); const n = new Database(file); n.open();
    expect(n.raw.prepare('SELECT productionValue v, productionUnit u FROM quote_item').get()).toEqual({ v: '', u: '' });
    expect(n.raw.prepare('SELECT productionValue v FROM quote').get()).toEqual({ v: '3' });
    n.close();
  });
  it('M3: the safety copy is kept', () => { const { file } = old(); const n = new Database(file); n.open(); n.close(); expect(existsSync(`${file}.pre-migration-v7.bak`)).toBe(true); });
});
