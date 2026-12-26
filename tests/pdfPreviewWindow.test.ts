// Ticket #570 (owner, call 26 Dec 2026: "Build in its own previewer for the next release"). Preview PDF and the user guides open in Quote.ED's own
// window; no PDF program is needed on the PC. Download PDF is unchanged. Requirements, checked on the source (the window itself is checked by e2e step 46):
//   V1 The preview window is locked down like the main window: sandbox on, context isolation on, Node off, NO preload, no new windows, no navigation.
//   V2 FileActions opens previews and guides through the window, and no longer through the system's PDF program (shell.openPath is still used for folders).
//   V3 Making a preview releases the window first, so the file can be written again while a previous preview of it is open (a PDF open in another
//      program is locked on Windows, which is the message the app already has for that).
//   V4 The window only ever loads a local file: no http(s) address anywhere in it (the app makes no other network calls).
//   V5 No new production dependency was added for it (CLAUDE.md: needs the owner's approval).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const win = read('src/main/PdfPreviewWindow.ts');
const files = read('src/main/FileActions.ts');

describe('the app opens PDFs in its own window (#570)', () => {
  it('V1 the window is sandboxed, isolated, without Node and without a preload', () => {
    expect(win).toMatch(/sandbox: true/); expect(win).toMatch(/contextIsolation: true/); expect(win).toMatch(/nodeIntegration: false/);
    expect(win).not.toMatch(/preload/);
    expect(win).toMatch(/setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
    expect(win).toMatch(/will-navigate/);
  });
  it('V2 previews and guides go through the window, not the system PDF program', () => {
    const preview = /async previewPdf[\s\S]*?\n  }\n/.exec(files)![0]; const guide = /async openGuide[\s\S]*?\n  }\n/.exec(files)![0];
    for (const body of [preview, guide]) { expect(body).toMatch(/this\.viewer\.open\(/); expect(body).not.toMatch(/shell\.openPath/); }
    expect(files).toMatch(/shell\.openPath\(this\.dirs\.data\)/);          // folders still open in the file explorer
  });
  it('V3 the previous preview window is released before the file is written', () => {
    const preview = /async previewPdf[\s\S]*?\n  }\n/.exec(files)![0];
    expect(preview.indexOf('this.viewer.release()')).toBeGreaterThan(-1);
    expect(preview.indexOf('this.viewer.release()')).toBeLessThan(preview.indexOf('writeFileSync'));
  });
  it('V4 it loads a local file and contains no web address', () => {
    expect(win).toMatch(/loadFile\(/); expect(win).not.toMatch(/https?:\/\//);
  });
  it('V5 package.json has the same production dependencies as before (approved list in docs/bloat-budgets.json)', () => {
    const deps = Object.keys((JSON.parse(read('package.json')) as { dependencies: Record<string, string> }).dependencies).sort();
    const approved = (JSON.parse(read('docs/bloat-budgets.json')) as { approvedDependencies?: string[] }).approvedDependencies;
    if (approved) expect(deps.every(d => approved.includes(d))).toBe(true);
    expect(deps).not.toContain('pdfjs-dist'); expect(deps).not.toContain('pdf-lib');
  });
});
