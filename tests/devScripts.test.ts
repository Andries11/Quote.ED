import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

// Ticket #62: helper scripts for repeated steps. The rules they must keep come from CLAUDE.md (owner's standing rules):
// REST API only (gh issue create is blocked), PRs target dev, never push/merge to master/main/dev, never force-push, no merge script.
const SCRIPTS = ['new-ticket', 'open-pr', 'pr-status', 'sync-branch', 'check-all', 'sync-after-release', 'check-authors', 'review-branch'];
const read = (n: string) => readFileSync(`scripts/dev/${n}.sh`, 'utf8').replace(/\r\n/g, '\n');
const code = (n: string) => read(n).split('\n').filter(l => !/^\s*#/.test(l)).join('\n'); // comments may mention forbidden commands

describe('dev helper scripts (#62)', () => {
  it.each(SCRIPTS)('%s.sh exists and starts with a bash shebang and strict mode', n => {
    expect(existsSync(`scripts/dev/${n}.sh`)).toBe(true);
    expect(read(n).startsWith('#!/usr/bin/env bash\n')).toBe(true);
    expect(read(n)).toMatch(/^set -euo pipefail$/m);
  });

  it.each(SCRIPTS)('%s.sh never uses the blocked or forbidden commands', n => {
    const c = code(n);
    expect(c).not.toMatch(/gh issue create|gh pr create|gh pr merge/);        // GraphQL is blocked; assistants never merge
    expect(c).not.toMatch(/--force|push\s+-f|--force-with-lease/);             // never force-push
    expect(c).not.toMatch(/git push[^\n]*\b(master|main|dev)\b/);              // never push to a protected branch by name
    expect(c).not.toMatch(/\/merge\b|-X PUT[^\n]*merge/);                     // no merge API call
    expect(c).not.toMatch(/git (reset --hard|tag|branch -[dD])/);              // no history rewriting, no tags, no branch deletion
  });

  it('there is no merge script', () => {
    expect(existsSync('scripts/dev/merge-pr.sh')).toBe(false);
  });

  it('new-ticket.sh creates the issue through the REST API with exactly one owner label (claude or user)', () => {
    const c = code('new-ticket');
    expect(c).toMatch(/gh api repos\/Andries11\/Quote\.ED\/issues/);
    expect(c).toMatch(/labels\[\]/);
    expect(c).toMatch(/claude\|user/);
  });

  it('open-pr.sh refuses master/main/dev as the source branch, targets base dev, and hands the ticket to the owner', () => {
    const c = code('open-pr');
    expect(c).toMatch(/master\|main\|dev/);                                   // the branch guard
    expect(c).toMatch(/base=dev/);
    expect(c).toMatch(/Closes #/);
    expect(c).toMatch(/labels\/claude/);                                      // removes claude ...
    expect(c).toMatch(/labels\[\]=user/);                                     // ... and adds user
    expect(c).toMatch(/git push -u origin "?\$branch"?/);
  });

  it('sync-branch.sh merges origin/dev INTO the branch (never the other way) and refuses to run on master/main/dev', () => {
    const c = code('sync-branch');
    expect(c).toMatch(/git merge --no-edit origin\/dev/);
    expect(c).toMatch(/master\|main\|dev/);
  });

  it('docs/DEV-SCRIPTS.md documents every script and CLAUDE.md points to it in one line', () => {
    const doc = readFileSync('docs/DEV-SCRIPTS.md', 'utf8');
    for (const n of SCRIPTS) expect(doc).toContain(`scripts/dev/${n}.sh`);
    const claude = readFileSync('CLAUDE.md', 'utf8');
    expect(claude).toContain('docs/DEV-SCRIPTS.md');
    expect(claude.split('\n').length).toBeLessThanOrEqual(200);
  });
});
