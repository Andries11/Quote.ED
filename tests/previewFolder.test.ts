// Ticket #149 (Frenchie's review of PR #113, point 6): preview PDFs hold customer data and must not pile up in the temp folder. Requirements:
//   F1 clear() deletes everything inside the preview folder (files and sub-folders) and leaves the folder itself usable.
//   F2 It never touches anything outside that folder: not siblings, not the parent.
//   F3 It refuses a folder that is not named "quoteed-preview" (a wrong path can never wipe something else).
//   F4 A missing folder is fine, and a file that cannot be deleted (a PDF viewer still has it open on Windows) does not throw: the next start tries again.
//   F4b (Frenchie's review) A deletion that FAILS for one file does not throw and the other files are still deleted; the failed one stays for the next start.
//   F6 (Frenchie's review) A preview folder that is itself a link (symbolic link or Windows junction) is never cleared through and never used to write previews:
//      the target's files stay untouched, and a link INSIDE the folder never leads to deleting its target.
//   F7 The behaviour is written down (docs/DECISIONS.md): when previews are cleared and when files can remain.
//   F5 The app clears it when it starts and when it quits, and previews are written into this same folder.
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PREVIEW_FOLDER_NAME, PreviewFolder } from '../src/main/PreviewFolder';

const root = () => mkdtempSync(join(tmpdir(), 'lq-prev-'));
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

describe('PreviewFolder (#149)', () => {
  it('F1 clear() empties the folder, including sub-folders, and keeps it usable', () => {
    const r = root(); const dir = join(r, PREVIEW_FOLDER_NAME); mkdirSync(join(dir, 'sub'), { recursive: true });
    writeFileSync(join(dir, 'Quote-1.pdf'), 'pdf'); writeFileSync(join(dir, 'sub', 'Invoice-2.pdf'), 'pdf');
    const folder = new PreviewFolder(dir); folder.clear();
    expect(readdirSync(dir)).toEqual([]);
    writeFileSync(join(dir, 'again.pdf'), 'x');                                    // still usable
  });
  it('F2 never touches siblings or the parent', () => {
    const r = root(); const dir = join(r, PREVIEW_FOLDER_NAME); mkdirSync(dir);
    writeFileSync(join(r, 'keep-me.txt'), 'x'); mkdirSync(join(r, 'other')); writeFileSync(join(r, 'other', 'a.pdf'), 'x'); writeFileSync(join(dir, 'p.pdf'), 'x');
    new PreviewFolder(dir).clear();
    expect(existsSync(join(r, 'keep-me.txt'))).toBe(true); expect(existsSync(join(r, 'other', 'a.pdf'))).toBe(true);
  });
  it('F3 refuses a folder with any other name', () => {
    const r = root(); const dir = join(r, 'Documents'); mkdirSync(dir); writeFileSync(join(dir, 'precious.docx'), 'x');
    expect(() => new PreviewFolder(dir)).toThrow(/quoteed-preview/);
    expect(existsSync(join(dir, 'precious.docx'))).toBe(true);
  });
  it('F4 a missing folder is fine, and clearing never throws', () => {
    expect(() => new PreviewFolder(join(root(), PREVIEW_FOLDER_NAME)).clear()).not.toThrow();
  });
  it('F5 the app clears it at start and at quit, and writes previews into the same folder', () => {
    const main = read('src/main/main.ts'); const files = read('src/main/FileActions.ts');
    expect(main).toMatch(/previews\.clear\(\)/);
    expect(main.match(/previews\.clear\(\)/g)!.length).toBeGreaterThanOrEqual(2);       // at start and in before-quit
    expect(main).toMatch(/before-quit[^\n]*previews\.clear\(\)/);
    expect(files).not.toMatch(/'quoteed-preview'/);                              // the name lives in one place only
    expect(files).toMatch(/this\.previews\.path/);
  });
  it('F4b a failed deletion for one file does not throw, and the others are still deleted', () => {
    const r = root(); const dir = join(r, PREVIEW_FOLDER_NAME); mkdirSync(dir);
    for (const n of ['a.pdf', 'locked.pdf', 'z.pdf']) writeFileSync(join(dir, n), 'x');
    const tried: string[] = [];
    const remove = (p: string) => { tried.push(p.split(/[\\/]/).pop()!); if (p.endsWith('locked.pdf')) throw new Error('EBUSY: file is open in a viewer'); rmSync(p, { recursive: true, force: true }); };
    expect(() => new PreviewFolder(dir, remove).clear()).not.toThrow();
    expect(tried.sort()).toEqual(['a.pdf', 'locked.pdf', 'z.pdf']);                 // it still tried every file
    expect(readdirSync(dir)).toEqual(['locked.pdf']);                                 // only the failed one is left, for the next start
    new PreviewFolder(dir).clear();                                                   // the next start removes it
    expect(readdirSync(dir)).toEqual([]);
  });
  it('F6 a linked preview folder is never cleared through or used', () => {
    const r = root(); const decoy = join(r, 'decoy'); mkdirSync(decoy); writeFileSync(join(decoy, 'precious.docx'), 'x');
    const link = join(r, PREVIEW_FOLDER_NAME); symlinkSync(decoy, link, 'junction');   // a junction on Windows, a symbolic link elsewhere
    const folder = new PreviewFolder(link);
    expect(() => folder.clear()).not.toThrow();
    expect(existsSync(join(decoy, 'precious.docx'))).toBe(true);                       // the target was not touched
    expect(() => folder.path).toThrow(/link/i);                                        // and previews are not written through it
    expect(readdirSync(decoy)).toEqual(['precious.docx']);
  });
  it('F6b a link INSIDE the folder never leads to deleting what it points at', () => {
    const r = root(); const dir = join(r, PREVIEW_FOLDER_NAME); mkdirSync(dir);
    const outside = join(r, 'outside'); mkdirSync(outside); writeFileSync(join(outside, 'precious.docx'), 'x');
    symlinkSync(outside, join(dir, 'escape'), 'junction'); writeFileSync(join(dir, 'p.pdf'), 'x');
    new PreviewFolder(dir).clear();
    expect(readFileSync(join(outside, 'precious.docx'), 'utf8')).toBe('x');
    expect(existsSync(join(dir, 'p.pdf'))).toBe(false);
  });
  it('F7 the behaviour is written down', () => {
    const doc = read('docs/DECISIONS.md');
    expect(doc).toMatch(/Preview PDFs[\s\S]{0,1500}cleared[\s\S]{0,500}start[\s\S]{0,300}quit/i);
    expect(doc).toMatch(/Preview PDFs[\s\S]{0,2000}(deletion fails|cannot be deleted)[\s\S]{0,400}(does not quit|not quit normally|killed)/i);
    expect(doc).toMatch(/Preview PDFs[\s\S]{0,2500}link/i);
  });
});
