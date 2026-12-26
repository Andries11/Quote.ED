// BUG (Kimiko-2 load sweep). Requirement: owner "the data is safe, stored and never lost"; a quote or payment the app has confirmed must survive a power cut.
// In WAL mode SQLite's synchronous=NORMAL does not flush the log on commit, so a power cut or Windows crash can lose the last committed transactions
// (the file stays valid, but a saved quote or payment can be gone). The app should run with synchronous=FULL (2) or EXTRA (3).
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { tempDir } from './helpers';

describe('commits are flushed to disk before the app says "saved"', () => {
  it('a NEW database file runs with synchronous FULL or better', () => {
    const db = new Database(join(tempDir(), 'new.sqlite')); db.open();
    expect(db.raw.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.raw.pragma('synchronous', { simple: true }), '1 = NORMAL: the last commits can be lost on power failure').toBeGreaterThanOrEqual(2);
    db.close();
  });
  it('an EXISTING database file reopened (the normal start of the app) runs with synchronous FULL or better', () => {
    const file = join(tempDir(), 'old.sqlite');
    const first = new Database(file); first.open(); first.close();
    const again = new Database(file); again.open();
    expect(again.raw.pragma('synchronous', { simple: true }), '1 = NORMAL: the last commits can be lost on power failure').toBeGreaterThanOrEqual(2);
    again.close();
  });
});
