# Branching and versioning

```
12-feat-x \--o--o--/   15-fix-y \--o--/     each ticket: its own branch, PR into dev (reviewed, merged by the owner)
dev      o--o----------o--o------o--o--o--o--o        integration branch (the PRs land here)
                       \                  \
release                 `-R1 (one commit)   `-R2      a short-lived branch per release, cut from master, PR'd into master
                          |                   |
master   o----------------R1------------------R2      ONE squash-merged commit per version, tagged v0.2.0, v0.3.0, ...
```
Nothing automatic ever pushes to `dev` or `master`: both are protected and only change through pull requests.

- **`master`** = the last known-good snapshot. Nothing is committed to it directly, only squash-merged releases.
- **`dev`** = the reviewed integration branch. Changes reach it only through pull requests. CI runs on every push and produces a downloadable installer.
- **Tickets** = every change starts as a GitHub issue. Problems found along the way are logged as new issues, not fixed silently; the owner decides what to action.
  Each open ticket is labelled **`user`** (the owner must decide, review, merge or do something only a person can) or **`claude`** (the assistant can do it when asked), so a filter on the label shows whose turn it is.
- **Feature branches** = one per ticket, cut from `dev`, named `<issue#>-<main-change>` (e.g. `12-fix-discount-rounding`). Each gets a PR into `dev` (`Closes #12`) that
  the owner reviews and merges, so every change is tracked, reviewable and revertable on its own.
- **Every released version is exactly one commit on `master`**, tagged `vX.Y.Z`, with its own installer on the GitHub Releases page
  and its own entry in `CHANGELOG.md`.

Version numbers: **patch** = fix (0.2.1), **minor** = new feature (0.3.0), **major** = breaking change (1.0.0), for example a database change that old backups cannot read.

## Day-to-day change flow

```bash
git fetch origin && git checkout -b 12-fix-discount-rounding origin/dev  # issue number + the change
# ...work, commit...
npm run typecheck && npm test
git push -u origin 12-fix-discount-rounding                              # then open a PR with base = dev, body ends 'Closes #12'
```
The PR runs the full CI (type-check, audit, tests, e2e on Windows). It may be merged into `dev` when CI passes; release PRs into `master` are merged only by the owner (see `CLAUDE.md`).
A `Closes #N` line only fires when a PR merges into the default branch (`master`), so a PR into `dev` does **not** close its ticket.
Tickets close when the release ships, except team tickets the BA role closes on the Tester's evidence (#499): `scripts/prepare-release.sh` prints the `Closes #N` lines of every commit since the last release
(each ticket once, without the release ticket); paste them into the release PR body. Set `EXCLUDE_TICKETS="264,315"` to leave out tickets that are not finished.

## Releasing

**First release only (v0.2.0):** `master` still has no commits of its own beyond the baseline, so the existing pull request `dev` → `master` can be squash-merged directly.

**Every later release:**
1. On a clean checkout (a Codespace, or ask Claude to run it), with a ticket for the release (say #22):
   ```bash
   scripts/prepare-release.sh 0.3.0 22
   ```
   It builds a branch `22-release-v0.3.0` cut from `master` that holds `dev`'s contents as **one commit**, with the version bumped, a new `CHANGELOG.md`
   entry (only what is new since the last release; older entries are kept) and a `.release-base` file recording which `dev` commit was released.
   It runs type-check and tests first, pushes **only that branch**, and leaves your checkout where it was.
2. On GitHub open a **pull request `22-release-v0.3.0` → `master`** titled `Release v0.3.0` and choose **Squash and merge**.
   (The `release-gate` check refuses the PR if the version was not bumped or the changelog entry is missing.)

   **Release notes for the people who use the app (#33).** The script drafts the changelog entry from commit titles, which are written for developers.
   Before the release PR is opened, add a plain-language section at the TOP of that entry, written for workshop staff (no ticket numbers, no jargon):

   ```
   ## v0.4.0 - 2026-12-01

   **What's new for you**

   - You can now pick a unit from a list when making a quote.
   - Backups are now a single file with the date and time in the name.

   **Technical changes**

   - (the drafted commit lines stay here)
   ```

   **Always include this line** (owner decision on #87): "After an update, wait a few seconds before opening the app again."

   The app's "Updated to version X" window shows ONLY the "What's new for you" lines when they exist. Without that section it shows the drafted lines cleaned up
   (ticket numbers and `fix:`/`feat:` removed, `docs:`/`chore:`/`test:`/`ci:`/`build:`/`refactor:`/`dev:`/`style:` lines hidden), but hand-written notes are always clearer.
3. That is all. The **Release** workflow tags the commit `v0.3.0`, builds the Windows installer and publishes the GitHub Release. It pushes only a tag.

Why a branch from `master` and not `dev` → `master`: after a squash merge, `dev` and `master` have different histories, and a `dev` → `master` PR would
start to conflict. A branch that starts from `master` never can, and it needs no "sync" commit pushed back to `dev`, which the protection rules would block.
One thing to know: `dev`'s own `package.json` version and `CHANGELOG.md` are not updated by a release (only `master`'s are), so `dev` builds show an older version number. After each release, run `scripts/dev/sync-after-release.sh <ticket#>` and open its PR into `dev` (the owner merges) to bring `dev`'s version, changelog and release marker level.
**A `dev` -> `master` pull request can never be conflict-free here:** only squash merges are allowed, so master's squashed commits never become `dev` ancestors (#127). Do not try to fix such a PR by merging master into dev. To REVIEW all of dev against master without releasing, run `scripts/dev/review-branch.sh <ticket#>` (a review branch: cut from `master`, `git read-tree -u --reset origin/dev`, one commit; run it again to refresh), and open it as a DRAFT pull request into master titled "REVIEW ONLY, do not merge" (its `release-gate` check is expected to fail). Releases always use `scripts/prepare-release.sh`.

## Finding which version broke something

Each version is a single commit, so a normal bisect lands on a version directly:

```bash
git checkout master
git bisect start
git bisect bad                 # the broken version you have now
git bisect good v0.2.0         # the last version you know worked
# test the version git checks out, answer `git bisect good` / `git bisect bad` until it names the culprit
# automated: git bisect run npm test
git bisect reset
```
The result is a version ("v0.4.0 introduced it"): `git show v0.4.0` shows everything it changed, `CHANGELOG.md` says why.
You can also just install each version's `.exe` from the Releases page and try them in order. No tooling needed.

## Getting back to a stable version

**Just run an old version (nothing changes):** download its installer from GitHub Releases, or `git checkout v0.3.0` then `npm ci && npm start`.

**Remove only the bad version, keep later good ones:** Actions tab → **Rollback a version** → Run workflow, with `bad_version` (e.g. `0.4.0`) and `new_version` (e.g. `0.4.1`).
It reverts that one commit on a new branch `rollback/v0.4.0-in-v0.4.1` cut from `master` and pushes **only that branch**. The run's summary page links to the pull request:
open it into `master` and **Squash and merge**, and the Release workflow tags `v0.4.1` and builds the installer.
`dev` is not changed, so it still contains the bad change: fix it there with its own ticket and PR.
If later versions changed the same code, a clean revert may be impossible: the workflow stops and pushes nothing. Then fix it forward on `dev` and release again.

**Why the rollback script takes four files from `master` instead of reverting them (#125).** `CHANGELOG.md`, `package.json`, `package-lock.json` and `.release-base` change in EVERY release, so reverting the bad version's copy of them would always conflict and, worse, would set the version and changelog BACK to older values. The script therefore keeps `master`'s current copy of those four files (so later versions' changelog entries and the latest version number stay) and only reverts real source files; it then bumps the version to the new number and adds one changelog line ("Reverted vX"). This is safe because these four files hold bookkeeping only, never behaviour. The one thing it does not undo is the bad version's own changelog entry: that entry stays as history on purpose. If a revert touches any other file in conflict, the script stops and pushes nothing. `.release-base` keeps pointing at the last released `dev` commit, so the next normal release still lists only what is new. Pinned by `tests/releaseRollback.test.ts` (F6) and `tests/rollbackBookkeepingDocs.test.ts`.

History and tags are never deleted, so you can always go back to any version.

## One-time GitHub settings (cannot be set from code)

Repo → **Settings**:
1. **Branches** → default branch → `master` (then delete the old `main`).
2. **General → Pull Requests** → untick *Allow merge commits* and *Allow rebase merging*, keep only **Allow squash merging**. This guarantees one commit per version.
3. **Branches → Add branch ruleset** for `master`: *Restrict deletions*, *Block force pushes*, *Require a pull request before merging*, and
   *Require status checks* → `verify` and `release-gate`. **Leave the bypass list empty**: no workflow needs to push to a protected branch (and "GitHub Actions" is not offered there anyway).
4. **Settings → Code security**: turn on *Dependabot alerts*, *Dependabot security updates* and *Secret scanning*.

## Security and updates
- Runtime is **Node 26 (LTS)** (`.nvmrc`, `engines`, CI). The packaged app uses Electron's own bundled Node/Chromium: keep `electron` current.
- CI runs `npm audit` and fails on any known vulnerability. Dependabot opens weekly update PRs against `dev`.
- `overrides` in `package.json` pin `minimatch` to a patched version inside electron-builder's tooling; remove the overrides once electron-builder ships the fix itself.
- `overrides` also pin `plist` to 6.0.2 (#469): electron-builder 26.18.x still depends on `plist` 3.1.0, which has an open high-severity advisory (GHSA-rwwr-mcmf-whxp, binary parser) and fails `npm audit`. Only the macOS signing code uses it; the app builds for Windows. Remove the override once electron-builder ships `plist` 5.0.1 or newer.
