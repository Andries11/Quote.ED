// Ticket #165, owner: "start checking for bloating ... I don't want more bloatware added". Requirements:
//   B1 The production dependencies are EXACTLY the ones listed, with a reason, in docs/bloat-budgets.json. A new one fails the build until the owner approves it there.
//   B2 The application source (src/) stays within its size budget.
//   B3 The size check functions work: a dependency list that differs fails and names the difference; an installer over its budget fails; one under passes; a missing
//      installer is "unverified", never ok.
//   B4 CI checks the real installer size on every pull request (the package job runs the check right after the build).
//   B5 The budgets file has every key the checks and the Diagnostics screen need, and the rule is written down (docs/DECISIONS.md, CLAUDE.md).
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDependencies, checkInstaller, checkSourceSize, lfBytes } from '../scripts/check-sizes.mjs';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const budgets = JSON.parse(read('docs/bloat-budgets.json'));
const pkg = JSON.parse(read('package.json'));

describe('size budgets (#165)', () => {
  it('B1 production dependencies are exactly the approved ones', () => {
    expect(checkDependencies(pkg, budgets)).toEqual([]);
    for (const [name, reason] of Object.entries(budgets.productionDependencies)) expect(String(reason).length, `${name} needs a reason`).toBeGreaterThan(10);
  });
  it('B2 src/ is within its budget', () => {
    expect(checkSourceSize('src', budgets.srcKB)).toEqual([]);
  });
  it('B6 a file counts the same with CRLF or LF line endings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lf-'));
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n'); writeFileSync(join(dir, 'b.txt'), 'one\r\ntwo\r\nthree\r\n');
    expect(lfBytes(join(dir, 'a.txt'))).toBe(14);                                    // 3+1 + 3+1 + 5+1, worked out by hand
    expect(lfBytes(join(dir, 'b.txt'))).toBe(14);
  });
  it('B3 the checks fail when they should', () => {
    expect(checkDependencies({ dependencies: { ...pkg.dependencies, 'left-pad': '1.0.0' } }, budgets).join('\n')).toMatch(/left-pad.*not approved/);
    expect(checkDependencies({ dependencies: { pdfkit: '1' } }, budgets).join('\n')).toMatch(/better-sqlite3.*no longer/);
    expect(checkSourceSize('src', 1)[0]).toMatch(/over the budget/);
    const dir = mkdtempSync(join(tmpdir(), 'inst-')); mkdirSync(dir, { recursive: true });
    expect(checkInstaller(dir, 140)[0]).toMatch(/unverified/i);                       // no installer there
    writeFileSync(join(dir, 'Quote.ED-Setup-9.9.9.exe'), Buffer.alloc(2 * 1024 * 1024));
    expect(checkInstaller(dir, 140)).toEqual([]);                                     // 2 MB, under 140
    expect(checkInstaller(dir, 1)[0]).toMatch(/over the budget/);                     // 2 MB, over 1
  });
  it('B4 CI runs the installer size check in the package job', () => {
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toMatch(/package:[\s\S]*?npm run dist[\s\S]*?node scripts\/check-sizes\.mjs --installer release/);
  });
  it('B5 the budgets file is complete and the rule is written down', () => {
    for (const k of ['installerMB', 'srcKB']) expect(typeof budgets[k], k).toBe('number');
    for (const k of ['logFilesMaxMB', 'warnDatabaseMB', 'warnLogsMB', 'warnBackupsMB']) expect(typeof budgets.runtime[k], k).toBe('number');
    expect(read('docs/DECISIONS.md')).toMatch(/Size budgets \(ticket #165/);
    expect(read('CLAUDE.md')).toMatch(/docs\/bloat-budgets\.json/);
    expect(read('CLAUDE.md').split('\n').length).toBeLessThanOrEqual(200);
  });
});
