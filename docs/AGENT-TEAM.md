# Agent team (ticket #491)

A lean set of AI roles for building a ticket, with the owner able to watch and comment in one thread. It builds on `CLAUDE.md` and `docs/AGENT-SKILLS.md`; it never overrides them. No script, hook or network call is involved.

**Shape (owner decision, 26 Dec 2026): one orchestrator.** The PM is the only role that talks to the owner. Every other role does its work and reports only to the PM; roles never message each other or the owner, they hand back one note and the PM routes it.

## Roles
| Role | Where defined | Can edit | Job |
|---|---|---|---|
| PM | `.claude/skills/team-workflow` (the main session) | nothing | order, handoffs, reports to the owner, asks the owner |
| Architect | `.claude/agents/architect.md` | nothing | decides and designs the smallest change, splits it into chunks |
| Business Analyst | `.claude/agents/business-analyst.md` | tickets only | writes tickets in Given/When/Then; later reviews the test evidence and closes the ticket |
| Senior Dev | `.claude/agents/senior-dev.md` | code and tests | **the only role that writes code and opens PRs**; tests first, local checks |
| Senior Tester | `.claude/agents/senior-tester.md` | nothing | verifies against the Given/When/Then and reports evidence |
| Security Dev | `.claude/agents/security-dev.md` | nothing | threat check before, diff review after |
| DevOps | `.claude/agents/devops.md` | nothing (runs scripts) | **owns releases** from the release after v0.8.1 (#503): runs `prepare-release.sh`, opens the release PR into `master`, verifies publication from GitHub; also advises on CI and size budgets, a dev makes the edit |

The PM is a skill, not an agent, because Claude Code subagents cannot start other subagents. Roles never message each other or the owner.

## Naming: who did the work
Titles of work items and handoff messages start with the role, then the work: `PM`, `BA`, `Architect`, `Snr. Tester`, `Snr. Dev`, `Security`, `DevOps` (example: `Snr. Dev - Fixing discount rounding`). Roles use it on the first line of their report; the PM uses it on every handoff message and on any thread it opens for a role.

## Flow (owner decision, 26 Dec 2026; #499)
```
Architect (|| Security || DevOps) -> G1 (owner, only if needed) -> BA tickets -> Dev (tests, code, local check, PR) -> Tester (|| Security review) -> BA reviews evidence, closes ticket -> PM reports -> G2 (owner merges)
```
Parallel = read-only roles started in one message. Several chunks on different files = several Dev workers (in the project thread: more "Snr. Dev - ..." threads), one ticket and branch each. **Fast path:** docs/typo/one-file changes with no database, IPC, dependency or security impact skip the Architect; the ticket, PR and checks still apply.

**Closing rule changed (#499, owner decision):** before, tickets closed only when a release merged into `master`. Now the BA closes a ticket on the Tester's evidence, before the owner merges the PR. Assistants never approve a PR and never merge into `master` or a release PR. **Owner decision, 26 Dec 2026: a Dev may merge its own ready PR into `dev` once CI is green and there is no conflict**; the release branch stays the owner's until they say otherwise. `Closes #N` lines stay in PR bodies; they are harmless on an already-closed ticket.

**Releases (#503, owner decision 26 Dec 2026):** only when the owner asks, DevOps runs the release script, opens the release PR and verifies the publication afterwards. Publishing into `master` still needs the owner's say-so and the owner squash-merges; DevOps never merges it. v0.8.1 stays with its existing thread.

## What is and is not possible (be honest)
- Subagents run in their own context and return one final message. The owner cannot talk to a subagent while it runs; comments are read by the PM at the next handoff. Keep steps short so that wait is short.
- Subagents cannot start subagents, so one PM coordinates all of them.
- The "thread" is the PM's session: the owner sees every handoff there and can redirect between steps.
- Parallel devs on the same files would clash, so parallel devs get different files and branches; the other roles are read-only and run in parallel freely.
- Untested: none of this has run on a real ticket yet. Expect to tune the agent texts after first use.
