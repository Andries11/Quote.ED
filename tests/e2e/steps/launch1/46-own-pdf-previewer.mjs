// #570 (owner: "Build in its own previewer"): Preview PDF opens the invoice in a window inside Quote.ED, not in another program.
//   P1 Preview PDF opens a second Quote.ED window showing the PDF file. P2 Previewing again reuses/replaces it (never piles up windows). P3 Esc closes it.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, app, step } = t;
  const pdfWindows = () => app.windows().filter(w => /\.pdf(\?|#|$)/i.test(w.url()));
  const waitFor = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await win.waitForTimeout(100); } return false; };

  await step('P1 Preview PDF opens the PDF in a window of its own inside the app (#570)', async () => {
    await app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openPath = async p => { globalThis.__opened.push(p); return ''; }; });
    await win.click('nav a:has-text("Invoices")');
    await win.click('tr:has-text("INV-000001")');
    await win.waitForSelector('h1:has-text("INV-000001")');
    await win.click('button:has-text("Preview PDF")');
    assert.ok(await waitFor(() => pdfWindows().length === 1), 'a preview window shows the PDF');
    assert.match(pdfWindows()[0].url(), /INV-000001.*\.pdf/i);
    assert.deepEqual(await app.evaluate(() => globalThis.__opened), [], 'the system PDF program was not used');
  });
  await step('P2 previewing again does not pile up windows (#570)', async () => {
    await win.click('button:has-text("Preview PDF")');
    await win.waitForTimeout(1500);
    assert.equal(pdfWindows().length, 1);
  });
  await step('P3 Esc closes the preview window (#570)', async () => {
    const w = pdfWindows()[0];
    await w.bringToFront().catch(() => undefined);
    await app.evaluate(({ BrowserWindow }) => { const p = BrowserWindow.getAllWindows().find(b => b.webContents.getURL().endsWith('.pdf')); p?.webContents.focus(); });
    await app.evaluate(({ BrowserWindow }) => { const p = BrowserWindow.getAllWindows().find(b => b.webContents.getURL().endsWith('.pdf')); p?.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); });
    assert.ok(await waitFor(() => pdfWindows().length === 0), 'Esc closed it');
  });
}
