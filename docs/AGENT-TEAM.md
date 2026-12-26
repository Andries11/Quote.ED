# Agent team (ticket #491)

A lean set of AI roles for building a ticket, with the owner able to watch and comment in one thread. It builds on `CLAUDE.md` and `docs/AGENT-SKILLS.md`; it never overrides them. No script, hook or network call is involved.

**Shape (owner decision, 26 Dec 2026): one orchestrator.** The PM is the only role that talks to the owner. Every other role does its work and reports only to the PM; roles never message each other or the owner, they hand back one note and the PM routes it.

## Roles
| Role | Where defined | Can edit | Job |
|---|---|---|---|
| PM | `.claude/skills/team-workflow` (the main session) | git/GitHub through `scripts/dev/*` | tiers, order, handoffs, asks the owner, opens the PR |
| Business Analyst | `.claude/agents/business-analyst.md` | nothing | requirements in Given/When/Then |
| Architect | `.claude/agents/architect.md` | nothing | smallest design, layer and rule checks |
| Senior Tester | `.claude/agents/senior-tester.md` | `tests/` | failing tests first, then verification |
| Senior Dev | `.claude/agents/senior-dev.md` | code | implements until the tests pass |
| Security Dev | `.claude/agents/security-dev.md` | nothing | threat check before, diff review after |
| DevOps | `.claude/agents/devops.md` | `.github`, `scripts`, `build`, budgets | CI, release scripts, size budgets |

The PM is a skill, not an agent, because Claude Code subagents cannot start other subagents.

## Naming: who did the work
Titles of work items and handoff messages end with the role tag so the owner can tell roles apart: `[PM]`, `[BA]`, `[Architect]`, `[SNR Tester]`, `[SNR Dev]`, `[Security]`, `[DevOps]` (example: `Fix discount rounding [SNR Dev]`). Roles put the tag on the first line of their report; the PM puts it on every handoff message it posts and on any thread it opens for a role.

## Flow
```
ticket -> BA -> [Architect || Security] -> G1 (owner, only if needed) -> Tester (tests first) -> Dev -> [Tester verify || Security review] -> PR -> G2 (owner merges)
```
Parallel = read-only roles started in one message. Sequential = anything that edits files or needs the previous result. **Fast path:** docs/typo/one-file changes with no database, IPC, dependency or security impact skip BA and Architect; the ticket, PR and checks still apply.

## What is and is not possible (be honest)
- Subagents run in their own context and return one final message. The owner cannot talk to a subagent while it runs; comments are read by the PM at the next handoff. Keep steps short so that wait is short.
- Subagents cannot start subagents, so one PM coordinates all of them.
- The "thread" is the PM's session: the owner sees every handoff there and can redirect between steps.
- Parallel writers on the same files would clash, so only read-only roles run in parallel.
- Untested: none of this has run on a real ticket yet. Expect to tune the agent texts after first use.
