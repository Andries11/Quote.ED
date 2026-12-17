// Ticket #281. Requirement: every method in QuoteService has its own doc comment (CLAUDE.md "Comments" rule); prepare() lost its comment to a stacked one.
import { describe, it, expect } from 'vitest';
import { docProblems } from './docCommentChecker';

describe('281 QuoteService doc comments', () => {
  it('prepare() and customerDefaultMethod() each have a doc comment', () => {
    const p = docProblems('src/services/QuoteService.ts');
    expect(p.filter(x => /(prepare|customerDefaultMethod)\(\) has no doc comment/.test(x))).toEqual([]);   // only the missing-comment case; explicit return types for the whole file are not part of this ticket
  });
});
