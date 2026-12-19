// Ticket #381, migration 12 (part 1 of live sync, design #380): every syncable row gets a globally unique id (syncId) and a last-changed
// time (syncUpdatedAt); deletions are remembered in sync_tombstone. Owner rule on #380: newest edit wins, so a row of unknown age must LOSE to any
// real edit: old rows are stamped with the epoch (1970), not "now". docs/DATABASE-CHANGES.md rule 3 (data test) applies.
//   S1  nothing is lost or changed in any existing table
//   S2  every existing row in every syncable table gets a non-empty syncId, all different, and the epoch syncUpdatedAt
//   S3  a row added later gets its own different syncId and a current syncUpdatedAt
//   S4  editing a row moves its syncUpdatedAt forward, and keeps its syncId
//   S5  deleting a row writes a tombstone with the table and syncId. Its lines leave none: from migration 14 (#407) lines move with their quote,
//       so only the quote's deletion is recorded (changed from #381, where lines were recorded too and filled the table on every save)
//   S6  the safety copy of the version-11 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

const TABLES = ['customer', 'product', 'material', 'product_material', 'quote', 'quote_item', 'invoice', 'invoice_item', 'production_unit'];
const EPOCH = '1970-01-01T00:00:00.000Z';

/** A version-11 file with one accepted 10 x R450 quote and its invoice, so every table above holds at least one row. */
function old() {
  const { file } = databaseAtVersion(11);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 11)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  const q = acceptedQuote(app).quote;
  app.invoiceService.convertFromQuote(q.id);
  db.raw.prepare("INSERT INTO material (name) VALUES ('Thread')").run();
  db.raw.prepare('INSERT INTO product_material (productId, materialId, quantityRequired) SELECT (SELECT MIN(id) FROM product), (SELECT MIN(id) FROM material), \'1\'').run();
  const before = dumpAll(db); db.close();
  return { file, before };
}
const open = (file: string) => { const d = new Database(file); d.open(); return d; };

describe('migration 12: unique ids and change tracking (#381)', () => {
  it('S1: no existing data is lost or changed', () => {
    const { file, before } = old();
    const n = open(file);
    expect(lostData(before, dumpAll(n))).toEqual([]);
    n.close();
  });
  it('S2: every existing row has its own syncId and the epoch syncUpdatedAt', () => {
    const { file, before } = old();
    const n = open(file);
    for (const t of TABLES) {
      expect(before[t].length, `${t} needs a row in this test`).toBeGreaterThan(0);
      const rows = n.raw.prepare(`SELECT syncId, syncUpdatedAt FROM ${t}`).all() as { syncId: string; syncUpdatedAt: string }[];
      expect(rows.length).toBe(before[t].length);
      expect(new Set(rows.map(r => r.syncId)).size, `${t} syncIds must all differ`).toBe(rows.length);
      for (const r of rows) { expect(r.syncId).not.toBe(''); expect(r.syncUpdatedAt).toBe(EPOCH); }
    }
    n.close();
  });
  it('S3: a new row gets a different syncId and a current syncUpdatedAt', () => {
    const { file } = old();
    const n = open(file);
    n.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('A', 'x', 'x'), ('B', 'x', 'x')").run();
    const rows = n.raw.prepare("SELECT syncId, syncUpdatedAt FROM customer WHERE name IN ('A','B')").all() as { syncId: string; syncUpdatedAt: string }[];
    expect(rows[0].syncId).not.toBe(''); expect(rows[1].syncId).not.toBe(rows[0].syncId);
    for (const r of rows) expect(r.syncUpdatedAt > '2020-01-01').toBe(true);
    n.close();
  });
  it('S4: editing a row moves syncUpdatedAt forward and keeps syncId', () => {
    const { file } = old();
    const n = open(file);
    const first = n.raw.prepare('SELECT id, syncId FROM customer ORDER BY id LIMIT 1').get() as { id: number; syncId: string };
    n.raw.prepare("UPDATE customer SET name = 'Renamed' WHERE id = ?").run(first.id);
    const after = n.raw.prepare('SELECT syncId, syncUpdatedAt FROM customer WHERE id = ?').get(first.id) as { syncId: string; syncUpdatedAt: string };
    expect(after.syncId).toBe(first.syncId);
    expect(after.syncUpdatedAt > EPOCH).toBe(true);
    n.close();
  });
  it('S5: deleting a quote leaves its tombstone, and none for its lines (#407)', () => {
    const { file } = old();
    const n = open(file);
    const quote = n.raw.prepare('SELECT id, syncId FROM quote LIMIT 1').get() as { id: number; syncId: string };
    const lineIds = (n.raw.prepare('SELECT syncId FROM quote_item WHERE quoteId = ?').all(quote.id) as { syncId: string }[]).map(r => r.syncId);
    n.raw.pragma('foreign_keys = OFF'); n.raw.prepare('DELETE FROM invoice_item').run(); n.raw.prepare('DELETE FROM invoice').run(); n.raw.pragma('foreign_keys = ON');
    n.raw.prepare('DELETE FROM quote WHERE id = ?').run(quote.id);
    const t = n.raw.prepare('SELECT tableName, syncId FROM sync_tombstone').all() as { tableName: string; syncId: string }[];
    expect(t).toContainEqual({ tableName: 'quote', syncId: quote.syncId });
    expect(lineIds.length).toBeGreaterThan(0);
    for (const id of lineIds) expect(t).not.toContainEqual({ tableName: 'quote_item', syncId: id });
    n.close();
  });
  it('S6: the safety copy is kept', () => {
    const { file } = old();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v11.bak`)).toBe(true);
  });
});
