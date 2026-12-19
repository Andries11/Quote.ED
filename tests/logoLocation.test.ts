// Ticket #320 (hardening): "Choose logo" always copies the picked file into the app's own logos folder (FileActions.pickLogo, every release
// since the MVP), so a stored logo path outside that folder never comes from the normal screens. A compromised screen or a hand-made backup
// could otherwise make the app read any path, and a network path such as \\server\share\logo.png makes Windows reach out to that server
// (against the "no network calls" rule). Requirements:
//   P1 the check is made on the path text alone, before any file-system call: ".." steps resolved, letter case ignored on Windows,
//      network (\\server\share) and device (\\?\, \\.\) paths are outside
//   P2 Settings refuse a logo path outside the logos folder, with a message that says what to do; empty (no logo) and a logo inside are fine
//   P3 a PDF never reads a logo outside the logos folder, from the live settings or from a document's frozen copy; it prints without it
//      (#418: a document issued on another PC uses this PC's own logo file of the same name instead; see tests/syncLogo.test.ts)
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';
import { isInsideFolder } from '../src/infra/insideFolder';
import { logosFolderOf } from '../src/main/dataFolder';
import { fileApp, seedQuote, tempDir } from './helpers';

describe('P1 inside the folder, judged from the text (#320)', () => {
  const logos = 'C:\\Users\\Thandi\\AppData\\Roaming\\Leather Quoting System\\data\\logos';
  it.each([
    ['a file in the folder', `${logos}\\logo.png`, true],
    ['another letter case (Windows ignores it)', 'c:\\users\\THANDI\\appdata\\roaming\\leather quoting system\\DATA\\LOGOS\\logo.PNG', true],
    ['a file in a sub-folder', `${logos}\\old\\logo.png`, true],
    ['a file named with two dots', `${logos}\\..logo.png`, true],
    ['the folder itself', logos, false],
    ['a ".." step out of the folder', `${logos}\\..\\..\\secret.png`, false],
    ['a sibling folder that starts with the same name', `${logos}-old\\logo.png`, false],
    ['a network share', '\\\\server\\share\\logo.png', false],
    ['a long-path device prefix', `\\\\?\\${logos}\\logo.png`, false],
    ['a device path', '\\\\.\\pipe\\logo.png', false],
    ['another drive', 'D:\\logo.png', false],
    ['an empty path', '', false],
  ])('%s', (_name, file, inside) => {
    expect(isInsideFolder(file, logos, win32)).toBe(inside);
  });
});

/** An app with its database in a temp data folder, so its logos folder is <data>\logos, as in the installed app. */
function appWithLogo() {
  const data = tempDir();
  const app = fileApp(join(data, 'leather-quoting.sqlite'));
  const logos = logosFolderOf(app.database.path);
  mkdirSync(logos, { recursive: true });
  const inside = join(logos, 'logo.png');
  writeFileSync(inside, 'png bytes');
  const outside = join(tempDir(), 'logo.png');
  writeFileSync(outside, 'png bytes');
  return { app, logos, inside, outside };
}

describe('P2 Settings keep the logo inside the logos folder (#320)', () => {
  it('the logos folder is <data folder>\\logos, as main.ts uses it', () => {
    const { app, logos } = appWithLogo();
    expect(logos).toBe(join(dirname(app.database.path), 'logos'));
  });
  it('refuses a logo outside the folder, even an existing file, saying what to do', () => {
    const { app, outside } = appWithLogo();
    expect(() => app.settingsService.update({ ...app.settingsService.load(), logoPath: outside })).toThrow(/Choose logo/);
    expect(app.settingsService.load().logoPath).toBe('');
  });
  it('refuses a network path before looking for the file (the message is not "not found")', () => {
    const { app } = appWithLogo();
    let message = '';
    try { app.settingsService.update({ ...app.settingsService.load(), logoPath: '\\\\server\\share\\logo.png' }); } catch (e) { message = (e as Error).message; }
    expect(message).toMatch(/Choose logo/);
    expect(message).not.toMatch(/not found/i);
  });
  it('accepts no logo, and a logo inside the folder', () => {
    const { app, inside } = appWithLogo();
    expect(app.settingsService.update({ ...app.settingsService.load(), logoPath: inside }).logoPath).toBe(inside);
    expect(app.settingsService.update({ ...app.settingsService.load(), logoPath: '' }).logoPath).toBe('');
  });
});

describe('P3 a PDF never reads a logo outside the folder (#320)', () => {
  it('a stored path outside the folder (as a hand-made backup could hold) is left out; the PDF still renders', async () => {
    const { app, outside } = appWithLogo();
    const { quote } = seedQuote(app);
    app.repositories.settings.update({ ...app.settingsService.load(), logoPath: outside });       // bypasses the screen's checks, like a restored file
    expect(app.pdfService.quoteModel(quote.id).logoPath).toBe('');
    await expect(app.pdfService.renderQuote(quote.id)).resolves.toBeTruthy();
  });
  it('a frozen copy on an issued quote is checked the same way', () => {
    const { app } = appWithLogo();
    const { quote } = seedQuote(app);
    app.repositories.settings.update({ ...app.settingsService.load(), logoPath: '\\\\server\\share\\logo.png' });
    app.quoteService.issue(quote.id);
    expect(app.quoteService.get(quote.id).sellerSnapshot?.logoPath).toBe('\\\\server\\share\\logo.png');   // the frozen copy is not edited
    expect(app.pdfService.quoteModel(quote.id).logoPath).toBe('');
  });
  it('a logo inside the folder is used', () => {
    const { app, inside } = appWithLogo();
    const { quote } = seedQuote(app);
    app.settingsService.update({ ...app.settingsService.load(), logoPath: inside });
    expect(app.pdfService.quoteModel(quote.id).logoPath).toBe(inside);
  });
});
