// Ticket #270: the finish-date rule existed twice (src/domain and src/ui/js/core), kept in step only by a parity test (promisedDate W2). A later change
// to the month or week rules in one copy would give different dates on the Job cards and in the main program. Requirement: ONE source file, used
// by both builds, so the two can never differ.
//   F1 there is exactly one FinishDate source: src/domain/FinishDate.ts; the UI copy is gone
//   F2 the UI build compiles that file (tsconfig.ui.json) and the page loads the UI script from where that build puts it
//   F3 the Job cards screen imports the one rule
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('one finish-date source (#270)', () => {
  it('F1: only the domain file exists', () => {
    expect(existsSync('src/domain/FinishDate.ts')).toBe(true);
    expect(existsSync('src/ui/js/core/FinishDate.ts')).toBe(false);
  });
  it('F2: the UI build includes the domain file and index.html points at the built script', () => {
    const ui = JSON.parse(readFileSync('tsconfig.ui.json', 'utf8'));
    expect(ui.include).toContain('src/domain/FinishDate.ts');
    expect(ui.compilerOptions.rootDir).toBe('src');
    expect(readFileSync('src/ui/html/index.html', 'utf8')).toContain('src="ui/js/main.js"');
  });
  it('F3: the job card imports the domain rule', () => {
    expect(readFileSync('src/ui/js/views/job-cards/jobCard.ts', 'utf8')).toContain("from '../../../../domain/FinishDate.js'");
  });
});
