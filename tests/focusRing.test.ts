// Ticket #566 (owner): a bright blue border showed around the whole main area. The Router moves focus to <main> after each screen change,
// and the general :focus-visible ring (app.css) was drawn on it. Requirement: no ring on <main>; the ring stays for real controls.
//   F1 the stylesheet still draws a focus ring on :focus-visible (keyboard users keep it on buttons, links and inputs)
//   F2 <main> has its own :focus-visible rule that removes the outline (the plain `main` rule alone loses to :focus-visible)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/ui/css/app.css', 'utf8');

describe('focus ring (#566)', () => {
  it('F1: controls keep a visible focus ring', () => {
    expect(css).toMatch(/^:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--focus\)/m);
  });
  it('F2: the main area shows no focus ring', () => {
    expect(css).toMatch(/^main:focus-visible\s*\{\s*outline:\s*none/m);
  });
});
