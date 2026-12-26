// Requirements under test: GitHub issue #31 (auto-update from the PUBLIC GitHub Releases) and the repo rule "never add network calls"
// with its single owner-approved exception.
//   C1  Update source is this public GitHub repo, with NO access token anywhere in the app or its config.
//   C2  The installer file name has no spaces. GitHub renames spaces to dots in release assets, which would break the updater's download link.
//   C3  The release publishes latest.yml and the .blockmap next to the installer; CI proves the build produced them.
//   C4  CHANGELOG.md ships inside the app so the "what changed" notice works offline.
//   C5  The update check is the ONLY network access: nothing else in src makes web requests, and the page's CSP forbids outside hosts.
//   C6  The renderer can reach the update and what's-new features only through the explicit IPC allowlist.
//   C7  CLAUDE.md records the exception, so future sessions do not add or remove network calls by mistake.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { memoryApp } from './helpers';

const text = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(text('package.json')) as { build: Record<string, any>; dependencies: Record<string, string> };
const walk = (dir: string, out: string[] = []): string[] => { for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? walk(p, out) : out.push(p); } return out; };

describe('C1 update source is the public GitHub repo, with no token', () => {
  it('build.publish is the github provider for Andries11/Quote.ED, the real repo name (issue #348)', () => {
    expect(pkg.build.publish).toEqual({ provider: 'github', owner: 'Andries11', repo: 'Quote.ED' });
  });
  it('no token, secret or private-repo flag anywhere in package.json or the workflows', () => {
    const all = [text('package.json'), ...readdirSync('.github/workflows').map(f => text(join('.github/workflows', f)))].join('\n');
    // The update SOURCE must not be declared private (that would need a token). The top-level npm "private": true flag
    // (stops accidental npm publishing) is unrelated and is deliberately not checked here.
    expect(pkg.build.publish).toBeDefined();
    expect(pkg.build.publish.private).not.toBe(true);
    expect(JSON.stringify(pkg.build.publish)).not.toMatch(/token|private/i);
    expect(all).not.toMatch(/GH_TOKEN|GITHUB_TOKEN\s*:\s*\$\{\{\s*secrets\./);  // the app config never carries a token (the workflow's own contents:write is separate)
  });
  it('electron-updater is a runtime dependency', () => { expect(pkg.dependencies['electron-updater']).toMatch(/^\^?\d+\.\d+\.\d+/); });
});

describe('C2 installer name has no spaces', () => {
  it('nsis.artifactName is set and contains no whitespace', () => {
    const name: string = pkg.build.nsis.artifactName;
    expect(name).toBeTruthy(); expect(name).not.toMatch(/\s/);
    expect(name).toContain('${version}'); expect(name).toContain('${ext}');
  });
});

describe('C2b the installer shows a progress window (owner decision on #471)', () => {
  it('nsis is a progress-only installer (oneClick) that starts the app when it is done, so an update shows when the app can be opened again', () => {
    expect(pkg.build.nsis.oneClick).toBe(true);
    expect(pkg.build.nsis.runAfterFinish).not.toBe(false);          // the default for oneClick is to start the app again; never turned off
    expect(pkg.build.nsis.allowToChangeInstallationDirectory).toBeUndefined();   // not allowed with oneClick, so it is not set
  });
});

describe('C3 the release publishes the update files, and CI proves they were built', () => {
  const installer = text('.github/workflows/installer.yml');
  it('installer.yml uploads latest.yml and the blockmap with the .exe', () => {
    expect(installer).toMatch(/release\/\*\.exe/); expect(installer).toMatch(/release\/latest\.yml/); expect(installer).toMatch(/release\/\*\.blockmap/);
  });
  it('the CI package job fails if latest.yml or a .blockmap is missing, and uploads them', () => {
    const ci = text('.github/workflows/ci.yml');
    expect(ci).toMatch(/test -f release\/latest\.yml/);
    expect(ci).toMatch(/release\/\*\.blockmap/);
    expect(ci).toMatch(/path:[\s\S]*release\/latest\.yml/);
  });
});

describe('C4 the changelog ships inside the app', () => {
  it('build.files includes CHANGELOG.md', () => { expect(pkg.build.files).toContain('CHANGELOG.md'); });
});

describe('C5 the update check is the only network access', () => {
  const sources = walk('src').filter(f => /\.(ts|html|css)$/.test(f));
  it('only src/main/main.ts imports electron-updater', () => {
    const importers = sources.filter(f => /from\s+['"]electron-updater['"]|require\(['"]electron-updater['"]\)/.test(text(f)));
    expect(importers.map(f => f.replace(/\\/g, '/'))).toEqual(['src/main/main.ts']);
  });
  it('no other web access in src: no http/https modules, fetch, XMLHttpRequest, WebSocket, net.request or absolute http(s) URLs', () => {
    const offenders: string[] = [];
    for (const f of sources) text(f).split('\n').forEach((line, i) => {
      if (/node:https?|from\s+['"]https?['"]|\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|net\.request|net\.fetch|https?:\/\/[a-z0-9]/i.test(line) && !line.trim().startsWith('//') && !line.trim().startsWith('*')) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
    });
    expect(offenders).toEqual([]);
  });
  it('the page CSP allows only the app itself: no http(s) host in connect/script/default sources', () => {
    const csp = /Content-Security-Policy"\s+content="([^"]+)"/.exec(text('src/ui/html/index.html'))![1];
    expect(csp).toMatch(/default-src 'self'/);
    expect(csp).not.toMatch(/https?:|\*/);
  });
});

describe('C6 reachable from the renderer only through the explicit allowlist', () => {
  it('allowlists exactly the update and what\'s-new methods the UI needs', () => {
    expect(IPC_ALLOWLIST.UpdateService).toEqual(['status', 'checkNow', 'install', 'setEnabled']);
    expect(IPC_ALLOWLIST.WhatsNewService).toEqual(['pending', 'acknowledge']);
  });
  it('the production wiring (AppContainer) exposes those services, so the allowlist has no stale entries', () => {
    const exposed = memoryApp().ipcServices;
    for (const service of ['UpdateService', 'WhatsNewService']) {
      expect(Object.keys(exposed)).toContain(service);
      for (const m of IPC_ALLOWLIST[service]) expect(typeof (Object.getPrototypeOf(exposed[service]) as Record<string, unknown>)[m], `${service}.${m}`).toBe('function');
    }
  });
});

describe('C7 the exception is written down', () => {
  it('CLAUDE.md states the update check is the only allowed network call', () => {
    const c = text('CLAUDE.md');
    expect(c).toMatch(/update check/i); expect(c).toMatch(/only/i); expect(c).toMatch(/public GitHub/i);
  });
});
