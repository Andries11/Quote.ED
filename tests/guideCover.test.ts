// Ticket #572 (owner-reported): the cover of the user guide PDFs said "App version: 0.4.0" while the app was at 0.9.x. A hard-coded version on a
// cover that is rebuilt only now and then is wrong again after the next release. Requirement: the cover must not carry an app version
// (the Help screen shows the real one, spec H5), in either language.
//   C1 the PDF builder has no hard-coded app version and prints no version line
//   C2 neither text file keeps a version label for the cover
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('guide cover has no app version (#572)', () => {
  it('C1: build-pdf.mjs prints no version line and holds no version literal', () => {
    const src = readFileSync('scripts/guide/build-pdf.mjs', 'utf8');
    expect(src).not.toMatch(/GUIDE_APP_VERSION|versionLabel/);
    expect(src).not.toMatch(/['"]\d+\.\d+\.\d+['"]/);
  });
  it('C2: the English and Afrikaans texts have no cover version label', () => {
    for (const f of ['text.en.mjs', 'text.af.mjs']) expect(readFileSync(`scripts/guide/${f}`, 'utf8'), f).not.toMatch(/versionLabel/);
  });
});
