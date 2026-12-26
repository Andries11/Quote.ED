// prepare-release.sh prints the "Closes #N" lines for the release PR body (ticket #323). Requirements (#323, owner chose the suggested fix):
//   C1 The script collects the "Closes #N" lines of every commit since the last release (master's .release-base) and prints them, one per
//      line, each ticket once, so the release PR body can carry them and merging into master (the default branch) closes the shipped tickets.
//   C2 Tickets of commits already released (before .release-base) are not listed again.
//   C3 Tickets named in EXCLUDE_TICKETS (known unfinished, e.g. "264,315") are left out.
//   C4 The release's own ticket is not repeated (the PR body already says "Closes #<release ticket>").
//   C5 The script still pushes only the release branch, and with no "Closes" lines it says so instead of printing an empty list.
import { describe, expect, it, vi } from 'vitest';
import { commitFile, makeRepo, remoteTip, run, script, squashMerge } from './releaseFlowHelpers';

// OWNER-APPROVED EXCEPTION to the "do not raise timeouts" testing rule (PR #22, option 1), as in the other release-script test files.
vi.setConfig({ testTimeout: 120_000 });

/** The "Closes #N" lines in a script's output, in order. */
const closesLines = (out: string) => out.split('\n').filter(l => /^Closes #\d+$/.test(l.trim())).map(l => l.trim());

describe('prepare-release.sh lists the tickets a release ships (#323)', () => {
  it('C1 prints each ticket closed by a commit since the last release, once, in number order', () => {
    const { w } = makeRepo();
    commitFile(w, 'a.txt', 'a\n', 'feat: a (#12)\n\nWhat it does.\n\nCloses #12');
    commitFile(w, 'b.txt', 'b\n', 'fix: b\n\nCloses #7\nCloses #12');                 // 12 appears twice: listed once
    commitFile(w, 'c.txt', 'c\n', 'fix: c with no ticket line');
    const r = script(w, 'prepare-release.sh', ['0.2.0', '30']);
    expect(r.ok, r.out).toBe(true);
    expect(closesLines(r.out)).toEqual(['Closes #7', 'Closes #12']);
  });

  it('C2 tickets of an earlier release are not listed again', () => {
    const { w } = makeRepo();
    commitFile(w, 'a.txt', 'a\n', 'feat: a\n\nCloses #5');
    expect(script(w, 'prepare-release.sh', ['0.2.0', '30']).ok).toBe(true); squashMerge(w, '30-release-v0.2.0', '0.2.0');
    commitFile(w, 'b.txt', 'b\n', 'feat: b\n\nCloses #6');
    const r = script(w, 'prepare-release.sh', ['0.3.0', '31']);
    expect(r.ok, r.out).toBe(true);
    expect(closesLines(r.out)).toEqual(['Closes #6']);
  });

  it('C3 EXCLUDE_TICKETS leaves out the unfinished tickets', () => {
    const { w } = makeRepo();
    commitFile(w, 'a.txt', 'a\n', 'feat: a\n\nCloses #264'); commitFile(w, 'b.txt', 'b\n', 'feat: b\n\nCloses #265'); commitFile(w, 'c.txt', 'c\n', 'feat: c\n\nCloses #315');
    let out = '';
    try { out = run(w, 'bash', ['scripts/prepare-release.sh', '0.2.0', '30'], { EXCLUDE_TICKETS: '264,315' }); } catch (e) { throw new Error(String((e as { stderr?: string }).stderr)); }
    expect(closesLines(out)).toEqual(['Closes #265']);
  });

  it('C4 the release ticket itself is not repeated', () => {
    const { w } = makeRepo();
    commitFile(w, 'a.txt', 'a\n', 'feat: a\n\nCloses #8\nCloses #30');
    const r = script(w, 'prepare-release.sh', ['0.2.0', '30']);
    expect(closesLines(r.out)).toEqual(['Closes #8']);
  });

  it('C5 with no Closes lines it says so, and still pushes only the release branch', () => {
    const { w } = makeRepo();
    commitFile(w, 'a.txt', 'a\n', 'feat: a');
    const before = { dev: remoteTip(w, 'dev'), master: remoteTip(w, 'master') };
    const r = script(w, 'prepare-release.sh', ['0.2.0', '30']);
    expect(r.ok, r.out).toBe(true);
    expect(closesLines(r.out)).toEqual([]);
    expect(r.out).toMatch(/no "Closes #N" lines/i);
    expect(remoteTip(w, 'dev')).toBe(before.dev); expect(remoteTip(w, 'master')).toBe(before.master);
    expect(remoteTip(w, '30-release-v0.2.0')).toMatch(/^[0-9a-f]{40}$/);
  });
});
