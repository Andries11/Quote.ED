// Ticket #199, migration 5: quote gets a nullable "startedAt" (the day the job was moved to In production).
// Policy (docs/DATABASE-CHANGES.md): additive only, nothing lost, safety copy kept.
//   M1  Nothing in a version-4 database is lost or changed when migrated to the latest layout.
//   M2  A quote already In production gets its last-update DATE as the start date (the best the old data knows); every other quote stays empty.
//   M3  The safety copy of the version-4 file is kept next to the database.
//   M4  A brand-new database has the column, empty.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function oldDatabaseWithQuotes() {
  const { file } = databaseAtVersion(4);
  const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 4)); old.open();
  const add = old.raw.prepare("INSERT INTO quote (quoteNumber, quoteDate, status, createdAt, updatedAt) VALUES (?, '2026-03-01', ?, '2026-03-01T08:00:00.000Z', ?)");
  add.run('Q-1', 'ACCEPTED', '2026-03-02T09:00:00.000Z');
  add.run('Q-2', 'IN_PRODUCTION', '2026-03-07T10:20:30.000Z');
  add.run('Q-3', 'COMPLETED', '2026-03-09T11:00:00.000Z');
  add.run('Q-4', 'DRAFT', '2026-03-01T08:00:00.000Z');
  const before = dumpAll(old); old.close();
  return { file, before };
}

describe('migration 5: quote.startedAt (#199)', () => {
  it('M1: nothing is lost', () => {
    const { file, before } = oldDatabaseWithQuotes();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    now.close();
  });

  it('M2: only quotes already In production get a start date (their last-update day)', () => {
    const { file } = oldDatabaseWithQuotes();
    const now = new Database(file); now.open();
    const rows = now.raw.prepare('SELECT quoteNumber, startedAt FROM quote ORDER BY id').all();
    expect(rows).toEqual([
      { quoteNumber: 'Q-1', startedAt: null }, { quoteNumber: 'Q-2', startedAt: '2026-03-07' },
      { quoteNumber: 'Q-3', startedAt: null }, { quoteNumber: 'Q-4', startedAt: null },
    ]);
    now.close();
  });

  it('M3: the safety copy of the old file is kept', () => {
    const { file } = oldDatabaseWithQuotes();
    const now = new Database(file); now.open(); now.close();
    expect(existsSync(`${file}.pre-migration-v4.bak`)).toBe(true);
  });

  it('M4: a new database has the column', () => {
    const db = new Database(':memory:'); db.open();
    expect((db.raw.prepare('PRAGMA table_info(quote)').all() as { name: string }[]).map(c => c.name)).toContain('startedAt');
    db.close();
  });
});
