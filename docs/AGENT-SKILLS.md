# Agent skills (`.claude/skills/`)

A skill is a short instruction file the AI assistant loads when a task matches its description. They hold working habits only: no code runs from them and none makes a network call. Added by ticket #188.

| Skill | Use when | Source |
|---|---|---|
| `surgical-patch` | fixing a bug: narrowest layer, keep a regression test | caveman (Apache-2.0) |
| `migration` | schema/data/config changes (our `docs/DATABASE-CHANGES.md` wins on rollback) | caveman |
| `safe-refactor` | restructuring without changing behaviour | caveman |
| `investigate-first` | unknown cause: evidence and ranked hypotheses before editing | caveman |
| `lean-build` | new features: reuse, strict scope, a stop point | caveman |
| `verify-and-stop` | proving work meets the acceptance criteria, nothing more | caveman |
| `code-review-two-axis` | reviewing a branch for Standards and Spec separately | Matt Pocock's code-review, adapted |
| `team-workflow` | PM playbook for the agent team in `.claude/agents/` (`docs/AGENT-TEAM.md`, #491) | this repo |

"caveman" = github.com/JuliusBrussee/caveman, `skills/` folder, Apache-2.0. Not imported on purpose: `caveman-setup` (third-party gateway, breaks the no-outbound-calls rule), `caveman-compress` (calls the Anthropic API/CLI), the terse-output and token-stat skills.

Rules for skills: a skill may never override `CLAUDE.md`; adding or editing one is a ticket and a PR like any other change; no skill may add a script, hook or network call without the owner's approval; `tests/agentSkills.test.ts` checks every skill is well-formed.
