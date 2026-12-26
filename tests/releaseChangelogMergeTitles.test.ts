// Ticket #487: prepare-release.sh dropped every change whose title starts with "Merge ", so the real feature "Merge duplicate customers ..."
// (PR #484) vanished from the v0.8.0 release notes. Requirement: leave out only titles that git itself writes for a merge
// ("Merge branch", "Merge pull request", "Merge remote-tracking branch"); a feature that starts with the word Merge is listed.
//   M1 "Merge duplicate customers that share the same cell and email" is in the changelog
//   M2 titles written by git for merges are still left out
import { describe, expect, it, vi } from 'vitest';
import { commitFile, git, makeRepo, script, show } from './releaseFlowHelpers';

vi.setConfig({ testTimeout: 120_000 });   // same reason as tests/releasePrepare.test.ts: each case starts many git processes

describe('release notes keep features whose title starts with "Merge" (#487)', () => {
  it('M1/M2: a real "Merge duplicate customers" change is listed; git merge titles are not', () => {
    const { w } = makeRepo();
    commitFile(w, 'a.txt', 'one\n', 'feat: one');
    commitFile(w, 'b.txt', 'two\n', 'Merge duplicate customers that share the same cell and email');
    commitFile(w, 'c.txt', 'three\n', "Merge branch 'x' into dev");
    commitFile(w, 'd.txt', 'four\n', 'Merge pull request #9 from someone/branch');
    commitFile(w, 'e.txt', 'five\n', "Merge remote-tracking branch 'origin/dev'");
    const r = script(w, 'prepare-release.sh', ['0.2.0', '14']);
    expect(r.ok, r.out).toBe(true);
    const log = show(w, 'origin/14-release-v0.2.0', 'CHANGELOG.md');
    expect(log).toContain('- Merge duplicate customers that share the same cell and email\n');
    expect(log).toContain('- feat: one\n');
    expect(log).not.toMatch(/Merge branch|Merge pull request|Merge remote-tracking/);
    expect(git(w, 'status', '--porcelain')).toBe('');
  });
});
