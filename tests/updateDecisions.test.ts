// Owner decisions on ticket #81 (answered "go with all your recommendations"):
//   D1 A damaged preferences file keeps updates ON (as before) but writes ONE warning to the log; a missing file (new install) is silent.
//   D2 Switching automatic updates OFF also discards a pending download: the screen says "off", nothing installs on quit, and update events
//      that arrive while it is off are ignored. Switching it ON again restores install-on-quit and checks once.
//   D3 "Check now" while off is still a deliberate action: it may download and install on quit, because the user asked.
import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UpdaterPort } from '../src/main/UpdateService';

class FakeUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true; checks = 0;
  async checkForUpdates() { this.checks++; return null; }
}
const tmp = () => mkdtempSync(join(tmpdir(), 'lq-dec-'));
const settle = () => new Promise(r => setTimeout(r, 0));

describe('D1 damaged preferences file', () => {
  it.each([['not JSON', 'garbage {{{'], ['wrong types', '{"autoUpdate":"yes"}'], ['an array', '[1]']])('%s: updates stay ON and one warning is raised', (_n, content) => {
    const dir = tmp(); writeFileSync(join(dir, 'preferences.json'), content);
    const problem = vi.fn(); const prefs = new AppPreferences(join(dir, 'preferences.json'), problem);
    expect(prefs.get().autoUpdate).toBe(true);
    prefs.get(); prefs.get();
    expect(problem).toHaveBeenCalledTimes(1);
  });
  it('a missing file (a new install) is silent', () => {
    const problem = vi.fn();
    expect(new AppPreferences(join(tmp(), 'preferences.json'), problem).get().autoUpdate).toBe(true);
    expect(problem).not.toHaveBeenCalled();
  });
  it('a good file is silent', () => {
    const dir = tmp(); const problem = vi.fn(); const prefs = new AppPreferences(join(dir, 'preferences.json'), problem);
    prefs.update({ autoUpdate: false }); expect(prefs.get().autoUpdate).toBe(false); expect(problem).not.toHaveBeenCalled();
  });
});

function make() {
  const updater = new FakeUpdater();
  const prefs = new AppPreferences(join(tmp(), 'preferences.json'));
  const service = new UpdateService(updater, prefs, new Logger(null), { currentVersion: '0.2.0', isPackaged: true });
  return { updater, service };
}

describe('D2 switching off discards a pending download', () => {
  it('a download in progress is dropped and nothing installs on quit', async () => {
    const { updater, service } = make(); service.start(); await settle();
    updater.emit('update-available', { version: '0.3.0' }); updater.emit('download-progress', { percent: 40 });
    expect(service.status().state).toBe('downloading');
    expect(service.setEnabled(false)).toMatchObject({ state: 'disabled', availableVersion: null, progressPercent: null });
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });
  it('events arriving after switching off are ignored', async () => {
    const { updater, service } = make(); service.start(); await settle();
    service.setEnabled(false);
    updater.emit('update-available', { version: '0.3.0' }); updater.emit('update-downloaded', { version: '0.3.0' });
    expect(service.status()).toMatchObject({ state: 'disabled', availableVersion: null });
  });
  it('switching on again restores install-on-quit and checks once', async () => {
    const { updater, service } = make(); service.start(); await settle(); service.setEnabled(false);
    const before = updater.checks;
    service.setEnabled(true); await settle();
    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(updater.checks).toBe(before + 1);
  });
});

describe('D3 Check now while off is still a deliberate action', () => {
  it('an update found by Check now is accepted and installs on quit', async () => {
    const { updater, service } = make(); service.start(); await settle(); service.setEnabled(false);
    const check = service.checkNow();                       // the real updater announces an update while the check runs (#266)
    updater.emit('update-available', { version: '0.3.0' });
    await check;
    updater.emit('update-downloaded', { version: '0.3.0' });
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.3.0', enabled: false });
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });
});
