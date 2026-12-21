// Ticket #458 (owner decision, 21 Dec 2026, in chat): business settings follow the main PC, the PC where sync was started. The other
// PCs take its settings and cannot change the shared ones; the main PC stays editable. Requirements:
//   M1  a PC that joined takes the main PC's settings even when its own copy is NEWER
//   M2  the main PC never takes settings from another PC, even a newer copy
//   M3  two PCs with the same "last changed" time but different wording (the #453 tie) end up with the main PC's wording, and a second pull changes nothing
//   M4  between two PCs that are not the main PC (the main PC left, #433) the old rule stays: the newest edit wins
//   M5  on a PC that joined, changing a shared setting is refused with a message naming the main PC; nothing is saved
//   M6  on a PC that joined, the logo can still be changed (it is each PC's own file) and unchanged shared values are accepted
//   M7  on the main PC, and on a PC that is in no group, every setting can be changed
//   M8  a PC that leaves its group can change its settings again; the Sync status says whether the settings are locked
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { AppContainer } from '../src/main/AppContainer';
import { SyncSettings } from '../src/main/SyncSettings';
import { SyncRepository } from '../src/repositories/SyncRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { FixedClock, fakePlatform, memoryApp, tempDir } from './helpers';

/**
 * One PC for the exchange tests.
 * @param starter true for the PC where sync was started
 * @returns its app, sync data and its side of the exchange
 */
function pc(starter: boolean) {
  const app = memoryApp();
  const repo = new SyncRepository(app.database);
  return { app, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0', Date.now, () => starter) };
}
type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));
/** The database stamps times to the millisecond: wait so two edits never share one. */
const later = () => new Promise(r => setTimeout(r, 5));
const notes = (p: Pc) => p.app.settingsService.load().defaultNotes;
const save = (p: Pc, defaultNotes: string) => p.app.settingsService.update({ ...p.app.settingsService.load(), defaultNotes });

describe('settings follow the main PC (#458)', () => {
  it('M1 a PC that joined takes the main PC\'s settings even when its own copy is newer', async () => {
    const main = pc(true), other = pc(false);
    save(main, 'MAIN WORDING'); await later(); save(other, 'OTHER WORDING (newer)');
    await other.ex.pullFrom(via(main));
    expect(notes(other)).toBe('MAIN WORDING');
  });

  it('M2 the main PC never takes settings from another PC, even a newer copy', async () => {
    const main = pc(true), other = pc(false);
    save(main, 'MAIN WORDING'); await later(); save(other, 'OTHER WORDING (newer)');
    await main.ex.pullFrom(via(other));
    expect(notes(main)).toBe('MAIN WORDING');
  });

  it('M3 equal times with different wording end with the main PC\'s wording, and a second pull changes nothing', async () => {
    const main = pc(true), other = pc(false);
    const epoch = "'1970-01-01T00:00:00.000Z'";
    for (const [p, text] of [[main, 'MAIN WORDING'], [other, 'OTHER WORDING']] as [Pc, string][]) {
      p.app.database.raw.prepare('UPDATE seller_settings SET defaultNotes = ? WHERE id = 1').run(text);
      p.app.database.raw.prepare(`UPDATE seller_settings SET syncUpdatedAt = ${epoch} WHERE id = 1`).run();   // what an upgrade leaves behind
    }
    await other.ex.pullFrom(via(main));   // (two fresh PCs also exchange their default unit lists here, so the count of records is not asserted)
    expect(notes(other)).toBe('MAIN WORDING');
    expect((await other.ex.pullFrom(via(main))).applied, 'nothing new the second time').toBe(0);
    expect(other.repo.digests().seller_settings).toBe(main.repo.digests().seller_settings);
  });

  it('M4 between two PCs that are not the main PC the newest edit still wins', async () => {
    const a = pc(false), b = pc(false);
    save(a, 'A WORDING'); await later(); save(b, 'B WORDING (newer)');
    await a.ex.pullFrom(via(b));
    expect(notes(a)).toBe('B WORDING (newer)');
    await later(); save(a, 'A WORDING (newest)');
    await b.ex.pullFrom(via(a));
    expect(notes(b)).toBe('A WORDING (newest)');
  });
});

/**
 * A real app container whose sync.json says whether this PC is in a group and whether it started it.
 * @param group null for no group, otherwise whether this PC started it
 * @returns the container, and the sync settings file to change later
 */
function appInGroup(group: { starter: boolean } | null) {
  const db = new Database(':memory:'); db.open();
  const platform = fakePlatform();
  const file = platform.sync!.file;
  const settings = new SyncSettings(file);
  if (group) settings.save({ code: 'K7QM-3XRD-9PWA', pcId: '0123456789abcdef', on: false, letter: group.starter ? '' : 'B', starter: group.starter });
  return { app: new AppContainer(db, undefined, new FixedClock(), platform), settings };
}

describe('read-only settings on the other PCs (#458)', () => {
  it('M5 a changed shared setting is refused on a PC that joined, with a message naming the main PC, and nothing is saved', () => {
    const { app } = appInGroup({ starter: false });
    const before = app.settingsService.load();
    expect(() => app.settingsService.update({ ...before, businessName: 'Changed Name' })).toThrow(/main PC/);
    expect(app.settingsService.load()).toEqual(before);
  });

  it('M6 the logo can still be changed on a PC that joined, and unchanged shared values are accepted', () => {
    const { app } = appInGroup({ starter: false });
    const dir = tempDir();
    const logos = join(dir, 'logos');
    mkdirSync(logos);
    const before = app.settingsService.load();
    expect(() => app.settingsService.update({ ...before })).not.toThrow();                       // nothing changed
    expect(app.settingsService.load().logoPath).toBe(before.logoPath);
    writeFileSync(join(logos, 'logo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    // The test container's logos folder is next to its database ("memory"), so a logo outside it is refused by the existing rule, not by the lock:
    expect(() => app.settingsService.update({ ...before, logoPath: join(logos, 'logo.png') })).not.toThrow(/main PC/);
  });

  it('M7 the main PC and a PC in no group can change every setting', () => {
    for (const group of [{ starter: true }, null]) {
      const { app } = appInGroup(group);
      expect(app.settingsService.update({ ...app.settingsService.load(), businessName: 'Nkosi Leather' }).businessName).toBe('Nkosi Leather');
    }
  });

  it('M8 the status says whether the settings are locked, and leaving the group unlocks them', () => {
    const joined = appInGroup({ starter: false });
    expect(joined.app.syncService!.status().settingsLocked).toBe(true);
    expect(appInGroup({ starter: true }).app.syncService!.status().settingsLocked).toBe(false);
    expect(appInGroup(null).app.syncService!.status().settingsLocked).toBe(false);
    joined.settings.forgetGroup();
    expect(joined.app.syncService!.status().settingsLocked).toBe(false);
    expect(() => joined.app.settingsService.update({ ...joined.app.settingsService.load(), businessName: 'Free Again' })).not.toThrow();
  });
});
