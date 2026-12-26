// Ticket #547, migration 20 (owner request, 26 Dec 2026). docs/DATABASE-CHANGES.md rules 3 and 6.
//   R1 nothing existing is lost or changed (a version-19 file with a customer, quote and invoice)
//   R2 sync_received is seeded from the sync time of every customer, product, material, quote and invoice, so an update makes no false clash
//   R3 the replaced-edit list starts empty and the dropped counter starts at 0
//   R4 the safety copy of the version-19 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

const open = (file: string) => { const d = new Database(file); d.open(); return d; };

/** A version-19 file: an accepted 10 x R450 quote, its invoice, and a material. */
function v19() {
  const { file } = databaseAtVersion(19);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 19)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id);
  app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'each', currentUnitCost: '5.00' });
  const before = dumpAll(db); db.close();
  return { file, before };
}

describe('migration 20: replaced edits (#547)', () => {
  it('R1 nothing is lost or changed', () => {
    const { file, before } = v19();
    const db = open(file);
    expect(lostData(before, dumpAll(db))).toEqual([]);
    db.close();
  });
  it('R2 sync_received holds the sync time of each tracked record', () => {
    const { file } = v19();
    const db = open(file);
    for (const t of ['customer', 'product', 'material', 'quote', 'invoice']) {
      const rows = db.raw.prepare(`SELECT syncId, syncUpdatedAt FROM ${t}`).all() as { syncId: string; syncUpdatedAt: string }[];
      expect(rows.length, `${t} has a row in the test data`).toBeGreaterThan(0);
      for (const r of rows) expect(db.raw.prepare('SELECT at FROM sync_received WHERE tableName = ? AND syncId = ?').get(t, r.syncId), t).toEqual({ at: r.syncUpdatedAt });
    }
    db.close();
  });
  it('R3 the list starts empty', () => {
    const { file } = v19();
    const db = open(file);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM replaced_edit').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT dropped FROM replaced_edit_note').get()).toEqual({ dropped: 0 });
    db.close();
  });
  it('R4 the safety copy is kept', () => {
    const { file } = v19();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v19.bak`)).toBe(true);
  });
});
