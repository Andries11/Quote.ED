// Requirements under test: GitHub issue #31 and the owner's decisions:
//   A1  Automatic updates are ON by default and checked when the app starts, with a Settings switch.
//   A2  Switched off = NO network call at all at start. "Check now" is an explicit user action and still works.
//   A3  Offline or any failure is silent: no throw, no popup, a friendly status, logged. Core use never depends on it.
//   A4  New versions download in the background and install when the app is next closed: no prompt, never an immediate restart.
//   A5  Only the installed app updates (a development run never touches the network). Stable releases only; never a downgrade.
//   A6  The status the Settings screen shows follows the updater's events.
import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { ValidationError } from '../src/domain/errors';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UPDATE_CHECK_TIMEOUT_MS, UpdaterPort } from '../src/main/UpdateService';

class FakeUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true;
  checks = 0; quitAndInstallCalls = 0;
  failWith: Error | null = null;
  gate: Promise<void> | null = null;       // lets a test keep a check "in flight"
  async checkForUpdates() { this.checks++; if (this.gate) await this.gate; if (this.failWith) throw this.failWith; return null; }
  quitAndInstall() { this.quitAndInstallCalls++; }
}

function make(over: { packaged?: boolean; autoUpdate?: boolean; current?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lq-upd-'));
  const prefs = new AppPreferences(join(dir, 'preferences.json'));
  if (over.autoUpdate === false) prefs.update({ autoUpdate: false });
  const updater = new FakeUpdater();
  const logger = new Logger(null);
  const warn = vi.spyOn(logger, 'warn');
  const service = new UpdateService(updater, prefs, logger, { currentVersion: over.current ?? '0.2.0', isPackaged: over.packaged ?? true });
  return { dir, prefs, updater, logger, warn, service };
}
const settle = () => new Promise(r => setTimeout(r, 0));

describe('A1 on by default, checked at start', () => {
  it('with no saved preference, start() checks for updates exactly once', async () => {
    const { service, updater } = make();
    service.start(); await settle();
    expect(updater.checks).toBe(1);
    expect(service.status().enabled).toBe(true);
  });
  it('start() configures the updater: download automatically, install on quit, stable releases only, never downgrade', () => {
    const { service, updater } = make(); service.start();
    expect(updater).toMatchObject({ autoDownload: true, autoInstallOnAppQuit: true, allowPrerelease: false, allowDowngrade: false });
  });
});

describe('A2 switched off means no network call; Check now is still a deliberate action', () => {
  it('auto-update off: start() makes no check and the status says so', async () => {
    const { service, updater } = make({ autoUpdate: false });
    service.start(); await settle();
    expect(updater.checks).toBe(0);
    expect(service.status()).toMatchObject({ state: 'disabled', enabled: false });
  });
  it('auto-update off: Check now still checks once, because the user asked', async () => {
    const { service, updater } = make({ autoUpdate: false });
    service.start(); await service.checkNow();
    expect(updater.checks).toBe(1);
  });
  it('setEnabled(false) is saved across restarts and makes no network call; setEnabled(true) saves and checks now', async () => {
    const { service, updater, dir } = make();
    expect(service.setEnabled(false)).toMatchObject({ enabled: false, state: 'disabled' });
    expect(updater.checks).toBe(0);
    expect(new AppPreferences(join(dir, 'preferences.json')).get().autoUpdate).toBe(false);
    service.setEnabled(true); await settle();
    expect(updater.checks).toBe(1);
    expect(new AppPreferences(join(dir, 'preferences.json')).get().autoUpdate).toBe(true);
  });
  it.each([['a string', 'yes'], ['a number', 1], ['null', null], ['an object', {}]])('setEnabled rejects %s from the renderer (untrusted input)', (_n, value) => {
    const { service } = make();
    expect(() => service.setEnabled(value as unknown as boolean)).toThrow(ValidationError);
  });
});

describe('A3 failures are silent', () => {
  it('a failed check at start does not throw, sets a friendly "offline" status, and is logged', async () => {
    const { service, updater, warn } = make();
    updater.failWith = new Error('getaddrinfo ENOTFOUND github.com');
    expect(() => service.start()).not.toThrow(); await settle();
    const s = service.status();
    expect(s.state).toBe('offline');
    expect(s.message).toMatch(/offline/i);
    expect(s.message).not.toMatch(/ENOTFOUND|getaddrinfo|Error/);   // no technical text for the user
    expect(warn).toHaveBeenCalled();
  });
  it('an error event from the updater is handled the same way', async () => {
    const { service, updater, warn } = make(); service.start(); await settle();
    updater.emit('error', new Error('boom'));
    expect(service.status().state).toBe('offline'); expect(warn).toHaveBeenCalled();
  });
  it('Check now when offline resolves with the offline status instead of throwing', async () => {
    const { service, updater } = make(); updater.failWith = new Error('offline');
    await expect(service.checkNow()).resolves.toMatchObject({ state: 'offline' });
  });
});

describe('A4 download in the background, install on quit, never a prompt or immediate restart', () => {
  it('follows a full update: available -> progress -> downloaded, and NEVER calls quitAndInstall', async () => {
    const { service, updater } = make({ current: '0.2.0' }); service.start(); await settle();
    updater.emit('checking-for-update'); expect(service.status().state).toBe('checking');
    updater.emit('update-available', { version: '0.3.0' });
    expect(service.status()).toMatchObject({ state: 'downloading', availableVersion: '0.3.0' });
    updater.emit('download-progress', { percent: 42.7 });
    expect(service.status().progressPercent).toBe(43);
    updater.emit('update-downloaded', { version: '0.3.0' });
    const s = service.status();
    expect(s).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
    expect(s.message).toMatch(/0\.3\.0/); expect(s.message).toMatch(/close/i);   // tells the user it installs when they close the app
    expect(updater.quitAndInstallCalls).toBe(0);
  });
  it('"no update" reports the current version', async () => {
    const { service, updater } = make({ current: '0.2.0' }); service.start(); await settle();
    updater.emit('update-not-available', { version: '0.2.0' });
    expect(service.status()).toMatchObject({ state: 'up-to-date' });
    expect(service.status().message).toContain('0.2.0');
  });
  it('progress is clamped to 0..100', async () => {
    const { service, updater } = make(); service.start(); await settle();
    updater.emit('update-available', { version: '0.3.0' });   // CHANGED in #117: a progress event is only meaningful for an accepted update (it used to show "Downloading version  (40%)" with no version)
    updater.emit('download-progress', { percent: 250 }); expect(service.status().progressPercent).toBe(100);
    updater.emit('download-progress', { percent: -5 }); expect(service.status().progressPercent).toBe(0);
  });
});

describe('A5 only the installed app updates', () => {
  it('a development (unpackaged) run never touches the updater, even for Check now', async () => {
    const { service, updater } = make({ packaged: false });
    service.start(); await service.checkNow(); service.setEnabled(true); await settle();
    expect(updater.checks).toBe(0);
    expect(service.status()).toMatchObject({ state: 'unavailable' });
    expect(service.status().message).toMatch(/installed app/i);
  });
  it('a second Check now while one is running does not start another check', async () => {
    const { service, updater } = make();
    let release!: () => void; updater.gate = new Promise<void>(r => { release = r; });
    const a = service.checkNow(); const b = service.checkNow();
    release(); await Promise.all([a, b]);
    expect(updater.checks).toBe(1);
  });
});

describe('A6 status basics', () => {
  it('reports the running version and starts in a neutral state', () => {
    const { service } = make({ current: '1.4.2' });
    expect(service.status()).toMatchObject({ currentVersion: '1.4.2', enabled: true, availableVersion: null, progressPercent: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Owner review of PR #32. Requirements: "check ONCE at start", "never downgrade", and a downloaded update must stay visible and truthful.
// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('review 1: the check at start happens once, whatever the order of start() and setEnabled()', () => {
  it('setEnabled(true) before start() (already on by default) does not check; start() then checks exactly once', async () => {
    const { service, updater } = make();
    service.setEnabled(true); await settle();
    expect(updater.checks).toBe(0);
    service.start(); await settle();
    expect(updater.checks).toBe(1);
  });
  it('turning it on before start() when it was OFF checks once now, and start() does not check again', async () => {
    const { service, updater } = make({ autoUpdate: false });
    service.setEnabled(true); await settle();
    expect(updater.checks).toBe(1);
    service.start(); await settle();
    expect(updater.checks).toBe(1);
  });
  it('calling start() twice checks once', async () => {
    const { service, updater } = make();
    service.start(); await settle(); service.start(); await settle();
    expect(updater.checks).toBe(1);
  });
  it('setEnabled(true) when already on makes no extra check', async () => {
    const { service, updater } = make();
    service.start(); await settle();
    service.setEnabled(true); await settle();
    expect(updater.checks).toBe(1);
  });
  it('switching it off and on again checks once more (a deliberate action)', async () => {
    const { service, updater } = make();
    service.start(); await settle();
    service.setEnabled(false); service.setEnabled(true); await settle();
    expect(updater.checks).toBe(2);
  });
});

describe('review 2: never accept a version that is not newer than the running one', () => {
  const bad: [string, unknown][] = [['older', '0.1.0'], ['the same', '0.2.0'], ['missing', undefined], ['not a version', 'banana'], ['a pre-release', '0.3.0-beta.1'], ['empty', ''], ['a number', 42]];
  it.each(bad)('update-available with a version that is %s is ignored and logged', async (_n, version) => {
    const { service, updater, warn } = make({ current: '0.2.0' }); service.start(); await settle();
    updater.emit('update-available', { version });
    const s = service.status();
    expect(s.state).not.toBe('downloading'); expect(s.availableVersion).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
  it.each(bad)('update-downloaded with a version that is %s is ignored and logged', async (_n, version) => {
    const { service, updater, warn } = make({ current: '0.2.0' }); service.start(); await settle();
    updater.emit('update-downloaded', { version });
    const s = service.status();
    expect(s.state).not.toBe('ready'); expect(s.availableVersion).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
  it('a missing event payload is ignored without throwing', async () => {
    const { service, updater } = make(); service.start(); await settle();
    expect(() => { updater.emit('update-available'); updater.emit('update-downloaded'); }).not.toThrow();
    expect(service.status().state).not.toBe('ready');
  });
  it('a genuinely newer version is accepted, compared numerically (0.10.0 is newer than 0.9.0)', async () => {
    const { service, updater } = make({ current: '0.9.0' }); service.start(); await settle();
    updater.emit('update-available', { version: '0.10.0' });
    expect(service.status()).toMatchObject({ state: 'downloading', availableVersion: '0.10.0' });
    updater.emit('update-downloaded', { version: '0.10.0' });
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.10.0' });
  });
});

describe('review 3: a downloaded update stays visible and is never contradicted by a later check', () => {
  const ready = async (current = '0.2.0') => {
    const m = make({ current }); m.service.start(); await settle();
    m.updater.emit('update-available', { version: '0.3.0' }); m.updater.emit('update-downloaded', { version: '0.3.0' });
    expect(m.service.status()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
    return m;
  };
  it('a later "no update" event does not turn it into "you have the latest version"', async () => {
    const { service, updater } = await ready();
    updater.emit('update-not-available', { version: '0.2.0' });
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
    expect(service.status().message).toMatch(/0\.3\.0/); expect(service.status().message).toMatch(/close/i);
  });
  it('a later failed check (offline) leaves it ready', async () => {
    const { service, updater } = await ready();
    updater.emit('error', new Error('offline'));
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
  });
  it('Check now while ready stays ready, whether the check succeeds or fails', async () => {
    const { service, updater } = await ready();
    expect(await service.checkNow()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
    updater.failWith = new Error('offline');
    expect(await service.checkNow()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
  });
  it('a NEWER version appearing is shown as downloading that newer version, not as the older ready one, and becomes ready when done', async () => {
    const { service, updater } = await ready();
    updater.emit('update-available', { version: '0.4.0' });
    expect(service.status()).toMatchObject({ state: 'downloading', availableVersion: '0.4.0' });
    updater.emit('update-downloaded', { version: '0.4.0' });
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.4.0' });
  });
  it.each([['the same version again', '0.3.0'], ['an older one that is still newer than the running app', '0.2.5']])('%s is ignored: the ready update is not replaced', async (_n, version) => {
    const { service, updater } = await ready();
    updater.emit('update-available', { version });
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
  });
  // CHANGED by the owner's decision on #81 item 2 ("yes: switching off also discards a pending download"). The old test said the opposite
  // (it still installs on quit), which contradicted what the screen says ("switched off"). The new behaviour is tested in tests/updateDecisions.test.ts.
  it('switching automatic updates off discards a ready update, so nothing installs on quit (owner decision, #81)', async () => {
    const { service, updater } = await ready();
    expect(service.setEnabled(false)).toMatchObject({ state: 'disabled', availableVersion: null, enabled: false });
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });
  it('a failed download of a newer version falls back to the older ready one', async () => {
    const { service, updater } = await ready();
    updater.emit('update-available', { version: '0.4.0' });
    updater.emit('error', new Error('download interrupted'));
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.3.0' });
  });
});

// Review comment on PR #61 (ticket #75): an updater promise that never resolves must not leave the app "checking" forever.
describe('A7 a check that never finishes times out and can be retried (#75)', () => {
  it('after the timeout the state is "offline" (logged, not thrown) and Check now can run again', async () => {
    vi.useFakeTimers();
    try {
      const { service, updater, warn } = make();
      let release!: () => void;
      updater.gate = new Promise<void>(r => { release = r; });   // stays pending until release(): a hung network
      service.start(); await vi.advanceTimersByTimeAsync(0);
      expect(service.status().state).toBe('checking');
      await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS + 1);
      expect(service.status().state).toBe('offline');
      expect(warn).toHaveBeenCalled();
      await service.checkNow();
      expect(updater.checks).toBe(1);                       // #266: the hung check still holds its place, no second check overlaps it
      release();                                            // the hung check finally ends (the network is back)
      await vi.advanceTimersByTimeAsync(0);
      updater.gate = null;
      await service.checkNow();
      expect(updater.checks).toBe(2);                       // a second check really started
      expect(service.status().state).toBe('up-to-date');
    } finally { vi.useRealTimers(); }
  });
  it('a check that finishes in time is not affected by the timeout', async () => {
    vi.useFakeTimers();
    try {
      const { service, updater } = make();
      service.start(); await vi.advanceTimersByTimeAsync(0);
      expect(service.status().state).toBe('up-to-date');
      await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS * 2);
      expect(service.status().state).toBe('up-to-date');   // the late timer did not flip it to offline
      expect(updater.checks).toBe(1);
    } finally { vi.useRealTimers(); }
  });
});
