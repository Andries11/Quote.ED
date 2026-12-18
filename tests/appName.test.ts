// Ticket #111, owner: "App Icon and app name is Quote.ED". Requirements:
//   N1 Everything the user SEES says "Quote.ED": window/page titles, the sidebar brand, start-up dialogs, installer product name, installer file name, user guide titles.
//   N2 The data folder is PINNED to "Leather Quoting System" so a product rename cannot move it. A command-line --user-data-dir (tests) still wins.
//      CORRECTED by #183 (comment only, no assertion changed): this used to say earlier versions kept their data here. They did not: v0.4.0 and
//      earlier used "leather-quoting-system", so start-up now also looks there (tests/dataFolderChoice.test.ts).
//   N3 Backup and diagnostics FILE names are NOT renamed. The Documents folder became QuoteED by the owner's decision in #244 (old folder moved, never lost).
//   N4 No user-visible leftover of the old name outside the one constant that pins the data folder.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_NAME, LEGACY_DATA_FOLDER, userDataOverride } from '../src/main/appIdentity';
import { startupFailureMessage, previousRunCrashedMessage } from '../src/main/startupMessage';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(read('package.json'));

describe('N1 the name users see', () => {
  it('is Quote.ED in the app, the installer and the guide', () => {
    expect(APP_NAME).toBe('Quote.ED');
    expect(pkg.build.productName).toBe('Quote.ED');
    expect(pkg.build.nsis.artifactName).toBe('Quote.ED-Setup-${version}.${ext}');
    expect(read('src/ui/html/index.html')).toContain('<title>Quote.ED</title>');
    expect(read('src/ui/html/index.html')).toMatch(/<div class="brand">Quote\.ED<\/div>/);
    expect(read('src/ui/js/core/Router.ts')).toContain('· Quote.ED`');
    expect(read('scripts/guide/text.en.mjs')).toContain("title: 'Quote.ED User Guide'");
    expect(read('scripts/guide/text.af.mjs')).toContain("title: 'Quote.ED Gebruikersgids'");
    expect(previousRunCrashedMessage().title).toBe('Quote.ED');
    expect(read('src/main/main.ts')).toContain("'Quote.ED could not start'");
  });
  it('start-up message text does not name the old product', () => {
    expect(startupFailureMessage(new Error('x'))).not.toMatch(/Leather Quoting System/);
  });
});

describe('N2 the data folder does not move', () => {
  it('is pinned to the old folder name under AppData, unless --user-data-dir is given', () => {
    expect(LEGACY_DATA_FOLDER).toBe('Leather Quoting System');
    expect(userDataOverride(join('C:', 'AppData', 'Roaming'), false)).toBe(join('C:', 'AppData', 'Roaming', 'Leather Quoting System'));
    expect(userDataOverride(join('C:', 'AppData', 'Roaming'), true)).toBeNull();
  });
  it('main.ts applies it before the app starts using the data folder', () => {
    const main = read('src/main/main.ts');
    expect(main).toMatch(/userDataOverride\(app\.getPath\('appData'\), app\.commandLine\.hasSwitch\('user-data-dir'\)\)/);
    expect(main.indexOf("setPath('userData'")).toBeGreaterThan(-1);
    expect(main.indexOf("setPath('userData'")).toBeLessThan(main.indexOf('requestSingleInstanceLock'));
  });
});

describe('N3 file names and folders are unchanged', () => {
  it('backup, export and diagnostics names keep their prefixes and folders', () => {
    expect(read('src/main/backupName.ts')).toContain('QuoteED-backup-');
    expect(read('src/infra/DiagnosticsService.ts')).toContain('QuoteED-diagnostics-');   // owner request (#250)
    // Owner decision (ticket #244, supersedes the old "folders are not renamed" rule): exports and backups now live in Documents\QuoteED,
    // and the old Documents\Leather Quoting folder is moved there by moveLegacyDocumentsFolder (tests/documentsFolder.test.ts).
    expect(read('src/main/main.ts')).toContain("moveLegacyDocumentsFolder(app.getPath('documents'))");
    expect(read('src/main/main.ts')).toContain("join(home.folder, 'Exports')");
    expect(read('src/main/main.ts')).toContain("join(home.folder, 'Backups')");
    expect(read('src/main/documentsFolder.ts')).toContain("NEW_DOCUMENTS_FOLDER = 'QuoteED'");
  });
});

describe('N4 no visible leftovers of the old name', () => {
  it.each(['src/ui/html/index.html', 'src/ui/js/core/Router.ts', 'src/main/startupMessage.ts', 'src/main/windowTitle.ts', 'scripts/guide/text.en.mjs', 'scripts/guide/text.af.mjs', 'scripts/guide/build-pdf.mjs', 'README.md'])('%s', f => {
    const text = read(f).split('\n').filter(l => !/%APPDATA%|Leather Quoting System\\|legacy|LEGACY|old folder/i.test(l)).join('\n');
    expect(text).not.toContain('Leather Quoting System');
  });
});

// Ticket #369 (owner: "do section A, leave appId"): the user-visible old names are gone; the appId stays so the updater and install identity do not change.
describe('N5 package.json after #369', () => {
  const pkg = JSON.parse(read('package.json'));
  it('the author is Quote.ED', () => { expect(pkg.author).toBe('Quote.ED'); });
  it('the appId is deliberately unchanged (owner decision on #369)', () => { expect(pkg.build.appId).toBe('com.leatherquoting.app'); });
  it('the name is unchanged: it decides the pre-v0.5 data folder', () => { expect(pkg.name).toBe('leather-quoting-system'); });
});
