// Ticket #160 (and the owner's "no more bloat" rule): the tests that start real git/bash/npm processes are slow and, run next to the fast tests on the Windows runner,
// starve them (the flaky restoreSafety timeouts). They live in their own pool, listed in tests/heavy-tests.json, and run after the fast tests with limited concurrency.
// Requirements:
//   P1 Every test file that starts processes (imports node:child_process or the release-script helpers) is either listed as heavy or on the short, reasoned LIGHT list below,
//      so a new heavy test cannot silently join the fast pool.
//   P2 Every heavy entry exists, and none is listed twice.
//   P3 `npm test` runs the pools through scripts/run-tests.mjs, with no test skipped by the runner and no timeout raised, except the one the owner
//      approved for the database-file pool (P5).
//   P4 The heavy pool is limited to at most 2 workers at a time.
//   P5 Ticket #311: the tests that create and migrate real database files (migration harness, fileApp, backups and restores, a Database on a file) timed out
//      at 5 s on some Windows runners. Every such file is listed in tests/db-file-tests.json and runs in its own pool after the fast tests, with every worker,
//      and ONLY that pool gets 30 s per test instead of 5 s (owner decision in the chat, 17 Dec 2026: "Approve the 30 second timeout for the db-file
//      tests"). Nothing is skipped.
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
/** The one owner-approved longer limit (P5): the database-file pool, every worker, 30 s per test. */
const APPROVED_DB_RUN = "run([...dbFiles, '--testTimeout', '30000'])";
const heavy: string[] = JSON.parse(read('tests/heavy-tests.json'));
/** What marks a test that creates and migrates real database files (#311). */
const DB_FILE = /migrationHarness|fileApp\(|restoreBackup\(|validateBackup\(|createBackup\(|new Database\([^':]/;
/** Files that import a process helper but start at most one cheap process (or none), each with the reason. */
const LIGHT: Record<string, string> = {
  'tests/noGeneratedFiles.test.ts': 'one `git ls-files` call',
  'tests/releaseScriptFiles.test.ts': 'only reads files; it imports the helper file for its readText function',
};

describe('test pools (#160)', () => {
  it('P1 every test that starts processes is heavy or knowingly light', () => {
    const spawners = readdirSync('tests').filter(f => f.endsWith('.test.ts')).map(f => `tests/${f}`)
      .filter(f => f !== 'tests/testPools.test.ts' && /node:child_process|releaseFlowHelpers/.test(read(f)));   // not this file: its own patterns would match
    expect(spawners.length).toBeGreaterThan(5);
    const unlisted = spawners.filter(f => !heavy.includes(f) && !(f in LIGHT));
    expect(unlisted, 'add these to tests/heavy-tests.json (or give a reason in LIGHT)').toEqual([]);
  });
  it('P2 entries exist and are unique', () => {
    for (const f of heavy) expect(existsSync(f), f).toBe(true);
    expect(new Set(heavy).size).toBe(heavy.length);
    for (const f of Object.keys(LIGHT)) { expect(existsSync(f), f).toBe(true); expect(heavy).not.toContain(f); }
  });
  it('P3 npm test runs the pools and loosens nothing beyond the approved database-file limit', () => {
    const pkg = JSON.parse(read('package.json')); const runner = read('scripts/run-tests.mjs');
    expect(pkg.scripts.test).toBe('node scripts/run-tests.mjs');
    expect(runner).toMatch(/heavy-tests\.json/);
    expect(runner.replace(APPROVED_DB_RUN, '')).not.toMatch(/testTimeout|--bail|\.skip|--passWithNoTests|--exclude-failed/);
    expect(runner.match(/vitest\.mjs/g)!.length).toBeGreaterThanOrEqual(1);
  });
  it('P4 the heavy pool runs with at most 2 workers', () => {
    expect(read('scripts/run-tests.mjs')).toMatch(/--maxWorkers['"]?,?\s*['"]?=?2/);
  });
  it('P5 every test that creates real database files runs in its own pool, with every worker and 30 s per test (#311, owner decision)', () => {
    const dbFiles: string[] = existsSync('tests/db-file-tests.json') ? JSON.parse(read('tests/db-file-tests.json')) : [];
    const creators = readdirSync('tests').filter(f => f.endsWith('.test.ts')).map(f => `tests/${f}`)
      .filter(f => f !== 'tests/testPools.test.ts' && !heavy.includes(f) && DB_FILE.test(read(f)));
    expect(creators.length).toBeGreaterThan(10);
    expect(creators.filter(f => !dbFiles.includes(f)), 'add these to tests/db-file-tests.json').toEqual([]);
    for (const f of dbFiles) { expect(existsSync(f), f).toBe(true); expect(heavy).not.toContain(f); }
    expect(new Set(dbFiles).size).toBe(dbFiles.length);
    const runner = read('scripts/run-tests.mjs');
    expect(runner).toMatch(/db-file-tests\.json/);
    expect(runner).toContain("[...heavy, ...dbFiles].flatMap(f => ['--exclude', f])");   // the fast pool leaves them out
    expect(runner).toContain(APPROVED_DB_RUN);
    expect(runner.split('--testTimeout').length - 1, 'one longer limit in the whole runner, for this pool only').toBe(1);
  });
});
