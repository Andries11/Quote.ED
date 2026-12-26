// Ticket #568 (owner request, 26 Dec 2026: "no more duplicate icon thing"): updating a PC must never leave a second copy of Quote.ED or a dead icon.
// Cause (hypothesis from electron-builder's NSIS template, not confirmed on a PC): since #535 the installer is one-click and per-user, and it only
// removes an older install of the SAME kind. An older ALL-USERS install (registry HKLM, Program Files, Public Desktop) stays, beside the new copy.
// These checks are static (the installer cannot run here); whether it WORKS on Windows is untested until it has run on a PC with an old all-users install.
//   S1  the installer stays one-click and per-user, and keeps the same appId, so Windows recognises the old copy as the same app (a new appId or guid would make EVERY update a second copy)
//   S2  user data is never deleted by an uninstall (deleteAppDataOnUninstall is not true)
//   S3  an include file takes over an old all-users install: it looks in HKLM for it, only when this install is per-user, and runs that install's own uninstaller
//   S4  that uninstaller is run with the flags that keep user data (/KEEP_APP_DATA, --updated), never with --delete-app-data, and nothing deletes folders by hand
//   S5  a refused or failed removal never stops the new install (no Abort or Quit in the take-over), so an update is never blocked by it
//   S6  one shortcut name: the app has no second, differently named shortcut setting
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { build: { appId: string; nsis: Record<string, unknown> } };
const nsis = pkg.build.nsis;
const include = String(nsis.include ?? 'build/installer.nsh');
const script = existsSync(include) ? readFileSync(include, 'utf8').replace(/\r\n/g, '\n') : '';
/** The script without its ; comment lines, so words in comments are never mistaken for commands. */
const code = script.split('\n').filter(l => !/^\s*[;#]/.test(l)).join('\n');

describe('S1 one-click, per-user, same app identity (#568)', () => {
  it('is a one-click per-user installer (the decision of #471 stands)', () => {
    expect(nsis.oneClick).toBe(true);
    expect(nsis.perMachine).toBe(false);
  });
  it('keeps the appId it has always had and sets no guid, so every older install is recognised as this app', () => {
    expect(pkg.build.appId).toBe('com.leatherquoting.app');
    expect(nsis.guid).toBeUndefined();
  });
  it('names the include file, and it exists', () => {
    expect(nsis.include).toBe('build/installer.nsh');
    expect(existsSync('build/installer.nsh')).toBe(true);
  });
});

describe('S2 user data is never deleted by an uninstall (#568)', () => {
  it('deleteAppDataOnUninstall is not turned on', () => { expect(nsis.deleteAppDataOnUninstall).not.toBe(true); });
});

describe('S3 an old all-users install is taken over (#568)', () => {
  it('defines customInit, which electron-builder runs when the installer starts', () => { expect(code).toMatch(/!macro customInit\b/); });
  it('looks for the old install in HKLM (all users), using the app\'s own registry key', () => {
    expect(code).toMatch(/ReadRegStr\s+\S+\s+HKLM\s+"\$\{INSTALL_REGISTRY_KEY\}"\s+InstallLocation/);
  });
  it('acts only when this install is per-user (an all-users update is handled by electron-builder itself)', () => {
    expect(code).toMatch(/\$installMode\s*==\s*"CurrentUser"/);
  });
  it('runs the old install\'s own uninstaller, asking Windows for administrator permission (runas)', () => {
    expect(code).toMatch(/ExecShellWait\s+"runas"/);
    expect(code).toMatch(/Uninstall\*\.exe/);
    expect(code).toMatch(/_\?=/);   // in place, so this installer can wait for it
  });
});

describe('S4 the old uninstaller keeps user data (#568)', () => {
  it('passes /KEEP_APP_DATA, /allusers and --updated, and never --delete-app-data', () => {
    expect(code).toContain('/KEEP_APP_DATA');
    expect(code).toContain('/allusers');
    expect(code).toContain('--updated');
    expect(code).not.toContain('--delete-app-data');
  });
  it('deletes no folder tree by hand (RMDir /r) and touches no app data folder', () => {
    expect(code).not.toMatch(/RMDir\s+\/r/i);
    expect(code).not.toMatch(/APPDATA|\$DOCUMENTS|RMDir\s+"\$APPDATA/i);
  });
});

describe('S5 a failed take-over never blocks the install (#568)', () => {
  it('has no Abort and no Quit', () => { expect(code).not.toMatch(/\b(Abort|Quit)\b/); });
  it('checks for errors after the uninstaller runs', () => { expect(code).toMatch(/IfErrors|\$\{If\}\s+\$\{Errors\}|\$\{if\}\s+\$\{errors\}/i); });
});

describe('S6 one shortcut setting', () => {
  it('does not name a second shortcut', () => { expect(nsis.shortcutName ?? 'Quote.ED').toBe('Quote.ED'); });
});
