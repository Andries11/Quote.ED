// BUG (Homelander, updates sweep). Requirement (owner's ask for this sweep: "a migration that fails midway leaves the old data openable by the old version";
// docs/DATABASE-CHANGES.md "several app versions meet the same data... a one-version rollback stays safe"): if an update cannot finish upgrading the database,
// the user goes back to the previous app version and must be able to open their data.
// Found in src/infra/Database.ts migrate(): each pending migration runs in its OWN transaction, so when migration 16 of 11..17 fails, 11..15 stay applied and
// user_version is 15. The file is no longer a version-10 file, so the previous app (which knows 10) refuses it as "made by a newer version". Start-up says
// "Your data has not been changed", which is not true of the file, and nothing points the user at the safety copy.
// Expected: all pending migrations apply together, or none do (one transaction), so the old file is still exactly version 10.
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS, LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll } from './migrationHarness';

const upTo = (v: number) => MIGRATIONS.filter(m => m.version <= v);

describe('an upgrade that fails part way leaves the file exactly as the previous app version knew it', () => {
  it('migration 18 fails: the file is still schema version 10 and the previous app opens it with every row', () => {
    const { file } = databaseAtVersion(10);
    const old = new Database(file, undefined, upTo(10)); old.open();
    old.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES ('Thandi Nkosi','d','d')").run();
    const before = dumpAll(old); old.close();
    const broken = [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'fails', sql: 'INSERT INTO no_such_table VALUES (1);' }];
    expect(() => new Database(file, undefined, broken).open()).toThrow();
    const previousApp = new Database(file, undefined, upTo(10));
    expect(() => previousApp.open()).not.toThrow();
    expect(previousApp.schemaVersion).toBe(10);
    expect(dumpAll(previousApp)).toEqual(before);
    previousApp.close();
  });
});
