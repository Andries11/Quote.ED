// Runs the unit tests in three pools: the fast tests first, with every worker; then the tests that create and migrate real database files (ticket #311),
// with every worker and 30 s per test instead of 5 s (owner decision, 17 Dec 2026: on the Windows runner they crossed 5 s when the runner stalled); then
// the heavy tests that start real git/bash/npm processes (ticket #160), at most two at a time, so they never starve the others. Nothing is skipped, and no
// other pool gets a longer limit.
// Usage: node scripts/run-tests.mjs [fast|db|heavy|all]      (default: all; extra arguments after the pool name go to vitest)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const heavy = JSON.parse(readFileSync('tests/heavy-tests.json', 'utf8'));
const dbFiles = JSON.parse(readFileSync('tests/db-file-tests.json', 'utf8'));
const POOLS = ['fast', 'db', 'heavy', 'all'];
const which = POOLS.includes(process.argv[2]) ? process.argv[2] : 'all';
const extra = POOLS.includes(process.argv[2]) ? process.argv.slice(3) : process.argv.slice(2);
const vitest = resolve('node_modules/vitest/vitest.mjs');
const run = args => spawnSync(process.execPath, [vitest, 'run', ...args, ...extra], { stdio: 'inherit' }).status ?? 1;

// Every pool always runs, even when an earlier one fails, so one run shows every failure.
let status = 0;
if (which === 'all' || which === 'fast') { console.log('\n== Fast tests =='); status = Math.max(status, run([...heavy, ...dbFiles].flatMap(f => ['--exclude', f]))); }
if (which === 'all' || which === 'db') { console.log('\n== Database-file tests (30 s per test) =='); status = Math.max(status, run([...dbFiles, '--testTimeout', '30000'])); }
if (which === 'all' || which === 'heavy') { console.log('\n== Heavy script tests (at most 2 at a time) =='); status = Math.max(status, run([...heavy, '--maxWorkers', '2'])); }
process.exit(status);
