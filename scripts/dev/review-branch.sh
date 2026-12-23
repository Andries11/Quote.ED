#!/usr/bin/env bash
# Build (or refresh) a REVIEW branch, so a pull request into master shows only what the NEXT release changes (#324).
# Why: releases reach master as one squashed commit, so master's history never becomes part of dev's and GitHub's PR view of dev -> master diffs from
# the old merge base (the MVP): it lists everything ever released and caps at 300 files. This branch is cut from master and holds dev's contents,
# so the merge base is master's tip and the PR shows only the real difference. Same idea as prepare-release.sh, but it makes no release.
# Usage: scripts/dev/review-branch.sh <ticket#>      (branch: <ticket#>-review-dev-vs-master)
# First run: one commit on top of origin/master with origin/dev's contents, pushed. Later runs (after dev moved): ONE MORE commit on top of the
# pushed branch with dev's new contents (a fast-forward push, never a force-push). If master moved since (a release was merged), it refuses:
# make a new review branch with a new ticket number. Open the PR into master yourself as a DRAFT titled "REVIEW ONLY, do not merge" (its release-gate
# check is expected to fail). Pushes only this branch; never dev or master, no tags.
set -euo pipefail
ticket="${1:-}"; [[ "$ticket" =~ ^[0-9]+$ ]] || { echo "Usage: $0 <ticket-number>" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Working tree is not clean." >&2; exit 1; }
git fetch -q origin
branch="$ticket-review-dev-vs-master"
if git show-ref --verify --quiet "refs/heads/$branch"; then echo "A local branch $branch already exists; delete it first (git update-ref -d refs/heads/\$branch)." >&2; exit 1; fi

# Where the new commit goes: on the pushed review branch if it exists (refresh), otherwise on master's tip (first run).
if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
  git fetch -q origin "$branch:refs/remotes/origin/$branch"
  base="origin/$branch"
  git merge-base --is-ancestor origin/master "$base" || { echo "master has moved since $branch was made (a release was merged). Make a new review branch with a new ticket number." >&2; exit 1; }
else
  base="origin/master"
fi

orig="$(git rev-parse --abbrev-ref HEAD)"; [[ "$orig" != "HEAD" ]] || orig="$(git rev-parse HEAD)"
cleanup() { git reset -q --hard 2>/dev/null || true; git clean -fdq 2>/dev/null || true; git checkout -q "$orig" 2>/dev/null || true; git update-ref -d "refs/heads/$branch" 2>/dev/null || true; }
trap 'cleanup' ERR
trap 'cleanup; exit 130' INT TERM HUP

git checkout -q -b "$branch" "$base"
git read-tree -u --reset origin/dev                  # contents = dev's, whatever the two histories look like
git add -A
if git diff --cached --quiet "$base"; then
  echo "Nothing to update: $branch already holds dev's current contents."
else
  git commit -q -m "REVIEW ONLY: dev $(git rev-parse --short origin/dev) against master (#$ticket)" -m "Not a release. Do not merge."
  git push -q -u origin "$branch"
fi
trap - ERR INT TERM HUP
git checkout -q "$orig"
git update-ref -d "refs/heads/$branch"             # the pushed branch is the source of truth; no local copy is kept
echo "Review branch $branch is at dev $(git rev-parse --short origin/dev)."
echo "Next, on GitHub (first time only): open a DRAFT pull request $branch -> master titled 'REVIEW ONLY, do not merge'. Its release-gate check is expected to fail."
