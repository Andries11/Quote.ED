// Dark mode (#197): the top-right button flips the window between System, Light and Dark.
import assert from 'node:assert/strict';

const LIGHT_PAGE = 'rgb(247, 242, 234)';   // --cream in the light set of src/ui/css/app.css
const DARK_PAGE = 'rgb(27, 23, 19)';       // --cream in the dark set
const pageColour = win => win.evaluate(() => getComputedStyle(document.body).backgroundColor);
const choice = win => win.evaluate(() => ({ attr: document.documentElement.getAttribute('data-theme'), label: document.getElementById('theme-label').textContent.trim() }));

export default async function (t) {
  const { win, step } = t;

  await step('the theme button sits in a top bar above the page, on the right, and starts on System (#197)', async () => {
    assert.deepEqual(await choice(win), { attr: null, label: 'System' });
    const box = await win.evaluate(() => {
      const r = id => document.getElementById(id).getBoundingClientRect();
      return { button: r('theme-toggle'), bar: r('topbar'), main: r('view'), width: window.innerWidth };
    });
    assert.ok(box.button.right > box.width - 60, 'the button is at the right edge');
    assert.ok(box.bar.bottom <= box.main.top + 1, 'the top bar is above the page content, so it never covers page buttons');
    assert.match(await win.getAttribute('#theme-toggle', 'aria-label'), /Colour theme: System\. Click to switch to Light\./);
  });

  await step('System follows the Windows setting', async () => {
    await win.emulateMedia({ colorScheme: 'light' }); assert.equal(await pageColour(win), LIGHT_PAGE);
    await win.emulateMedia({ colorScheme: 'dark' });  assert.equal(await pageColour(win), DARK_PAGE);
  });

  await step('Light stays light even when Windows is dark', async () => {
    await win.click('#theme-toggle');
    assert.deepEqual(await choice(win), { attr: 'light', label: 'Light' });
    assert.equal(await pageColour(win), LIGHT_PAGE);
  });

  await step('Dark stays dark even when Windows is light', async () => {
    await win.emulateMedia({ colorScheme: 'light' });
    await win.click('#theme-toggle');
    assert.deepEqual(await choice(win), { attr: 'dark', label: 'Dark' });
    assert.equal(await pageColour(win), DARK_PAGE);
    assert.match(await win.getAttribute('#theme-toggle', 'aria-label'), /Click to switch to System\./);
  });

  await step('screens other than the dashboard also turn dark (nothing stays white)', async () => {
    for (const link of ['Quotes', 'Customers', 'Business settings']) {
      await win.click(`nav a:has-text("${link}")`);
      await win.waitForSelector('h1');
      const light = await win.evaluate(() => [...document.querySelectorAll('main, main *')].filter(e => { const c = getComputedStyle(e).backgroundColor; return c === 'rgb(255, 255, 255)'; }).length);
      assert.equal(light, 0, `${link}: no element is still pure white in dark mode`);
    }
    await win.click('nav a:has-text("Dashboard")');
    await t.shot(win, 'theme-dark-dashboard');
    await win.emulateMedia({ colorScheme: null });   // leave Dark chosen: launch 2 checks it was remembered
  });
}
