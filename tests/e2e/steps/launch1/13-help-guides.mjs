// The Help screen in the sidebar opens the two user guides (#171).
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, app, step } = t;

  await step('the sidebar has Help; its buttons open the English and Afrikaans guides, and it shows the version and the way to Diagnostics (#171)', async () => {
    await app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openPath = async p => { globalThis.__opened.push(p); return ''; }; });
    await win.click('nav a:has-text("Help")');
    await win.waitForSelector('h1:has-text("Help")');
    assert.match(await win.textContent('#help-version'), /^Quote\.ED version \d+\.\d+\.\d+$/);
    await win.click('#help-guide-en'); await win.click('#help-guide-af');
    await win.waitForFunction(() => true);
    const opened = await app.evaluate(() => globalThis.__opened);
    assert.equal(opened.length, 2, 'both buttons opened a file');
    assert.match(opened[0], /QuoteED-UserGuide-EN\.pdf$/); assert.match(opened[1], /QuoteED-UserGuide-AF\.pdf$/);
    for (const p of opened) assert.ok(existsSync(p), `${p} exists`);
    await win.click('#help-diagnostics');
    await win.waitForSelector('h1:has-text("Business settings")');
    await win.waitForSelector('#diag-export');
  });
}
