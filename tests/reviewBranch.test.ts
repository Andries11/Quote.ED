// Ticket #324: scripts/dev/review-branch.sh. Requirements (#324, owner chose the suggested fix):
//   V1 It builds a branch cut from master whose contents are dev's, as ONE commit, and pushes only that branch (dev and master untouched, no tags).
//   V2 After a squashed release, the branch differs from master ONLY by what dev gained since; its merge base with master is master's tip, so a PR
//      shows just the next release's changes, not everything since the MVP.
//   V3 Run again after dev moved, it REFRESHES: one more commit on top of the pushed branch (a fast-forward, no force), contents = dev's new contents.
//   V4 If dev has not changed it says so and adds no commit.
//   V5 If master moved since (a release merged) it refuses and pushes nothing.
//   V6 Bad input and a dirty tree are refused.
import { describe, expect, it, vi } from 'vitest';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { commitFile, git, makeRepo, remoteRefs, remoteTip, run, show, squashMerge } from './releaseFlowHelpers';

// OWNER-APPROVED EXCEPTION to the "do not raise timeouts" testing rule (PR #22, option 1), as in the other release-script test files.
vi.setConfig({ testTimeout: 120_000 });

/** A fake GitHub plus clone, with the script copied into it. */
function repo() {
  const r = makeRepo();
  mkdirSync(join(r.w, 'scripts', 'dev'), { recursive: true });
  copyFileSync(resolve('scripts/dev/review-branch.sh'), join(r.w, 'scripts', 'dev', 'review-branch.sh'));
  git(r.w, 'add', '-A'); git(r.w, 'commit', '-q', '-m', 'chore: add script'); git(r.w, 'push', '-q', 'origin', 'dev');
  return r;
}
const review = (w: string, ...args: string[]) => {
  try { return { ok: true, out: run(w, 'bash', ['scripts/dev/review-branch.sh', ...args]) }; }
  catch (e) { const x = e as { stdout?: string; stderr?: string }; return { ok: false, out: `${x.stdout ?? ''}${x.stderr ?? ''}` }; }
};
/** Files whose contents differ between two remote branches. */
const differ = (w: string, a: string, b: string) => git(w, 'diff', '--name-only', `origin/${a}`, `origin/${b}`).split('\n').filter(Boolean);

describe('review-branch.sh (#324)', () => {
  it('V1 one commit on top of master with dev contents; only that branch is pushed', () => {
    const { w } = repo();
    commitFile(w, 'a.txt', 'one\n', 'feat: one');
    const before = { dev: remoteTip(w, 'dev'), master: remoteTip(w, 'master'), refs: remoteRefs(w) };
    const r = review(w, '40'); expect(r.ok, r.out).toBe(true);
    git(w, 'fetch', '-q', 'origin');
    expect(remoteTip(w, 'dev')).toBe(before.dev); expect(remoteTip(w, 'master')).toBe(before.master);
    expect(git(w, 'rev-list', '--count', 'origin/master..origin/40-review-dev-vs-master')).toBe('1');
    expect(git(w, 'rev-parse', 'origin/40-review-dev-vs-master~1')).toBe(before.master);
    expect(git(w, 'rev-parse', 'origin/40-review-dev-vs-master^{tree}')).toBe(git(w, 'rev-parse', 'origin/dev^{tree}'));
    expect(remoteRefs(w).split('\n').length).toBe(before.refs.split('\n').length + 1);      // exactly one new ref, and it is not a tag
    expect(git(w, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('dev'); expect(git(w, 'status', '--porcelain')).toBe('');
  });

  /** What a release does to master: ONE squashed commit holding dev's contents (history unrelated to dev's). */
  const release = (w: string) => {
    git(w, 'checkout', '-q', 'master'); git(w, 'pull', '-q', '--ff-only', 'origin', 'master');
    git(w, 'read-tree', '-u', '--reset', 'origin/dev'); git(w, 'commit', '-q', '-m', 'Release (squashed)'); git(w, 'push', '-q', 'origin', 'master');
    git(w, 'checkout', '-q', 'dev'); git(w, 'fetch', '-q', 'origin');
  };

  it('V2 after a squashed release the branch differs from master only by what dev gained since, and its merge base is master', () => {
    const { w } = repo();
    commitFile(w, 'a.txt', 'one\n', 'feat: one'); release(w);
    commitFile(w, 'b.txt', 'two\n', 'feat: two');
    const r = review(w, '40'); expect(r.ok, r.out).toBe(true);
    git(w, 'fetch', '-q', 'origin');
    expect(differ(w, 'master', '40-review-dev-vs-master')).toEqual(['b.txt']);
    expect(git(w, 'merge-base', 'origin/master', 'origin/40-review-dev-vs-master')).toBe(remoteTip(w, 'master'));
  });

  it('V3 run again after dev moved: one more commit on the pushed branch (fast-forward), contents = dev\'s new contents', () => {
    const { w } = repo();
    commitFile(w, 'a.txt', 'one\n', 'feat: one'); expect(review(w, '40').ok).toBe(true);
    git(w, 'fetch', '-q', 'origin'); const first = remoteTip(w, '40-review-dev-vs-master');
    commitFile(w, 'b.txt', 'two\n', 'feat: two');
    const r = review(w, '40'); expect(r.ok, r.out).toBe(true);
    git(w, 'fetch', '-q', 'origin');
    expect(git(w, 'merge-base', '--is-ancestor', first, 'origin/40-review-dev-vs-master') || 'ok').toBe('ok');   // the old tip is still in the history
    expect(git(w, 'rev-list', '--count', 'origin/master..origin/40-review-dev-vs-master')).toBe('2');
    expect(git(w, 'rev-parse', 'origin/40-review-dev-vs-master^{tree}')).toBe(git(w, 'rev-parse', 'origin/dev^{tree}'));
    expect(show(w, 'origin/40-review-dev-vs-master', 'b.txt')).toBe('two\n');
  });

  it('V4 when dev has not changed it says so and adds no commit', () => {
    const { w } = repo();
    commitFile(w, 'a.txt', 'one\n', 'feat: one'); expect(review(w, '40').ok).toBe(true);
    git(w, 'fetch', '-q', 'origin'); const tip = remoteTip(w, '40-review-dev-vs-master');
    const r = review(w, '40'); expect(r.ok, r.out).toBe(true);
    expect(r.out).toMatch(/Nothing to update/);
    expect(remoteTip(w, '40-review-dev-vs-master')).toBe(tip);
  });

  it('V5 if master moved since (a release merged) it refuses and pushes nothing', () => {
    const { w } = repo();
    commitFile(w, 'a.txt', 'one\n', 'feat: one'); expect(review(w, '40').ok).toBe(true);
    release(w); commitFile(w, 'b.txt', 'two\n', 'feat: two');
    git(w, 'fetch', '-q', 'origin'); const before = remoteRefs(w);
    const r = review(w, '40');
    expect(r.ok).toBe(false); expect(r.out).toMatch(/master has moved/);
    expect(remoteRefs(w)).toBe(before);
    expect(git(w, 'status', '--porcelain')).toBe('');
  });

  it('V6 refuses a missing ticket number and a dirty working tree', () => {
    const { w } = repo();
    expect(review(w).ok).toBe(false);
    expect(review(w, 'abc').ok).toBe(false);
    writeFileSync(join(w, 'dirty.txt'), 'x\n');
    const r = review(w, '40'); expect(r.ok).toBe(false); expect(r.out).toMatch(/not clean/);
  });
});
