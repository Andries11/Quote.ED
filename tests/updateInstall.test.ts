// Ticket #495 (owner request): once an update is downloaded, an Install button restarts the app into the new version. Requirements:
//   I1 Install is refused (friendly message, updater untouched) unless an update has finished downloading.
//   I2 Pressing Install on a downloaded update shows the state "installing" (naming the version), then quits and runs the installer WITH its
//      progress window (owner decision on #471, 26 Dec 2026: "button and progress bar"; it was silent in #495) and starts the app again:
//      updater.quitAndInstall(false, true) is called once, after a short pause so the screen can show the bar.
//   I3 Pressing Install twice installs once.
//   I4 Turning updates off after pressing Install does not cancel it (the user asked explicitly), but "off" with a pending download refuses Install.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UpdaterPort, INSTALL_DELAY_MS } from '../src/main/UpdateService';

class FakeUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true;
  calls: Array<[boolean, boolean]> = [];
  async checkForUpdates() { return null; }
  quitAndInstall(silent: boolean, runAfter: boolean) { this.calls.push([silent, runAfter]); }
}
const make = () => {
  const updater = new FakeUpdater();
  const prefs = new AppPreferences(join(mkdtempSync(join(tmpdir(), 'lq-in-')), 'preferences.json'));
  const service = new UpdateService(updater, prefs, new Logger(null), { currentVersion: '0.8.0', isPackaged: true });
  service.start();
  return { updater, service, prefs };
};
afterEach(() => { vi.useRealTimers(); });

describe('I1 refused unless downloaded', () => {
  it('throws a friendly error and does not touch the updater when nothing is downloaded', () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    expect(() => service.install()).toThrow('There is no downloaded update to install.');
    updater.emit('update-available', { version: '0.8.1' });   // still downloading
    expect(() => service.install()).toThrow('There is no downloaded update to install.');
    vi.advanceTimersByTime(INSTALL_DELAY_MS * 2);
    expect(updater.calls).toEqual([]);
  });
});

describe('I2 installs and restarts', () => {
  it('shows "installing" then calls quitAndInstall(not silent, run after) once', () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    updater.emit('update-available', { version: '0.8.1' });
    updater.emit('update-downloaded', { version: '0.8.1' });
    expect(service.status().state).toBe('ready');
    const s = service.install();
    expect(s.state).toBe('installing');
    expect(s.availableVersion).toBe('0.8.1');
    expect(s.message).toMatch(/installing version 0\.8\.1/i);
    expect(updater.calls).toEqual([]);                       // not yet: the screen needs a moment to draw the bar
    vi.advanceTimersByTime(INSTALL_DELAY_MS);
    expect(updater.calls).toEqual([[false, true]]);
    expect(service.status().state).toBe('installing');      // stays so until the app closes
  });
});

describe('I3 twice installs once', () => {
  it('ignores a second press', () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    updater.emit('update-downloaded', { version: '0.8.1' });
    service.install(); service.install();
    vi.advanceTimersByTime(INSTALL_DELAY_MS * 3);
    expect(updater.calls).toHaveLength(1);
  });
});

describe('I4 updates switched off', () => {
  it('discards the download, so Install is refused', () => {
    vi.useFakeTimers();
    const { updater, service } = make();
    updater.emit('update-downloaded', { version: '0.8.1' });
    service.setEnabled(false);
    expect(() => service.install()).toThrow('There is no downloaded update to install.');
    vi.advanceTimersByTime(INSTALL_DELAY_MS);
    expect(updater.calls).toEqual([]);
  });
});
