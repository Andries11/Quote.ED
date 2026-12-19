// Ticket #385, migration 16: the PCs of a sync group and the letter each puts in its numbers (owner decision, 19 Dec 2026: a letter per PC).
// docs/DATABASE-CHANGES.md rules 3 and 6.
//   G1  nothing existing is lost or changed
//   G2  the list of PCs starts empty; a listed PC gets a syncId and a current time, like every synced row
//   G3  a letter can be held by one PC only (a second "B" is refused)
//   G4  the safety copy of the version-15 file is kept
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { FixedClock, acceptedQuote } from './helpers';

/** A version-15 file with an accepted quote and its invoice. */
function v15() {
  const { file } = databaseAtVersion(15);
  const db = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 15)); db.open();
  const app = new AppContainer(db, undefined, new FixedClock());
  app.invoiceService.convertFromQuote(acceptedQuote(app).quote.id);
  const before = dumpAll(db); db.close();
  return { file, before };
}
const open = (file: string) => { const d = new Database(file); d.open(); return d; };

describe('migration 16: the PCs of a sync group (#385)', () => {
  it('G1 nothing is lost or changed', () => {
    const { file, before } = v15();
    const db = open(file);
    expect(lostData(before, dumpAll(db))).toEqual([]);
    db.close();
  });
  it('G2 the list starts empty, and a listed PC gets a syncId and a current time', () => {
    const { file } = v15();
    const db = open(file);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM sync_pc').get()).toEqual({ n: 0 });
    db.raw.prepare("INSERT INTO sync_pc (letter, name, joinedAt) VALUES ('B', 'Laptop', '2026-12-19T10:00:00.000Z')").run();
    const row = db.raw.prepare('SELECT syncId, syncUpdatedAt FROM sync_pc').get() as { syncId: string; syncUpdatedAt: string };
    expect(row.syncId).toMatch(/^[0-9a-f]{32}$/);
    expect(row.syncUpdatedAt > '2026-01-01').toBe(true);
    db.close();
  });
  it('G3 one PC per letter', () => {
    const { file } = v15();
    const db = open(file);
    db.raw.prepare("INSERT INTO sync_pc (letter, name, joinedAt) VALUES ('B', 'Laptop', 'x')").run();
    expect(() => db.raw.prepare("INSERT INTO sync_pc (letter, name, joinedAt) VALUES ('B', 'Office PC', 'x')").run()).toThrow(/UNIQUE/);
    db.close();
  });
  it('G4 the safety copy is kept', () => {
    const { file } = v15();
    open(file).close();
    expect(existsSync(`${file}.pre-migration-v15.bak`)).toBe(true);
  });
});
