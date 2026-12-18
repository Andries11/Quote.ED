// Dark mode (ticket #197): the colours in src/ui/css/app.css.
//   C1  Every colour in the style sheet comes from a named variable: no hex or rgb() outside the three variable blocks
//       (otherwise that piece of the screen would stay light in dark mode).
//   C2  The dark set defines exactly the variables the light set defines (nothing left light by accident).
//   C3  Choosing System (no data-theme) and the Windows setting being dark gives the SAME dark colours as choosing Dark by hand,
//       and a manual Light choice wins over a dark Windows setting.
//   C4  Text stays readable in both themes: every text/background pair is at least 4.5:1 (WCAG AA for normal text).
//   C5  The page tells the browser which scheme it is (color-scheme), so scroll bars and form controls follow it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/ui/css/app.css', 'utf8');

/** Returns the text between the braces of the block that starts at `header`, balancing nested braces. */
function blockAfter(header: string): string {
  const start = css.indexOf(header);
  if (start < 0) throw new Error(`missing in app.css: ${header}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`unbalanced braces after ${header}`);
}
const LIGHT_HEADER = ':root {';
const SYSTEM_DARK_MEDIA = '@media (prefers-color-scheme: dark)';
const SYSTEM_DARK_HEADER = ':root:not([data-theme="light"])';
const MANUAL_DARK_HEADER = ':root[data-theme="dark"]';

const light = blockAfter(LIGHT_HEADER);
const systemDark = blockAfter(SYSTEM_DARK_HEADER);
const manualDark = blockAfter(MANUAL_DARK_HEADER);

const declarations = (block: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
};
const lightVars = declarations(light), systemDarkVars = declarations(systemDark), manualDarkVars = declarations(manualDark);

/** Relative luminance of a #rrggbb colour (WCAG 2.x). */
function luminance(hex: string): number {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
const contrast = (a: string, b: string): number => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

/** [foreground variable, background variable, where it is used] */
const PAIRS: [string, string, string][] = [
  ['--ink', '--cream', 'text on the page'], ['--ink', '--paper', 'text on panels and tables'], ['--ink', '--input-bg', 'typed text in fields'],
  ['--ink', '--modal-bg', 'text in dialogs'], ['--ink', '--hover', 'text on a hovered button'], ['--ink', '--row-hover', 'text on a hovered table row'],
  ['--muted', '--cream', 'grey text on the page'], ['--muted', '--paper', 'grey text on panels'], ['--muted', '--head-bg', 'table headings'],
  ['--accent', '--cream', 'links and big numbers on the page'], ['--accent', '--paper', 'links and big numbers on panels'],
  ['--on-brand', '--brown', 'primary button'], ['--on-brand', '--brown-dark', 'primary button hovered'],
  ['--on-brand', '--green', 'success message'], ['--on-brand', '--red', 'error message'],
  ['--badge-fg', '--badge-bg', 'neutral status badge'], ['--ok-fg', '--ok-bg', 'green status badge'], ['--bad-fg', '--bad-bg', 'red status badge'], ['--warn-fg', '--warn-bg', 'amber status badge'],
  ['--bad-fg', '--cream', 'error text under a form'], ['--danger', '--danger-bg', 'remove-item button'], ['--danger', '--paper', 'error rows in the log table'],
  ['--side-text', '--side-bg', 'sidebar links'], ['--on-brand', '--side-bg', 'sidebar title'],
];

describe('dark mode colours (#197)', () => {
  it('C1: no hard-coded colour outside the variable blocks', () => {
    let rest = css;
    for (const header of [LIGHT_HEADER, SYSTEM_DARK_MEDIA, MANUAL_DARK_HEADER]) {
      const start = rest.indexOf(header);
      const body = blockAfter(header);
      rest = rest.slice(0, start) + rest.slice(rest.indexOf('{', start) + body.length + 2);   // drop "header { body }"
    }
    const code = rest.replace(/\/\*[\s\S]*?\*\//g, '');   // comments may mention ticket numbers like #197
    const offenders = code.split('\n').filter(l => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(l));
    expect(offenders).toEqual([]);
  });

  it('C2: the dark set has exactly the same variables as the light set', () => {
    expect([...manualDarkVars.keys()].sort()).toEqual([...lightVars.keys()].sort());
  });

  it('C3: System-with-dark-Windows equals manual Dark, and a manual Light choice is not overridden', () => {
    expect([...systemDarkVars.entries()].sort()).toEqual([...manualDarkVars.entries()].sort());
    expect(css).toContain(`${SYSTEM_DARK_MEDIA} {`);
    expect(css).toContain(':root:not([data-theme="light"])');   // a manual Light choice sets data-theme="light", so Windows dark does not apply
  });

  for (const [name, vars] of [['light', lightVars], ['dark', manualDarkVars]] as const) {
    it(`C4: ${name} theme: every text pair is at least 4.5:1`, () => {
      const failures: string[] = [];
      for (const [fg, bg, where] of PAIRS) {
        const a = vars.get(fg), b = vars.get(bg);
        if (!a || !b) { failures.push(`${where}: ${fg} or ${bg} is not defined`); continue; }
        const ratio = contrast(a, b);
        if (ratio < 4.5) failures.push(`${where}: ${fg} ${a} on ${bg} ${b} is ${ratio.toFixed(2)}:1`);
      }
      expect(failures).toEqual([]);
    });
  }

  it('C5: the light set says color-scheme light and the dark sets say dark', () => {
    expect(light).toMatch(/color-scheme:\s*light/);
    expect(systemDark).toMatch(/color-scheme:\s*dark/);
    expect(blockAfter(MANUAL_DARK_HEADER)).toMatch(/color-scheme:\s*dark/);
  });
});
