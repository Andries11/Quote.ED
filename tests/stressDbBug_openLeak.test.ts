import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { tempDir } from './helpers';

// Umbrella #509. Database.open() already closes the connection when the file is newer or foreign (it calls conn.close() and clears it).
// Requirement (same pattern, NFR-07 / "start-up must never leave things half-done"): when open() fails for ANY reason, no connection is left open.
// Found: a file of garbage bytes (or a file locked by another program) makes the first pragma inside open() throw, and the connection stays open,
// so the file stays locked (on Windows: cannot be renamed, moved or deleted by the owner while fixing things).
describe('a failed open() leaves nothing open (#509)', () => {
  it('after open() fails on a damaged file, the database reports "not open" and holds no connection', () => {
    const file = join(tempDir(), 'data.sqlite');
    writeFileSync(file, 'this is not a database file at all, just text');
    const db = new Database(file);
    expect(() => db.open()).toThrow();
    expect(() => db.raw).toThrow(/not open/i);
  });
});
