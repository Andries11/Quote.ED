// Ticket #171, owner: "sidebar Help, include it in v0.5.0". Requirements:
//   H1 The two guide files are opened only through a fixed list: the screen can ask for "en" or "af" and nothing else; no path or file name ever comes from the screen.
//   H2 A trusted screen asking for anything else (a path, "../..", a number, nothing) gets a refusal and no file is opened; an untrusted sender is refused like every channel.
//   H3 The PDFs ship inside the installer as resources, NOT inside app.asar (a PDF viewer cannot open a file from an archive), and the docs folder is not packed into the app.
//   H4 Both PDFs exist, are real PDFs, and stay within their size budget (2.5 MB each).
//   H5 The sidebar has a Help entry and a /help screen with both guide buttons, the version, and the way to the Diagnostics screen.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GUIDE_FILES, GuideFiles } from '../src/main/GuideFiles';
import { IpcRegistrar } from '../src/main/IpcRegistrar';
import { IpcRouter } from '../src/main/IpcRouter';
import { SenderGuard, SenderEvent } from '../src/main/SenderGuard';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { CHANNELS } from '../src/shared/ipc';
import { Logger } from '../src/infra/Logger';
import { memoryApp } from './helpers';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

describe('H1 only two fixed guides', () => {
  it('the language is en or af, nothing else', () => {
    expect(GuideFiles.language('en')).toBe('en'); expect(GuideFiles.language('af')).toBe('af');
    for (const bad of ['EN', 'fr', '../../Windows/system32/calc.exe', 'en.pdf', '', 5, null, undefined, {}, ['en']]) expect(() => GuideFiles.language(bad), JSON.stringify(bad)).toThrow(/Unknown guide/);
  });
  it('the paths are the fixed file names inside the guide folder', () => {
    const g = new GuideFiles(join('C:', 'app', 'resources', 'user-guide'));
    expect(g.pathFor('en')).toBe(join('C:', 'app', 'resources', 'user-guide', 'QuoteED-UserGuide-EN.pdf'));
    expect(g.pathFor('af')).toBe(join('C:', 'app', 'resources', 'user-guide', 'QuoteED-UserGuide-AF.pdf'));
    expect(Object.values(GUIDE_FILES)).toEqual(['QuoteED-UserGuide-EN.pdf', 'QuoteED-UserGuide-AF.pdf']);
  });
});

describe('H2 the channel refuses everything else', () => {
  const INDEX = join(process.cwd(), 'dist', 'ui', 'index.html'); const APP_URL = pathToFileURL(INDEX).href;
  const ev = (id: number, url = `${APP_URL}#/help`): SenderEvent => ({ sender: { id, isDestroyed: () => false }, senderFrame: { url, parent: null } });
  function setup() {
    const files = { pickLogo: vi.fn(), previewPdf: vi.fn(), savePdf: vi.fn(), createBackup: vi.fn(), restoreBackup: vi.fn(), openDataFolder: vi.fn(), exportDiagnostics: vi.fn(), openLogFolder: vi.fn(), openGuide: vi.fn(async () => ({ ok: true as const, value: 'x' })) };
    const logger = new Logger(null); const app = memoryApp();
    const handlers = new Map<string, (e: SenderEvent, ...a: unknown[]) => Promise<unknown>>();
    new IpcRegistrar({ guard: new SenderGuard(() => 7, INDEX), router: new IpcRouter(app.ipcServices, IPC_ALLOWLIST, logger), files: files as never, pdf: {} as never, logger }).register({ handle: (c, l) => { handlers.set(c, l as never); } });
    return { files, handlers };
  }
  it('en and af reach the file action; anything else is refused and opens nothing', async () => {
    const { files, handlers } = setup(); const call = handlers.get(CHANNELS.openGuide)!;
    expect(await call(ev(7), 'en')).toMatchObject({ ok: true }); expect(await call(ev(7), 'af')).toMatchObject({ ok: true });
    expect(files.openGuide).toHaveBeenCalledTimes(2);
    for (const bad of ['../../x.pdf', 'C:\\x.pdf', 5, undefined]) expect(await call(ev(7), bad), JSON.stringify(bad)).toMatchObject({ ok: false });
    expect(files.openGuide).toHaveBeenCalledTimes(2);
  });
  it('an untrusted sender is refused', async () => {
    const { files, handlers } = setup();
    expect(await handlers.get(CHANNELS.openGuide)!(ev(99), 'en')).toEqual({ ok: false, message: 'Request not allowed.' });
    expect(await handlers.get(CHANNELS.openGuide)!(ev(7, 'https://evil.example/'), 'en')).toEqual({ ok: false, message: 'Request not allowed.' });
    expect(files.openGuide).not.toHaveBeenCalled();
  });
});

describe('H3/H4 the guides ship as resources', () => {
  it('H3 extraResources copies the PDFs; the docs folder is not packed into the app', () => {
    const b = JSON.parse(read('package.json')).build;
    expect(b.extraResources).toEqual([{ from: 'docs/user-guide', to: 'user-guide', filter: ['*.pdf'] }]);
    expect(b.files.join(' ')).not.toMatch(/docs/);
  });
  it('H4 both PDFs exist, are PDFs, and are at most 2.5 MB each', () => {
    for (const f of Object.values(GUIDE_FILES)) {
      const p = join('docs', 'user-guide', f);
      expect(existsSync(p), p).toBe(true);
      expect(readFileSync(p).subarray(0, 5).toString()).toBe('%PDF-');
      expect(statSync(p).size, `${f} is over 2.5 MB`).toBeLessThanOrEqual(2.5 * 1024 * 1024);
    }
  });
});

describe('H5 the Help screen', () => {
  it('has a sidebar entry, a route, both guide buttons, the version and the way to Diagnostics', () => {
    const main = read('src/ui/js/main.ts'); const view = read('src/ui/js/views/HelpView.ts');
    expect(main).toMatch(/\['help', '\/help', 'Help'\]/); expect(main).toMatch(/\.add\('\/help', 'help'/);
    expect(view).toContain('User guide (English)'); expect(view).toContain('Gebruikersgids (Afrikaans)');
    expect(view).toContain('help-guide-en'); expect(view).toContain('help-guide-af'); expect(view).toContain('help-version'); expect(view).toContain('Diagnostics');
  });
});
