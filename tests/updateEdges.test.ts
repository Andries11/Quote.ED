// Ticket #285: three edge cases of the update check (follow-ups to #266). Requirements:
//   E1  A3/A7 (tests/updateService.test.ts): a failed check is silent and can be retried. This holds also when checkForUpdates() throws at once
//       instead of returning a rejected promise: the next "Check now" must really check again.
//   E2  A6: the status follows the updater's events. After the 60 s display timeout the screen says "offline"; when the slow check then succeeds,
//       the updater's own result event (electron-updater 6.8.11 always emits "update-not-available" or "update-available" before it resolves)
//       replaces "offline".
//   E3  #81 D2/D3 (tests/updateDecisions.test.ts): "Check now" while updates are off may download, but when that download fails nothing is left to
//       install, so it goes back to "off": nothing installs on quit and later update events are ignored.
import { describe, expect, it, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UpdaterPort, UPDATE_CHECK_TIMEOUT_MS } from '../src/main/UpdateService';

/** A fake updater: can throw at once, or keep a check pending until the test releases it. */
class EdgeUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true;
  calls = 0; throwNow = false; gate: Promise<void> | null = null;
  /** Not async on purpose: a throw here happens before any promise exists. */
  checkForUpdates(): Promise<unknown> {
    this.calls++;
    if (this.throwNow) throw new Error('updater threw at once');
    return (this.gate ?? Promise.resolve()).then(() => null);
  }
}
const make = (autoUpdate = true) => {
  const updater = new EdgeUpdater();
  const prefs = new AppPreferences(join(mkdtempSync(join(tmpdir(), 'lq-edge-')), 'preferences.json'));
  prefs.update({ autoUpdate });
  const service = new UpdateService(updater, prefs, new Logger(null), { currentVersion: '0.2.0', isPackaged: true });
  return { updater, service };
};
const settle = () => new Promise(r => setTimeout(r, 0));
afterEach(() => { vi.useRealTimers(); });

describe('#285 update check edge cases', () => {
  it('E1 a checkForUpdates() that throws at once is shown as offline and does not block the next Check now', async () => {
    const { updater, service } = make();
    updater.throwNow = true;
    await expect(service.checkNow()).resolves.toMatchObject({ state: 'offline' });
    updater.throwNow = false;
    const s = await service.checkNow();
    expect(updater.calls).toBe(2);                 // a second check really ran
    expect(s.state).toBe('up-to-date');
  });

  it('E2 a slow check that succeeds after the timeout replaces "offline" with its result event', async () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    let release!: () => void; updater.gate = new Promise<void>(r => { release = r; });
    const first = service.checkNow();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS + 10);
    expect((await first).state).toBe('offline');
    updater.emit('update-not-available', { version: '0.2.0' });   // what electron-updater emits on success, before it resolves
    release(); await vi.advanceTimersByTimeAsync(0);
    expect(service.status().state).toBe('up-to-date');
  });

  it('E3 Check now while off found an update but the download failed: back to off, nothing installs on quit, later events ignored', async () => {
    const { updater, service } = make(false);
    let release!: () => void; updater.gate = new Promise<void>(r => { release = r; });
    const p = service.checkNow(); await settle();
    updater.emit('update-available', { version: '0.3.0' });
    release();
    expect((await p).state).toBe('downloading');
    expect(updater.autoInstallOnAppQuit).toBe(true);   // D3: the user asked, so it may install on quit
    updater.emit('error', new Error('download failed'));
    expect(service.status().state).toBe('offline');    // A3: a friendly failure status
    expect(updater.autoInstallOnAppQuit).toBe(false);   // nothing was downloaded, so updates are off again
    updater.emit('update-available', { version: '0.4.0' });
    expect(service.status().state).not.toBe('downloading');   // D2: events while off are ignored
  });
});
