// BUG (Homelander, updates sweep). Requirement: docs/DATABASE-CHANGES.md policy 6 "The pre-migration safety backup is kept" and Database.ts: "takes a pre-migration
// backup if the schema is out of date, then migrates". The point of the copy is that, whatever goes wrong while upgrading, the data as it was just before is on disk.
// Found in src/infra/Database.ts backupBeforeMigration(): `if (!existsSync(target)) copyFileSync(...)`. Any file already at `<db>.pre-migration-v<N>.bak`
// (a copy cut short by a power failure, or the copy from an EARLIER upgrade at the same version, for example before a restore of an older backup)
// means NO new copy is taken, and the upgrade goes ahead with no usable safety copy of the current data.
import { describe, expect, it } from 'vitest';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { databaseAtVersion, dumpAll } from './migrationHarness';
import { tempDir } from './helpers';

const FROM = 10;
const upTo = (v: number) => MIGRATIONS.filter(m => m.version <= v);
const addCustomer = (file: string, name: string) => { const d = new Database(file, undefined, upTo(FROM)); d.open(); d.raw.prepare("INSERT INTO customer (name, createdDate, updatedDate) VALUES (?, 'd', 'd')").run(name); const dump = dumpAll(d); d.close(); return dump; };

describe('the safety copy taken before an upgrade is always a copy of the data being upgraded', () => {
  it('a half-written copy left by a power cut during an earlier attempt is replaced, so the safety copy opens with the old app and holds every customer', () => {
    const { file } = databaseAtVersion(FROM);
    const before = addCustomer(file, 'Thandi Nkosi');
    writeFileSync(`${file}.pre-migration-v${FROM}.bak`, readFileSync(file).subarray(0, 4096));   // what a copy cut short leaves behind
    new Database(file).open();                                                                    // the upgrade runs
    const probe = join(tempDir(), 'probe.sqlite'); copyFileSync(`${file}.pre-migration-v${FROM}.bak`, probe);
    const old = new Database(probe, undefined, upTo(FROM));
    expect(() => old.open()).not.toThrow();
    expect(dumpAll(old)).toEqual(before);
    old.close();
  });
  it('after an older backup is restored and upgraded again, the safety copy holds the RESTORED data, not the data of the earlier upgrade', () => {
    const { file } = databaseAtVersion(FROM);
    addCustomer(file, 'Customer A');
    const first = new Database(file); first.open(); first.close();                                // first upgrade: copy holds A
    const second = databaseAtVersion(FROM);
    const beforeSecond = addCustomer(second.file, 'Customer B');                                  // a different old file (a restored backup) at the same path
    copyFileSync(second.file, file);
    new Database(file).open();                                                                    // second upgrade at the same version
    const probe = join(tempDir(), 'probe.sqlite'); copyFileSync(`${file}.pre-migration-v${FROM}.bak`, probe);
    const old = new Database(probe, undefined, upTo(FROM)); old.open();
    expect(dumpAll(old)).toEqual(beforeSecond);
    old.close();
  });
});
