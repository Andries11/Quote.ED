// Ticket #332 (owner decision: remove the spellchecker, the app has no right-click correction menu).
//   S1 The window turns Electron's built-in spellchecker off, so it can never download dictionaries from the Chromium CDN
//      (CLAUDE.md allows only the update check as an outbound request).
//   S2 Nothing in the app re-enables it or points it at a dictionary download.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('spellchecker is off (#332)', () => {
  const main = readFileSync('src/main/main.ts', 'utf8').replace(/\r\n/g, '\n');
  it('S1 createWindow sets spellcheck: false in webPreferences', () => {
    const create = main.slice(main.indexOf('private createWindow()'));
    expect(create).toMatch(/webPreferences: \{[^}]*spellcheck: false/);
  });
  it('S2 no spellcheck re-enabling or dictionary download setting anywhere in src/main', () => {
    expect(main).not.toMatch(/spellcheck: true|setSpellCheckerEnabled\(true|setSpellCheckerDictionaryDownloadURL|setSpellCheckerLanguages/);
  });
});
