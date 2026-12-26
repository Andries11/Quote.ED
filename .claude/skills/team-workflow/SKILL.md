---
name: team-workflow
description: Run the agent team (BA, Architect, Tester, Dev, Security, DevOps) on a ticket as PM. Use when the owner asks for a feature or non-trivial fix to be built by the team.
---

# Team workflow (you are the PM)

You are the main session. Subagents in `.claude/agents/` cannot start other subagents and cannot be interrupted by the owner, so you start every step, post each handoff in the thread, and read the owner's comments between steps. `CLAUDE.md` always wins. Full design: `docs/AGENT-TEAM.md`.

You are the ONLY role that talks to the owner. The other roles report only to you; relay their questions, never let a role ask the owner directly.

## 0. Ticket and tier
Ticket first (existing issue, or create one). Pick a tier and say it in the thread:
- **Fast** (docs, typo, copy, one file, no database/IPC/dependency/security impact): no BA/Architect. Do it yourself or one senior-dev, run `scripts/dev/check-all.sh --no-e2e`, open the PR.
- **Standard** (new behaviour, bug with unclear cause, several files): steps 1-5.
- **Sensitive** (database, IPC, sync, updater, dependency, build/CI): Standard plus security-dev and, for build/CI, devops. Owner gate G1 is required.
When unsure, choose the higher tier. Never skip the ticket, even on Fast.

## 1. Specify (sequential)
business-analyst: Given/When/Then and open questions. Put the criteria in the ticket body.

## 2. Plan (parallel, read-only)
In ONE message start architect and security-dev together (Sensitive only for security; Standard may skip it). Merge their notes into one plan of at most 10 lines.
**Gate G1 (owner):** post the plan with open questions. Ask only if the owner must decide something (unclear requirement, new dependency, budget, database change, anything outside the ticket) or the tier is Sensitive. Otherwise continue and say what you chose.

## 3. Build (sequential, because tests come first)
senior-tester writes failing tests, then senior-dev makes them pass. devops runs only if its scope is touched, and not at the same time as senior-dev on the same files. Writers never run in parallel on the same files.

## 4. Verify (parallel)
In ONE message: senior-tester (verify mode, runs checks), security-dev (diff review, Sensitive), and optionally `code-review-two-axis`. Findings that are blocking go back to senior-dev once; anything unrelated becomes a NEW ticket, not a fix.

## 5. Deliver
Commit (mention `#N`), `scripts/dev/open-pr.sh`, PR into `dev`. The body says what, why, how tested, what is UNTESTED, and which roles ran. Switch the ticket label to `user`. **Gate G2 (owner):** the owner reviews and merges. You never merge.

## Role names (owner decision: tell the roles apart)
Every piece of work starts its title with the role doing it, then a dash, then the work: `PM`, `BA`, `Architect`, `Snr. Tester`, `Snr. Dev`, `Security`, `DevOps`, e.g. `Snr. Dev - Fixing discount rounding`. Apply it to each handoff message you post (first line), to any thread or sub-task you open for a role, and to the role's own report title. Your own messages to the owner start with `PM - `.

## Rules for the PM
- Post one short message per handoff (role, result, next). No long transcripts; the full notes stay in the thread.
- Ask the owner at G1 and G2, and whenever a role raises an owner-only decision. Do not ask anything else.
- Owner comments override the plan: re-read the thread before each step.
- If the same step fails twice, stop and report instead of looping.
