// Ticket #302: importing from a test file makes vitest run that file's whole suite again inside the importing file.
//   T1  no test file imports from another test file; shared test code lives in a plain helper module (for example tests/docCommentChecker.ts)
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Every .test.ts file under tests/, with its path. */
const testFiles = (dir = 'tests'): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? testFiles(join(dir, e.name)) : e.name.endsWith('.test.ts') ? [join(dir, e.name)] : []));

describe('test files stay independent (#302)', () => {
  it('T1: no test file imports another test file', () => {
    const offenders = testFiles().filter(f => /from\s+['"][^'"]*\.test(?:\.ts)?['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
