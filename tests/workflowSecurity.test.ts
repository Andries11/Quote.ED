// Requirements under test come from GitHub issue #9 "Pin GitHub Actions to immutable commit SHAs":
//   R1  Every third-party action is pinned to a full 40-character commit SHA, with the corresponding version in a comment.
//   R2  Dependabot (free, GitHub-native) proposes action version/SHA updates.
//   R3  Least-privilege workflow permissions; contents: write only where release/tag publishing needs it.
//   R5  (issue #150, owner decision 26 Dec 2026: "go for it") The installer build only READS and keeps no token (persist-credentials: false);
//       a separate small `publish` job is the only one that can write, and it runs none of the project's code. R3's old rule that release.yml
//       and installer.yml have top-level `contents: write` is changed on purpose to this.
//   (R4 "CI and tagged release builds still pass after pinning" is verified by running the workflows, not by a unit test.)
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = '.github/workflows';
/** Reads a file with LF line endings. Git on Windows checks files out with CRLF, and `.` in a regex does not match `\r`. */
const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const workflows = readdirSync(DIR).filter(f => f.endsWith('.yml')).map(f => ({ file: f, text: read(join(DIR, f)) }));

/** `uses:` lines: returns [reference, trailing comment]. */
const usesLines = (text: string): { ref: string; comment: string; line: string }[] =>
  text.split('\n').flatMap(line => {
    const m = /^\s*(?:-\s*)?uses:\s*(\S+)\s*(#.*)?$/.exec(line);
    return m ? [{ ref: m[1], comment: (m[2] ?? '').trim(), line: line.trim() }] : [];
  });

/** Top-level `permissions:` block as { name: level }, or null if absent. */
const topPermissions = (text: string): Record<string, string> | null => {
  const m = /^permissions:\s*\n((?:[ \t]+\S.*\n?)+)/m.exec(text);
  if (!m) return null;
  return Object.fromEntries(m[1].split('\n').filter(l => l.trim()).map(l => { const [k, v] = l.trim().split(/:\s*/); return [k, v]; }));
};

describe('R1 third-party actions are pinned to full commit SHAs', () => {
  const all = workflows.flatMap(w => usesLines(w.text).map(u => ({ ...u, file: w.file })));
  const thirdParty = all.filter(u => !u.ref.startsWith('./'));

  it('finds the actions in use (sanity check that the parser works)', () => {
    expect(thirdParty.map(u => u.ref.split('@')[0])).toEqual(expect.arrayContaining(['actions/checkout', 'actions/setup-node', 'actions/upload-artifact', 'softprops/action-gh-release']));
  });
  it.each(thirdParty.map(u => [`${u.file}: ${u.ref}`, u] as const))('%s is pinned to a 40-hex SHA', (_n, u) => {
    expect(u.ref).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });
  it.each(thirdParty.map(u => [`${u.file}: ${u.ref}`, u] as const))('%s carries its version in a comment (e.g. # v7.0.1)', (_n, u) => {
    expect(u.comment).toMatch(/^#\s*v\d+\.\d+\.\d+\b/);
  });
  it('local reusable workflows (./...) are allowed unpinned: they are code in this repo', () => {
    expect(all.filter(u => u.ref.startsWith('./')).length).toBeGreaterThan(0);
  });
});

describe('R2 Dependabot proposes GitHub Actions updates', () => {
  const cfg = read('.github/dependabot.yml');
  it('has a github-actions ecosystem entry for the repository root, weekly', () => {
    expect(cfg).toMatch(/package-ecosystem:\s*github-actions[\s\S]*?directory:\s*\/[\s\S]*?interval:\s*weekly/);
  });
  it('targets dev, never master', () => { expect(cfg).not.toMatch(/target-branch:\s*master/); });
});

describe('R3 least-privilege permissions', () => {
  it.each(workflows.map(w => [w.file, w] as const))('%s declares explicit top-level permissions', (_n, w) => {
    expect(topPermissions(w.text), `${w.file} must declare permissions:`).not.toBeNull();
  });
  it('ci.yml (tests only) has read-only access: contents: read and nothing else', () => {
    expect(topPermissions(read(join(DIR, 'ci.yml')))).toEqual({ contents: 'read' });
  });
  it('rollback.yml may write contents (it pushes a branch) but nothing broader', () => {
    expect(topPermissions(read(join(DIR, 'rollback.yml')))).toEqual({ contents: 'write' });
  });
  it.each(['release.yml', 'installer.yml'])('R5 %s is read-only at the top; write access is given to one job only (#150)', file => {
    expect(topPermissions(read(join(DIR, file)))).toEqual({ contents: 'read' });
  });
  it('no workflow requests write access to anything except contents', () => {
    for (const w of workflows) {
      for (const [scope, level] of Object.entries(topPermissions(w.text) ?? {})) if (level === 'write') expect(scope, w.file).toBe('contents');
    }
  });
});

describe('R5 the release build is read-only and a small job publishes (#150)', () => {
  const inst = read(join(DIR, 'installer.yml')).split('\n').filter(l => !l.trim().startsWith('#')).join('\n');
  const rel = read(join(DIR, 'release.yml')).split('\n').filter(l => !l.trim().startsWith('#')).join('\n');
  const publish = inst.slice(inst.indexOf('\n  publish:'));
  const build = inst.slice(0, inst.indexOf('\n  publish:'));
  it('the build job checks out without keeping a token and uploads its files', () => {
    expect(build).toMatch(/persist-credentials: false/);
    expect(build).toMatch(/actions\/upload-artifact@[0-9a-f]{40}/);
    expect(build).not.toMatch(/contents: write/);
  });
  it('the publish job is the only job with write access, and runs no project code (no npm, no checkout)', () => {
    expect(inst.match(/contents: write/g)?.length).toBe(1);
    expect(publish).toMatch(/contents: write/);
    expect(publish).not.toMatch(/\bnpm\b|\bnpx\b|actions\/checkout|setup-node/);
    expect(publish).toMatch(/tag_name:/);
  });
  it('release.yml: the tag job only reads, keeps no token; only the installer call gets write', () => {
    expect(rel).toMatch(/persist-credentials: false/);
    expect(rel.match(/contents: write/g)?.length).toBe(1);
    expect(rel.slice(rel.indexOf('\n  installer:'))).toMatch(/contents: write/);
  });
});
