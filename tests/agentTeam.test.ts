// Requirement under test: ticket #491 "Add agent team workflow" and docs/AGENT-TEAM.md.
//   T1  The six role agents exist in .claude/agents, each with front-matter name = file name, a description, and a tools line.
//   T2  Agents hold instructions only (no scripts) and each states that it never merges or pushes (CLAUDE.md rule).
//   T4  (#499) Only senior-dev may edit code; the BA may close tickets on evidence; the order is Architect, BA, Dev, Tester, BA.
//   T3  The team-workflow skill exists, names every role, and docs/AGENT-TEAM.md lists each role.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = '.claude/agents';
const ROLES = ['business-analyst', 'architect', 'senior-tester', 'senior-dev', 'security-dev', 'devops', 'principal-dev'];

describe('T1 role agents are well-formed', () => {
  it.each(ROLES)('%s has matching name, description and tools', (role) => {
    const file = join(DIR, `${role}.md`);
    expect(existsSync(file)).toBe(true);
    const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    expect(head).not.toBeNull();
    expect(head![1]).toMatch(new RegExp(`^name: ${role}$`, 'm'));
    expect(head![1]).toMatch(/^description: \S/m);
    expect(head![1]).toMatch(/^tools: \S/m);
  });
  it('has no extra agents beyond the agreed roles', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.md')).sort()).toEqual([...ROLES].map((r) => `${r}.md`).sort());
  });
});

describe('T2 agents are instructions only and never merge or push', () => {
  it('has no script files', () => {
    expect(readdirSync(DIR).filter((f) => !f.endsWith('.md'))).toEqual([]);
  });
  it.each(ROLES)('%s forbids pushing and merging', (role) => {
    expect(readFileSync(join(DIR, `${role}.md`), 'utf8')).toMatch(/Never push, merge/);
  });
});

describe('T3 workflow skill and doc cover every role', () => {
  const skill = readFileSync('.claude/skills/team-workflow/SKILL.md', 'utf8');
  const doc = readFileSync('docs/AGENT-TEAM.md', 'utf8');
  it.each(ROLES)('%s is named in the skill and the doc', (role) => {
    expect(skill).toContain(role);
    expect(doc).toContain(`${role}.md`);
  });
  it.each(['PM', 'BA', 'Architect', 'Principal Dev', 'Snr. Tester', 'Snr. Dev', 'Security', 'DevOps'])('names the role %s (owner: titles start with the role)', (tag) => {
    expect(skill).toContain(tag);
    expect(doc).toContain(tag);
  });
  it('uses the format "Role - work"', () => {
    expect(skill).toContain('Snr. Dev - ');
    expect(doc).toContain('Snr. Dev - ');
  });
  it('states that the PM never merges', () => {
    expect(skill).toMatch(/You never merge/);
  });
});

describe('T4 handoff order and who may edit (ticket #499, owner decision 26 Dec 2026)', () => {
  const skill = readFileSync('.claude/skills/team-workflow/SKILL.md', 'utf8');
  const tools = (role: string) => /^tools: (.*)$/m.exec(readFileSync(join(DIR, `${role}.md`), 'utf8'))![1];
  it('only senior-dev has Edit or Write tools', () => {
    for (const r of ROLES) {
      const canEdit = /\b(Edit|Write)\b/.test(tools(r));
      expect(canEdit, r).toBe(r === 'senior-dev');
    }
  });
  it('states the order Architect, BA, principal-dev assigns (owner, 26 Dec 2026), dev, tester, BA closes, PM reports', () => {
    expect(skill).toMatch(/Architect designs -> BA writes tickets -> principal-dev assigns -> senior-dev builds[\s\S]*-> senior-tester verifies -> BA reviews the test evidence and closes the ticket/);
  });
  it('lets the BA close tickets and senior-dev open PRs', () => {
    expect(readFileSync(join(DIR, 'business-analyst.md'), 'utf8')).toContain('state=closed');
    expect(readFileSync(join(DIR, 'senior-dev.md'), 'utf8')).toContain('open-pr.sh');
  });
  it('documents the closing-rule exception in CLAUDE.md', () => {
    expect(readFileSync('CLAUDE.md', 'utf8')).toContain('BA role may close a ticket');
  });
  it('DevOps runs releases but never merges the release PR (ticket #503)', () => {
    const ops = readFileSync(join(DIR, 'devops.md'), 'utf8');
    expect(ops).toContain('prepare-release.sh');
    expect(ops).toContain('You never merge it');
    expect(ops).toContain('except creating and merging PRs');
    expect(readFileSync(join(DIR, 'principal-dev.md'), 'utf8')).toContain('opens the release PR');
    expect(tools('devops')).not.toMatch(/\b(Edit|Write)\b/);
  });
});
