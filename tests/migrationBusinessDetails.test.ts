// Ticket #238, migration 7: structured business address and banking columns on seller_settings.
// Policy (docs/DATABASE-CHANGES.md): additive only, nothing lost, safety copy kept.
//   M1  Nothing in a version-6 database is lost or changed when migrated to the latest layout.
//   M2  The old free-text address and banking text are untouched, and the ten new fields start empty.
//   M3  The safety copy of the version-6 file is kept next to the database.
//   M4  The province and account type lists in the screen match the ones the service accepts.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { ACCOUNT_TYPES, PROVINCES } from '../src/domain/types';
import { ACCOUNT_TYPE_CHOICES, PROVINCE_CHOICES } from '../src/ui/js/core/BusinessLists';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';

function oldDatabase() {
  const { file } = databaseAtVersion(6);
  const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 6)); old.open();
  old.raw.prepare("UPDATE seller_settings SET businessName = 'ED Leather Art', address = '207 Marshall str, Polokwane, Limpopo, 0699', bankingDetails = 'Old bank text' WHERE id = 1").run();
  const before = dumpAll(old); old.close();
  return { file, before };
}

describe('migration 7: structured business details (#238)', () => {
  it('M1: nothing is lost', () => {
    const { file, before } = oldDatabase();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    now.close();
  });
  it('M2: the old text is kept and the new fields start empty', () => {
    const { file } = oldDatabase();
    const now = new Database(file); now.open();
    const row = now.raw.prepare('SELECT * FROM seller_settings WHERE id = 1').get() as Record<string, string>;
    expect(row.address).toBe('207 Marshall str, Polokwane, Limpopo, 0699'); expect(row.bankingDetails).toBe('Old bank text');
    for (const k of ['addressStreet', 'addressSuburb', 'addressCity', 'addressProvince', 'addressPostalCode', 'bankName', 'bankAccountOwner', 'bankAccountNumber', 'bankAccountType', 'bankBranchCode']) expect(row[k], k).toBe('');
    now.close();
  });
  it('M3: the safety copy of the old file is kept', () => {
    const { file } = oldDatabase();
    const now = new Database(file); now.open(); now.close();
    expect(existsSync(`${file}.pre-migration-v6.bak`)).toBe(true);
  });
  it('M4: the screen lists match what the service accepts', () => {
    expect([...PROVINCE_CHOICES]).toEqual([...PROVINCES]);
    expect([...ACCOUNT_TYPE_CHOICES]).toEqual([...ACCOUNT_TYPES]);
  });
});
