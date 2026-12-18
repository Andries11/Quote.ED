// Requirement under test: ticket "Add shared agent skills to the repo (.claude/skills)" and docs/AGENT-SKILLS.md.
//   K1  Every folder in .claude/skills has a SKILL.md whose front-matter `name` equals the folder name and has a description.
//   K2  The seven agreed skills are all present, and docs/AGENT-SKILLS.md lists each one.
//   K3  No skill folder holds a script (.sh .py .mjs .js .ts .ps1): skills are instructions only, per docs/AGENT-SKILLS.md.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = '.claude/skills';
const AGREED = ['surgical-patch', 'migration', 'safe-refactor', 'investigate-first', 'lean-build', 'verify-and-stop', 'code-review-two-axis'];
const folders = readdirSync(ROOT).filter((n) => statSync(join(ROOT, n)).isDirectory());

/** Every file path under a folder, recursively. @param dir folder to walk @returns relative file paths */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
}

describe('K1 every skill is well-formed', () => {
  it.each(folders)('%s has SKILL.md with a matching name and a description', (folder) => {
    const file = join(ROOT, folder, 'SKILL.md');
    expect(existsSync(file)).toBe(true);
    const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    expect(head).not.toBeNull();
    expect(head![1]).toMatch(new RegExp(`^name: ${folder}$`, 'm'));
    expect(head![1]).toMatch(/^description: \S/m);
  });
});

describe('K2 the agreed skills are present and documented', () => {
  const doc = readFileSync('docs/AGENT-SKILLS.md', 'utf8');
  it.each(AGREED)('%s exists and is listed', (name) => {
    expect(folders).toContain(name);
    expect(doc).toContain(`\`${name}\``);
  });
});

describe('K3 skills hold instructions only, no scripts', () => {
  it('has no script files', () => {
    const scripts = folders.flatMap((f) => files(join(ROOT, f))).filter((f) => /\.(sh|py|mjs|js|ts|ps1|bat|cmd)$/i.test(f));
    expect(scripts).toEqual([]);
  });
});
