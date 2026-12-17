import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { docProblems, read } from './docCommentChecker';

// Ticket #71, owner request: "method and class level comments to describe the purpose of the method and/or class, record inputs and outputs",
// and files small enough to stop merge conflicts.
//   DC1  Every class and every method in the quote builder has a doc comment (/** ... */) directly above it.
//   DC2  Every parameter is described with `@param name`.
//   DC3  Every method that returns something declares its return type AND describes it with `@returns`.
//   DC4  The quote builder is split into small files (at most 250 lines each).
//   DC5  (#148, Frenchie's review) The same rule holds for every file in src/main and src/infra, the code that carries the safety rules.
//   DC6  (#300) The same rule holds for every file in src/services (CLAUDE.md: every class and method gets a doc comment with @param and @returns).
const DIR = 'src/ui/js/views/quote-builder';
const files = (): string[] => [...(existsSync(DIR) ? readdirSync(DIR).filter(f => f.endsWith('.ts')).map(f => `${DIR}/${f}`) : []), 'src/ui/js/views/QuoteBuilderView.ts'];

describe('code documentation (#71)', () => {
  it('there are quote-builder files to check', () => { expect(files().length).toBeGreaterThan(4); });
  it('DC1-DC3: every class and method says what it is for, what goes in and what comes out', () => {
    for (const f of files()) expect(docProblems(f), f).toEqual([]);
  });
  it('DC5: every class and method in src/main and src/infra is documented', () => {
    const all = ['src/main', 'src/infra'].flatMap(d => readdirSync(d).filter(f => f.endsWith('.ts')).map(f => `${d}/${f}`));
    expect(all.length).toBeGreaterThan(15);
    for (const f of all) expect(docProblems(f), f).toEqual([]);
  });
  it('DC6: every class and method in src/services is documented (#300)', () => {
    const all = readdirSync('src/services').filter(f => f.endsWith('.ts')).map(f => `src/services/${f}`);
    expect(all.length).toBeGreaterThan(10);
    for (const f of all) expect(docProblems(f), f).toEqual([]);
  });
  it('DC4: every quote-builder file is at most 250 lines', () => {
    for (const f of files()) expect(read(f).split('\n').length, `${f} is too long`).toBeLessThanOrEqual(250);
  });
  it('the checker does not invent parameters: arrow functions and object literals in a default value are one parameter (#148)', () => {
    expect(docProblems('tests/fixtures/documented-sample.ts')).toEqual([]);
  });
  it('the checker itself notices a missing comment, a missing @param and a missing @returns', () => {
    const bad = docProblems('tests/fixtures/undocumented-sample.ts');
    expect(bad.join('\n')).toMatch(/Sample has no doc comment/);
    expect(bad.join('\n')).toMatch(/@param amount is missing/);
    expect(bad.join('\n')).toMatch(/@returns is missing/);
    expect(bad.join('\n')).toMatch(/does not declare its return type/);
    expect(bad.join('\n')).toMatch(/wrap\(\): @param fn is missing/);                 // #148 (Frenchie): a generic method is checked too
    expect(bad.join('\n')).toMatch(/wrap\(\): @returns is missing/);
  });
});
