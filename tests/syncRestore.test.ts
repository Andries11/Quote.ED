// Ticket #415 with the owner decision (19 Dec 2026, "switch sync off"): restoring a backup on a PC in a sync group switches sync off on that
// PC and keeps the group and its code, so the restored data is not copied to the other PCs. The app says so (status().restored, shown on the
// Sync screen) until the person confirms switching sync on again, or leaves the group; the flag is kept in sync.json, so it survives a
// restart. This applies to every restore, including the "...-before-sync.sqlite" backup that Join makes. Real database files and backups,
// so this file runs in the database-file pool (tests/db-file-tests.json, #311).
//   R1 the ticket's scenario: a laptop with its own customer joins a shop PC (backup, then replaced) and that backup is restored on the laptop.
//      After the laptop's and the shop's sync rounds the shop still has only its own customer and nothing waiting; sync is off on the laptop
//      with the notice, the group and code kept; after a restart (a new app on the same files) the notice is still there and sync stays off
//   R2 any other backup restored on a PC of a group does the same; switching sync on again (the person confirmed) clears the notice
//   R3 leaving the group clears the notice
//   R4 a restore on a PC that is not in a sync group leaves sync alone: no notice, no sync.json
//   R5 a file the restore refuses changes nothing, so sync stays on without the notice
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { AppContainer } from '../src/main/AppContainer';
import type { SyncNetwork } from '../src/main/SyncService';
import { SyncSettings } from '../src/main/SyncSettings';
import { FixedClock, acceptedQuote, fakePlatform, seedQuote, tempDir } from './helpers';
import { loopbackNetwork, pull, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/**
 * A PC like syncPc (tests/syncTestNetwork.ts) but on a real database file, because a restore swaps that file. Made again with the same
 * folder, it is the same PC after a restart: the same database file and the same sync.json.
 * @param net the shared loopback network
 * @param name the PC's name as other PCs see it
 * @param dir its folder (database, sync.json, Backups); a new one when left out
 * @returns the app and its folder
 */
function filePc(net: () => SyncNetwork, name: string, dir = tempDir()) {
  const db = new Database(join(dir, 'quote.sqlite')); db.open();
  const app = new AppContainer(db, undefined, new FixedClock(), fakePlatform({ appVersion: '0.7.0', backupsDir: join(dir, 'Backups'), sync: { file: join(dir, 'sync.json'), pcName: name, network: net(), findMs: 1000 } }));
  stops.push(async () => { await app.syncService!.stop(); db.close(); });
  return { app, dir, name, sync: app.syncService! };
}

/**
 * @param pc a PC of the test shop
 * @returns the names of its active customers
 */
const names = (pc: { app: AppContainer }) => pc.app.customerService.search('').map(c => c.name);

/**
 * A PC with an accepted quote for Thandi Nkosi that backs up its own data and restores that backup, after `before` ran.
 * @param before what happens first (for example starting a group)
 * @returns the PC and what `before` returned
 */
async function restoreOn<T>(before: (pc: ReturnType<typeof filePc>) => Promise<T>) {
  const pc = filePc(loopbackNetwork(), 'Shop PC');
  acceptedQuote(pc.app);
  const result = await before(pc);
  const file = join(pc.dir, 'own-backup.sqlite');
  await pc.app.backupService.createBackup(file);
  await pc.app.backupService.restoreBackup(file);
  return { pc, result };
}

describe('restoring a backup on a PC in a sync group switches sync off there (#415, owner decision)', () => {
  it('R1 the "before sync" backup restored on a laptop that joined: the shop never gets the old data, and the notice survives a restart', async () => {
    const net = loopbackNetwork();
    const shop = syncPc(net, 'Shop PC'), laptop = filePc(net, 'Laptop');
    stops.push(() => shop.sync.stop());
    acceptedQuote(shop.app);                                                              // the shop's customer: Thandi Nkosi
    seedQuote(laptop.app, {}, { name: 'Sipho Dlamini', email: 'sipho@example.com' });     // the laptop's own customer
    const code = (await shop.sync.startGroup()).code!;
    const joined = await whileWaiting(laptop.sync.join(code, true), () => shop.sync.syncNow());
    if (joined.outcome !== 'joined' || !joined.backup) throw new Error(`expected joined with a backup, got ${JSON.stringify(joined)}`);
    await pull(shop, laptop); await pull(laptop, shop);                                    // the two PCs sync as usual
    expect(names(laptop)).toEqual(['Sipho Dlamini', 'Thandi Nkosi']);                      // #497: joining adds the shop's data to the laptop's own

    await laptop.app.backupService.restoreBackup(joined.backup);
    expect(names(laptop)).toEqual(['Sipho Dlamini']);                                      // the backup holds the laptop's data from before the join

    await pull(laptop, shop); await pull(shop, laptop);                                    // the laptop's and the shop's sync rounds
    expect(names(shop)).toEqual(['Sipho Dlamini', 'Thandi Nkosi']);                        // #497: Sipho reached the shop when the laptop joined; the restore adds and removes nothing there
    expect(shop.sync.status().problems).toEqual([]);                                       // nor did the laptop's quote QT-000001 (ticket evidence)
    expect(laptop.sync.status()).toMatchObject({ setUp: true, on: false, restored: true, code });

    await laptop.sync.stop(); laptop.app.database.close();                                 // restart: a new app on the same files
    const again = filePc(net, 'Laptop', laptop.dir);
    await again.sync.start();
    expect(again.sync.status()).toMatchObject({ setUp: true, on: false, restored: true, code });
    expect(new SyncSettings(join(laptop.dir, 'sync.json')).get()).toMatchObject({ code, on: false, restored: true });
  });

  it('R2 any backup restored on a PC of a group switches sync off; switching it on again clears the notice', async () => {
    const { pc, result: code } = await restoreOn(async p => (await p.sync.startGroup()).code!);
    expect(pc.sync.status()).toMatchObject({ setUp: true, on: false, restored: true, code });
    expect(await pc.sync.setOn(true)).toMatchObject({ setUp: true, on: true, restored: false, code });
    expect(new SyncSettings(join(pc.dir, 'sync.json')).get()).toMatchObject({ code, on: true, restored: false });
  });

  it('R3 leaving the group clears the notice', async () => {
    const { pc } = await restoreOn(p => p.sync.startGroup());
    expect(await pc.sync.leave()).toMatchObject({ setUp: false, on: false, restored: false });
    expect(new SyncSettings(join(pc.dir, 'sync.json')).get()).toBeNull();
  });

  it('R4 a restore on a PC that is not in a sync group leaves sync alone', async () => {
    const { pc } = await restoreOn(async () => undefined);
    expect(names(pc)).toEqual(['Thandi Nkosi']);
    expect(pc.sync.status()).toMatchObject({ setUp: false, on: false, restored: false });
    expect(existsSync(join(pc.dir, 'sync.json'))).toBe(false);
  });

  it('R5 a file the restore refuses changes nothing: sync stays on, without the notice', async () => {
    const pc = filePc(loopbackNetwork(), 'Shop PC');
    const code = (await pc.sync.startGroup()).code!;
    const junk = join(pc.dir, 'junk.sqlite');
    writeFileSync(junk, 'not a database');
    await expect(pc.app.backupService.restoreBackup(junk)).rejects.toThrow('This file is not a valid backup.');
    expect(pc.sync.status()).toMatchObject({ setUp: true, on: true, restored: false, code });
  });
});
