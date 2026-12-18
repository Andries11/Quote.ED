// Ticket #266: a check that passes the 60 s display timeout keeps its place until it really finishes, so two checks never overlap.
//   I1 after the timeout the screen says "offline", but a second "Check now" does NOT start a second checkForUpdates() while the first is still running.
//   I2 once the slow check settles, a later "Check now" starts a new one.
//   I3 a manual check made while updates are off, that finds nothing, switches autoInstallOnAppQuit back off.
//   I4 a manual check that finds an update keeps autoInstallOnAppQuit on (the user asked for it).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UpdaterPort, UPDATE_CHECK_TIMEOUT_MS } from '../src/main/UpdateService';

class SlowUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true;
  calls = 0; finish: Array<() => void> = []; found = false;
  async checkForUpdates() {
    this.calls++;
    if (this.found) this.emit('update-available', { version: '0.3.0' });
    await new Promise<void>(r => this.finish.push(r));
    return null;
  }
}
const make = (autoUpdate = true) => {
  const updater = new SlowUpdater();
  const prefs = new AppPreferences(join(mkdtempSync(join(tmpdir(), 'lq-if-')), 'preferences.json'));
  prefs.update({ autoUpdate });
  const service = new UpdateService(updater, prefs, new Logger(null), { currentVersion: '0.2.0', isPackaged: true });
  return { updater, service };
};
afterEach(() => { vi.useRealTimers(); });

describe('#266 one check at a time', () => {
  it('I1/I2 no overlap after the timeout; a new check only after the first settles', async () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    const first = service.checkNow();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS + 10);
    expect((await first).state).toBe('offline');
    await service.checkNow();
    expect(updater.calls).toBe(1);                      // still the same slow check
    updater.finish.forEach(f => f());
    await vi.advanceTimersByTimeAsync(0);
    const next = service.checkNow();
    expect(updater.calls).toBe(2);
    updater.finish.forEach(f => f());
    await next;
  });
  it('I3 a manual check that finds nothing, while updates are off, turns install-on-quit off again', async () => {
    const { updater, service } = make(false);
    const p = service.checkNow();
    expect(updater.autoInstallOnAppQuit).toBe(true);
    updater.finish.forEach(f => f());
    await p;
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });
  it('I4 a manual check that finds an update keeps install-on-quit', async () => {
    const { updater, service } = make(false);
    updater.found = true;
    const p = service.checkNow();
    updater.finish.forEach(f => f());
    await p;
    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(service.status().state).toBe('downloading');
  });
});
