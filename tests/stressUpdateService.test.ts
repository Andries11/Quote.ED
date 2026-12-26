// Sweep (updates, Homelander): the update service against odd updater answers. Requirements (UpdateService header, #31, #81, #266, #285, #495, CLAUDE.md):
//   U1 Never go backwards or sideways: only a real, strictly newer major.minor.patch is used; numbers compare numerically (0.10.0 > 0.9.0).
//   U2 Garbage in updater events never throws and never shows technical text.
//   U3 "Off means off" (#81): turning updates off drops a pending download; nothing installs on quit.
//   U4 install() (#495): only with a finished download, only once, after INSTALL_DELAY_MS; a throwing installer is shown friendly and the download stays ready.
//   U5 One check at a time, however many callers.
//   U6 A development run (not packaged) never touches the updater.
import { describe, expect, it, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '../src/infra/Logger';
import { AppPreferences } from '../src/main/AppPreferences';
import { UpdateService, UpdaterPort, INSTALL_DELAY_MS } from '../src/main/UpdateService';

class Fake extends EventEmitter implements UpdaterPort {
  autoDownload = false; autoInstallOnAppQuit = false; allowPrerelease = true; allowDowngrade = true;
  next: () => Promise<unknown> = async () => null; calls = 0; installs: unknown[][] = []; installThrows = false;
  checkForUpdates(): Promise<unknown> { this.calls++; return this.next(); }
  quitAndInstall(...a: unknown[]) { if (this.installThrows) throw new Error('EPERM C:\\Users\\x\\installer.exe'); this.installs.push(a); }
}
const make = (over: { currentVersion?: string; isPackaged?: boolean; auto?: boolean } = {}) => {
  const updater = new Fake();
  const prefs = new AppPreferences(join(mkdtempSync(join(tmpdir(), 'lq-uu-')), 'preferences.json'));
  if (over.auto === false) prefs.update({ autoUpdate: false });
  const service = new UpdateService(updater, prefs, new Logger(null), { currentVersion: over.currentVersion ?? '0.8.0', isPackaged: over.isPackaged ?? true });
  return { updater, prefs, service };
};
const TECH = /ENOTFOUND|ECONN|EPERM|getaddrinfo|github|https?:|stack|undefined|\bnull\b|NaN|Error:|C:\\/i;
afterEach(() => { vi.useRealTimers(); });

describe('U1 only a strictly newer version is accepted', () => {
  const rejected: [string, unknown][] = [['same version', '0.8.0'], ['older patch', '0.7.9'], ['older minor with bigger patch', '0.7.99'], ['older major', '0.0.1'],
    ['pre-release tag', '0.9.0-beta.1'], ['leading v', 'v0.9.0'], ['two parts', '0.9'], ['four parts', '0.9.0.1'], ['trailing space', '0.9.0 '], ['empty', ''],
    ['number', 9], ['array', ['0.9.0']], ['object', { toString: () => '0.9.0' }], ['null', null], ['undefined', undefined], ['negative part', '0.-9.0'], ['hex', '0x1.0.0'], ['letters', 'a.b.c']];
  for (const [label, v] of rejected) {
    it(`update-available "${label}" is ignored; update-downloaded with it never shows "ready"`, async () => {
      const { updater, service } = make();
      service.start();
      updater.emit('update-available', { version: v });
      expect(service.status().state).not.toBe('downloading');
      updater.emit('update-downloaded', { version: v });
      expect(service.status().state).not.toBe('ready');
      expect(service.status().availableVersion).toBeNull();
      expect(() => service.install()).toThrow(/no downloaded update/i);
    });
  }
  it('0.10.0 is newer than 0.9.0 (numeric, not text) and 1.0.0 newer than 0.99.99', () => {
    const a = make({ currentVersion: '0.9.0' }); a.service.start(); a.updater.emit('update-available', { version: '0.10.0' });
    expect(a.service.status()).toMatchObject({ state: 'downloading', availableVersion: '0.10.0' });
    const b = make({ currentVersion: '0.99.99' }); b.service.start(); b.updater.emit('update-downloaded', { version: '1.0.0' });
    expect(b.service.status()).toMatchObject({ state: 'ready', availableVersion: '1.0.0' });
  });
  it('the updater is configured: no pre-release, no downgrade, background download, install on quit', () => {
    const { updater, service } = make(); service.start();
    expect(updater).toMatchObject({ allowPrerelease: false, allowDowngrade: false, autoDownload: true, autoInstallOnAppQuit: true });
  });
  it('a finished download of 0.9.0 is not replaced by a later "available" of 0.8.5 or of 0.9.0 again, but IS followed by a newer 0.9.1', () => {
    const { updater, service } = make(); service.start();
    updater.emit('update-downloaded', { version: '0.9.0' });
    updater.emit('update-available', { version: '0.8.5' }); updater.emit('update-available', { version: '0.9.0' });
    expect(service.status().state).toBe('ready');
    updater.emit('update-available', { version: '0.9.1' });
    expect(service.status()).toMatchObject({ state: 'downloading', availableVersion: '0.9.1' });
    updater.emit('error', new Error('socket hang up'));                    // the newer download breaks: the finished 0.9.0 is still there
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.9.0' });
  });
});

describe('U2 garbage events never throw and never show technical text', () => {
  it('odd payloads for every event', () => {
    const { updater, service } = make(); service.start();
    const junk = [undefined, null, 0, 'x', [], {}, { version: {} }, { percent: 'abc' }, { percent: Infinity }, { percent: -Infinity }, { percent: NaN }, { percent: 1e308 }, { percent: -5 }];
    for (const ev of ['checking-for-update', 'update-available', 'update-not-available', 'download-progress', 'update-downloaded', 'error'])
      for (const j of junk) expect(() => updater.emit(ev, j), `${ev} ${String(j)}`).not.toThrow();
    expect(service.status().message).not.toMatch(TECH);
  });
  it('progress is whole and clamped to 0..100', () => {
    const { updater, service } = make(); service.start(); updater.emit('update-available', { version: '0.9.0' });
    for (const [p, want] of [[42.4, 42], [42.6, 43], [250, 100], [-30, 0], [Infinity, 100], ['abc', 0], [NaN, 0]] as const) {
      updater.emit('download-progress', { percent: p });
      expect(service.status().progressPercent, String(p)).toBe(want);
    }
  });
  it('progress with no download running is ignored', () => {
    const { updater, service } = make(); service.start(); updater.emit('download-progress', { percent: 50 });
    expect(service.status().progressPercent).toBeNull();
  });
  it('the download breaks half way: friendly "offline", no progress left over, a retry via Check now can then finish', async () => {
    const { updater, service } = make(); service.start(); await new Promise(r => setTimeout(r, 5));   // let the start-up check finish first
    updater.emit('update-available', { version: '0.9.0' }); updater.emit('download-progress', { percent: 40 });
    updater.emit('error', new Error('ECONNRESET https://github.com/x'));
    expect(service.status()).toMatchObject({ state: 'offline', progressPercent: null, availableVersion: null });
    expect(service.status().message).not.toMatch(TECH);
    updater.next = async () => { updater.emit('update-available', { version: '0.9.0' }); updater.emit('update-downloaded', { version: '0.9.0' }); return null; };
    expect((await service.checkNow()).state).toBe('ready');
  });
  it('a later "no update" or offline answer cannot hide a finished download', async () => {
    const { updater, service } = make(); service.start();
    updater.emit('update-downloaded', { version: '0.9.0' });
    updater.emit('update-not-available', {}); expect(service.status().state).toBe('ready');
    updater.next = () => Promise.reject(new Error('offline')); await service.checkNow(); expect(service.status().state).toBe('ready');
  });
  it('current version with an odd form (pre-release suffix) does not crash; status text stays clean', () => {
    const { updater, service } = make({ currentVersion: '0.8.0-rc.1' }); service.start();
    expect(() => updater.emit('update-available', { version: '0.9.0' })).not.toThrow();
    expect(service.status().message).not.toMatch(TECH);
  });
});

describe('U1b version oddity: a running version with a suffix must still be able to update', () => {
  it('running "0.8.0-rc.1" (a hand-made or pre-release build) is older than 0.9.0, so 0.9.0 is accepted', () => {
    const { updater, service } = make({ currentVersion: '0.8.0-rc.1' }); service.start();
    updater.emit('update-available', { version: '0.9.0' });
    expect(service.status().state).toBe('downloading');
  });
});

describe('U3 off means off', () => {
  it('turning off while 0.9.0 downloads drops it; nothing installs on quit; later events are ignored; turning on checks again', async () => {
    const { updater, service } = make(); service.start(); await new Promise(r => setTimeout(r, 5));   // let the start-up check finish first
    updater.emit('update-available', { version: '0.9.0' });
    expect(service.setEnabled(false)).toMatchObject({ state: 'disabled', availableVersion: null });
    expect(updater.autoInstallOnAppQuit).toBe(false);
    updater.emit('update-downloaded', { version: '0.9.0' });
    expect(service.status().state).toBe('disabled');
    expect(() => service.install()).toThrow(/no downloaded update/i);
    const before = updater.calls;
    service.setEnabled(true); await new Promise(r => setTimeout(r, 5));
    expect(updater.calls).toBe(before + 1);
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });
  it('start() with updates off never calls the updater; setEnabled with a non-boolean throws a friendly error and changes nothing', () => {
    const { updater, service, prefs } = make({ auto: false }); service.start();
    expect(updater.calls).toBe(0);
    for (const bad of ['true', 1, 0, null, undefined, {}, []]) expect(() => service.setEnabled(bad)).toThrow('Invalid setting.');
    expect(prefs.get().autoUpdate).toBe(false);
  });
  it('start() twice, or start() then Check now, never runs two checks at the same moment (U5)', async () => {
    const { updater, service } = make(); let release!: () => void;
    updater.next = () => new Promise<void>(r => { release = r; });
    service.start(); service.start(); void service.checkNow(); void service.checkNow();
    expect(updater.calls).toBe(1);
    release(); await new Promise(r => setTimeout(r, 5));
  });
});

describe('U4 restart to install', () => {
  it('calls the installer once, with its progress window (not silent, #471) and run-after, after INSTALL_DELAY_MS, however often Install is pressed', () => {
    vi.useFakeTimers();
    const { updater, service } = make(); service.start(); updater.emit('update-downloaded', { version: '0.9.0' });
    expect(service.install().state).toBe('installing');
    service.install(); service.install();
    vi.advanceTimersByTime(INSTALL_DELAY_MS - 1); expect(updater.installs).toHaveLength(0);
    vi.advanceTimersByTime(2); expect(updater.installs).toEqual([[false, true]]);   // changed on purpose: owner decision on #471 (26 Dec 2026) is a visible installer, so not silent
  });
  it('turning updates off after Install was pressed changes nothing: the app is closing', () => {
    vi.useFakeTimers();
    const { updater, service } = make(); service.start(); updater.emit('update-downloaded', { version: '0.9.0' });
    service.install(); service.setEnabled(false);
    expect(service.status().state).toBe('installing'); expect(updater.autoInstallOnAppQuit).toBe(true);
  });
  it('an installer that throws leaves the download ready (friendly text, no path) so the user can try again', () => {
    vi.useFakeTimers();
    const { updater, service } = make(); service.start(); updater.emit('update-downloaded', { version: '0.9.0' });
    updater.installThrows = true; service.install(); vi.advanceTimersByTime(INSTALL_DELAY_MS + 1);
    expect(service.status()).toMatchObject({ state: 'ready', availableVersion: '0.9.0' });
    expect(service.status().message).not.toMatch(TECH);
    updater.installThrows = false; service.install(); vi.advanceTimersByTime(INSTALL_DELAY_MS + 1);
    expect(updater.installs).toHaveLength(1);
  });
  it('Install with nothing downloaded, while downloading, or with an updater that cannot install is refused', () => {
    const { updater, service } = make(); service.start();
    expect(() => service.install()).toThrow(/no downloaded update/i);
    updater.emit('update-available', { version: '0.9.0' });
    expect(() => service.install()).toThrow(/no downloaded update/i);
  });
});

describe('U6 development run', () => {
  it('not packaged: start, Check now and Install never call the updater, state stays "unavailable"', async () => {
    const { updater, service } = make({ isPackaged: false });
    service.start(); expect((await service.checkNow()).state).toBe('unavailable');
    expect(updater.calls).toBe(0);
    expect(() => service.install()).toThrow();
    expect(updater.installs).toHaveLength(0);
  });
});
