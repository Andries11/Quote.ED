#!/usr/bin/env bash
# Prepare a release as a SHORT-LIVED BRANCH. Nothing is ever pushed to dev or master (both require pull requests).
#
# Usage: scripts/prepare-release.sh <major.minor.patch> <ticket-number>      e.g. scripts/prepare-release.sh 0.3.0 22
#
# It creates ONE commit on top of origin/master whose contents are origin/dev's, with the version bumped, a new CHANGELOG.md entry
# (only what is new since the last release) and a .release-base file recording which dev commit was released. It pushes the branch
# "<ticket>-release-v<version>". You then open a pull request into master titled "Release v<version>" and choose SQUASH AND MERGE;
# the Release workflow tags the commit and builds the installer. Because the branch starts from master, the PR can never conflict.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/remote-tags.sh"

VERSION="${1:-}"; TICKET="${2:-}"; REMOTE="${REMOTE:-origin}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$TICKET" =~ ^[0-9]+$ ]] || { echo "Usage: $0 <major.minor.patch> <ticket-number>   (patch = fix, minor = feature, major = breaking)"; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Working tree is not clean."; exit 1; }
git fetch -q "$REMOTE" --tags

DEV="$REMOTE/dev"; MASTER="$REMOTE/master"; BRANCH="$TICKET-release-v$VERSION"
if git show-ref --verify --quiet "refs/heads/$BRANCH" || git ls-remote --exit-code --heads "$REMOTE" "$BRANCH" >/dev/null 2>&1; then
  echo "Branch $BRANCH already exists."; exit 1
fi

LAST="$(latest_release_version "$REMOTE")" || exit 1   # from GitHub, never the local tags (#37)
if [[ -n "$LAST" ]]; then
  [[ "$VERSION" != "$LAST" && "$(printf '%s\n%s\n' "$LAST" "$VERSION" | sort -V | tail -1)" == "$VERSION" ]] || { echo "Version $VERSION must be newer than the latest release v$LAST."; exit 1; }
fi

# What is new since the last release. Preferred: the dev commit recorded in master's .release-base. If a release has no such file
# (e.g. it was merged straight from dev), use commits newer than the last release tag; for the very first release, everything not in master.
BASE=""
if git cat-file -e "$MASTER:.release-base" 2>/dev/null; then BASE="$(git show "$MASTER:.release-base" | tr -d '[:space:]')"; fi
if [[ -n "$BASE" ]] && git cat-file -e "$BASE^{commit}" 2>/dev/null; then
  RANGE=("$BASE..$DEV")
elif [[ -n "$LAST" ]]; then
  # --not excludes everything already inside the tagged release (a commit made in the same second as the tag would otherwise count as new).
  RANGE=(--since="$(git log -1 --format=%cI "v$LAST")" "$DEV" --not "v$LAST")
else
  RANGE=("$MASTER..$DEV")
fi
CHANGES="$(git log --no-merges --pretty='- %s' "${RANGE[@]}" | grep -v -E '^- (Release v|chore: (prepare release|sync)|Merge (branch|pull request|remote-tracking)|wip)' || true)"
[[ -n "$CHANGES" ]] || { echo "Nothing to release: dev has no new commits since the last release."; exit 1; }

# Tickets this release ships (#323): GitHub closes "Closes #N" only for a PR merged into the default branch (master), and feature PRs merge into dev,
# so the release PR body must repeat them. Commit bodies are DATA: only whole lines of the form "Closes #N" count. EXCLUDE_TICKETS="264,315" leaves out unfinished ones.
EXCLUDE_LIST="${EXCLUDE_TICKETS:-}"; EXCLUDE_LIST="${EXCLUDE_LIST//,/ }"
LEAVE_OUT=(-e "$TICKET"); for n in $EXCLUDE_LIST; do LEAVE_OUT+=(-e "$n"); done
CLOSES="$(git log --no-merges --pretty=%B "${RANGE[@]}" | tr -d '\r' | sed -n -E 's/^[[:space:]]*[Cc]loses #([0-9]+)[[:space:]]*$/\1/p' | sort -un \
  | grep -v -x -F "${LEAVE_OUT[@]}" || true)"

ORIG="$(git rev-parse --abbrev-ref HEAD)"; [[ "$ORIG" != "HEAD" ]] || ORIG="$(git rev-parse HEAD)"
cleanup() { git reset -q --hard 2>/dev/null || true; git clean -fdq 2>/dev/null || true; git checkout -q "$ORIG" 2>/dev/null || true; git branch -D "$BRANCH" >/dev/null 2>&1 || true; }
trap 'cleanup' ERR
trap 'cleanup; exit 130' INT TERM HUP   # Ctrl-C and friends clean up too (#76)

git checkout -q -b "$BRANCH" "$MASTER"
git read-tree -u --reset "$DEV"                      # contents = dev's, whatever the two histories look like
git checkout -q "$MASTER" -- CHANGELOG.md 2>/dev/null || true   # keep master's changelog history

[[ "${SKIP_CHECKS:-0}" == "1" ]] || { npm ci --silent && npm run --silent typecheck && npm test --silent; }

npm version "$VERSION" --no-git-tag-version --allow-same-version >/dev/null
# Commit subjects are DATA: they are passed as printf ARGUMENTS, never inside the format string (a "%" or backslash in a subject would corrupt them, #147).
if [[ -f CHANGELOG.md ]]; then
  { head -n 2 CHANGELOG.md; printf '## v%s - %s\n\n%s\n\n' "$VERSION" "$(date +%Y-%m-%d)" "$CHANGES"; tail -n +3 CHANGELOG.md; } > CHANGELOG.tmp && mv CHANGELOG.tmp CHANGELOG.md
else
  { printf '# Changelog\n\n'; printf '## v%s - %s\n\n%s\n\n' "$VERSION" "$(date +%Y-%m-%d)" "$CHANGES"; } > CHANGELOG.md
fi
git rev-parse "$DEV" > .release-base
bash scripts/check-release.sh

git add -A
git commit -q -m "Release v$VERSION" -m "$CHANGES"
git push -q -u "$REMOTE" "$BRANCH"
trap - ERR INT TERM HUP
git checkout -q "$ORIG"

echo
echo "Pushed branch $BRANCH (one commit on top of master)."
if [[ -n "$CLOSES" ]]; then
  echo; echo "Put these lines in the release PR body, so merging into master closes the tickets this release ships (#323):"
  while read -r n; do echo "Closes #$n"; done <<< "$CLOSES"
else
  echo; echo 'No "Closes #N" lines found in the commits of this release.'
fi
echo
echo "Next, on GitHub: open a pull request  $BRANCH -> master  titled 'Release v$VERSION'  (body: 'Closes #$TICKET') and choose SQUASH AND MERGE."
