// The Help screen in the sidebar opens the two user guides (#171).
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, app, step } = t;

  await step('the sidebar has Help; its buttons open the English and Afrikaans guides, and it shows the version and the way to Diagnostics (#171)', async () => {
    const pdfWindows = () => app.windows().filter(w => /\.pdf(\?|#|$)/i.test(w.url()));   // the guides open in the app's own preview window (#570)
    await win.click('nav a:has-text("Help")');
    await win.waitForSelector('h1:has-text("Help")');
    assert.match(await win.textContent('#help-version'), /^Quote\.ED version \d+\.\d+\.\d+$/);
    await win.click('#help-guide-en');
    for (let i = 0; i < 100 && !pdfWindows().some(w => /QuoteED-UserGuide-EN\.pdf/.test(w.url())); i++) await win.waitForTimeout(100);
    assert.equal(pdfWindows().filter(w => /QuoteED-UserGuide-EN\.pdf/.test(w.url())).length, 1, 'the English guide opened in the preview window');
    await win.click('#help-guide-af');
    for (let i = 0; i < 100 && !pdfWindows().some(w => /QuoteED-UserGuide-AF\.pdf/.test(w.url())); i++) await win.waitForTimeout(100);
    const opened = pdfWindows().map(w => decodeURI(new URL(w.url()).pathname.replace(/^\/([A-Za-z]:)/, '$1')));
    assert.equal(opened.length, 1, 'one preview window at a time: the second guide replaced the first');
    assert.match(opened[0], /QuoteED-UserGuide-AF\.pdf$/);
    for (const p of opened) assert.ok(existsSync(p), `${p} exists`);
    await win.click('#help-diagnostics');
    await win.waitForSelector('h1:has-text("Business settings")');
    await win.waitForSelector('#diag-export');
  });
}
