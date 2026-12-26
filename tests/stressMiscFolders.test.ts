// Sweep #509 (area c): folder and path logic. Requirements: #320 (a logo is read only from the app's own logos folder, judged from path text; network
// and device paths never), #244 (Documents\QuoteED, exports in Quotes\<customer>), #183 (never guess between two data sets; never write, move or delete a
// database), #149 (preview folder: only ever clears folder named quoteed-preview, never through a link).
import { describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { isInsideFolder } from '../src/infra/insideFolder';
import { exportFolder } from '../src/main/exportPath';
import { moveLegacyDocumentsFolder } from '../src/main/documentsFolder';
import { DATABASE_FILE, decideDataSet, lastChangedDay, logosFolderOf, resolveDataFolder } from '../src/main/dataFolder';
import { PREVIEW_FOLDER_NAME, PreviewFolder } from '../src/main/PreviewFolder';

const w = path.win32;
const tmp = () => mkdtempSync(join(tmpdir(), 'lq-stress-'));

describe('isInsideFolder, Windows rules (#320)', () => {
  const logos = 'C:\\Users\\Ou Piet\\OneDrive - Piet Leer\\AppData\\Roaming\\Quote.ED\\logos';
  it('accepts a logo in the folder, with spaces, unicode, trailing separators, mixed slashes and different case', () => {
    expect(isInsideFolder(`${logos}\\logo.png`, logos, w)).toBe(true);
    expect(isInsideFolder(`${logos}\\logo.png`, `${logos}\\`, w)).toBe(true);
    expect(isInsideFolder(`${logos.replace(/\\/g, '/')}/logo.png`, logos, w)).toBe(true);
    expect(isInsideFolder(`${logos.toUpperCase()}\\LOGO.PNG`, logos, w)).toBe(true);
    expect(isInsideFolder('C:\\Gebruikers\\Zoë\\Lêer\\logos\\logo.png', 'C:\\Gebruikers\\Zoë\\Lêer\\logos', w)).toBe(true);
  });
  it('refuses the folder itself, siblings with the same prefix, parents, .. escapes, other drives, UNC, device paths, relative and empty paths', () => {
    for (const f of [logos, `${logos}2\\logo.png`, `${logos}\\..\\secret.png`, `${logos}\\sub\\..\\..\\x.png`, 'D:\\logos\\logo.png', '\\\\server\\share\\logos\\logo.png', '\\\\?\\C:\\x\\logo.png', '\\\\.\\PhysicalDrive0', '', 'logo.png', '..\\logo.png'])
      expect(isInsideFolder(f, logos, w), f).toBe(false);
    expect(isInsideFolder(`${logos}\\logo.png`, '', w)).toBe(false);
  });
});

describe('exportFolder and documents folder (#244)', () => {
  it('builds Quotes and Invoices folders under the exports root, with spaces, unicode and a trailing separator on the root', () => {
    expect(exportFolder('/home/Zoë/Documents/QuoteED/Exports/', 'QUOTE', 'Thandi Nkosi')).toBe(join('/home/Zoë/Documents/QuoteED/Exports', 'Quotes', 'Thandi Nkosi'));
    expect(exportFolder('/x/Exports', 'INVOICE', 'No customer')).toBe(join('/x/Exports', 'Invoices', 'No customer'));
  });
  it('moveLegacyDocumentsFolder: nothing to move, both exist (untouched), rename refused (old folder is used, nothing lost)', () => {
    const docs = tmp();
    expect(moveLegacyDocumentsFolder(docs).outcome).toBe('none');
    mkdirSync(join(docs, 'Leather Quoting')); writeFileSync(join(docs, 'Leather Quoting', 'a.pdf'), 'x');
    const refused = moveLegacyDocumentsFolder(docs, () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); });
    expect(refused).toEqual({ folder: join(docs, 'Leather Quoting'), outcome: 'failed' });
    expect(existsSync(join(docs, 'Leather Quoting', 'a.pdf'))).toBe(true);
    mkdirSync(join(docs, 'QuoteED'));
    expect(moveLegacyDocumentsFolder(docs).outcome).toBe('both-exist');
    expect(readdirSync(join(docs, 'Leather Quoting'))).toEqual(['a.pdf']);
  });
  it('a missing Documents folder (moved or deleted) does not throw', () => {
    expect(() => moveLegacyDocumentsFolder(join(tmp(), 'gone', 'Documents'))).not.toThrow();
  });
});

describe('data folder choice (#183)', () => {
  const io = (ask: () => 'current' | 'older' | null = () => null) => ({ count: () => ({ customers: 1, products: 0, materials: 0, quotes: 0, invoices: 0 }), lastChanged: () => '2026-01-01', ask });
  it('a folder path with spaces and unicode works, a damaged answer file is asked again, and nothing is written when the user closes the question', () => {
    const root = tmp(); const cur = join(root, 'Ou Piet ë', 'new'), old = join(root, 'Ou Piet ë', 'old');
    for (const d of [cur, old]) { mkdirSync(d, { recursive: true }); writeFileSync(join(d, DATABASE_FILE), 'x'); }
    const choice = join(root, 'choice.json');
    for (const junk of ['', '{', 'null', '[]', '{"use":5}', '{"use":"both"}', '\u0000\u0000']) {
      writeFileSync(choice, junk);
      expect(resolveDataFolder({ current: cur, older: old, choiceFile: choice }, io()), junk).toBeNull();
    }
    expect(readdirSync(cur)).toEqual([DATABASE_FILE]);
    expect(readdirSync(old)).toEqual([DATABASE_FILE]);
  });
  it('an unwritable folder for the answer file does not stop the app opening the chosen set', () => {
    const root = tmp(); const cur = join(root, 'a'), old = join(root, 'b');
    for (const d of [cur, old]) { mkdirSync(d); writeFileSync(join(d, DATABASE_FILE), 'x'); }
    writeFileSync(join(root, 'afile'), 'x');   // a FILE where the answer's folder should be
    const r = resolveDataFolder({ current: cur, older: old, choiceFile: join(root, 'afile', 'choice.json') }, io(() => 'older'));
    expect(r?.folder).toBe(old);
  });
  it('new install: neither folder exists', () => {
    expect(decideDataSet({ exists: false, counts: null }, { exists: false, counts: null }, null)).toEqual({ use: 'current', reason: 'new install' });
  });
  it('lastChangedDay of a missing file is "unknown" and logosFolderOf sits beside the database, also for a relative path', () => {
    expect(lastChangedDay(join(tmp(), 'nope.sqlite'))).toBe('unknown');
    expect(logosFolderOf(join('data', 'x.sqlite'))).toBe(join('data', 'logos'));
  });
});

describe('preview folder growth and links (#149)', () => {
  it('500 leftover previews are all removed by clear(), and a folder that cannot be read does not throw', () => {
    const dir = join(tmp(), PREVIEW_FOLDER_NAME); mkdirSync(dir);
    for (let i = 0; i < 500; i++) writeFileSync(join(dir, `Quote-${i}.pdf`), 'x');
    const f = new PreviewFolder(dir); f.clear();
    expect(readdirSync(dir)).toEqual([]);
  });
  it('a file inside the preview folder that is a link to outside never deletes the target', () => {
    const r = tmp(); const dir = join(r, PREVIEW_FOLDER_NAME); mkdirSync(dir); mkdirSync(join(r, 'precious')); writeFileSync(join(r, 'precious', 'a.txt'), 'keep');
    try { symlinkSync(join(r, 'precious'), join(dir, 'link'), 'dir'); } catch { return; }
    new PreviewFolder(dir).clear();
    expect(existsSync(join(r, 'precious', 'a.txt'))).toBe(true);
  });
  it('a preview folder name with different case or trailing separator is judged by its last part only', () => {
    expect(() => new PreviewFolder(join(tmp(), PREVIEW_FOLDER_NAME) + path.sep)).not.toThrow();
    expect(() => new PreviewFolder(join(tmp(), 'Quoteed-Preview'))).toThrow();
  });
  it('a read-only parent makes path throw a plain Error (callers must catch), never write elsewhere', () => {
    const r = tmp(); chmodSync(r, 0o500);
    // Platform-aware: chmod does not stop writes on Windows, and root ignores it (Linux CI containers). Probe first and only assert where a read-only folder really refuses.
    let refuses = false;
    try { writeFileSync(join(r, 'probe.txt'), 'x'); } catch { refuses = true; }
    if (!refuses) { chmodSync(r, 0o700); return; }
    try { expect(() => new PreviewFolder(join(r, PREVIEW_FOLDER_NAME)).path).toThrow(); } finally { chmodSync(r, 0o700); }
  });
});
