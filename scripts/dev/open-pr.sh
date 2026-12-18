#!/usr/bin/env bash
# Push the CURRENT branch and open a PR into dev, then hand the ticket to the owner (label claude -> user).
# Usage: scripts/dev/open-pr.sh <issue#> "<title>" <body-file>
# Adds "Closes #N" and the generated-with footer to the body if they are missing. Never merges.
set -euo pipefail
issue="${1:?usage: open-pr.sh <issue#> \"<title>\" <body-file>}"
title="${2:?usage: open-pr.sh <issue#> \"<title>\" <body-file>}"
body="${3:?usage: open-pr.sh <issue#> \"<title>\" <body-file>}"
[ -f "$body" ] || { echo "body file not found: $body" >&2; exit 2; }
branch="$(git branch --show-current)"
case "$branch" in
  master|main|dev) echo "refusing: never open a PR from $branch" >&2; exit 1;;
esac
if ! git diff --quiet || ! git diff --cached --quiet; then echo "refusing: uncommitted changes, commit first" >&2; exit 1; fi
tmp="$(mktemp)"; cp "$body" "$tmp"
grep -q "Closes #$issue" "$tmp" || printf '\nCloses #%s\n' "$issue" >> "$tmp"
grep -q 'Generated with \[Claude Code\]' "$tmp" || printf '\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nhttps://claude.ai/code/session_016Hw7V5oFidKdLRd9bT3Xys\n' >> "$tmp"
quiet="$(mktemp)"   # push progress goes here; only a failure is shown
git push -u origin "$branch" 2>"$quiet" || { cat "$quiet" >&2; echo "push failed" >&2; exit 1; }
rm -f "$quiet"
gh api repos/Andries11/Quote.ED/pulls -f title="$title" -f head="$branch" -f base=dev -F body=@"$tmp" --jq '"PR #\(.number) \(.html_url)"'
rm -f "$tmp"
gh api -X DELETE "repos/Andries11/Quote.ED/issues/$issue/labels/claude" --silent 2>/dev/null || true
gh api "repos/Andries11/Quote.ED/issues/$issue/labels" -f 'labels[]=user' --silent
echo "ticket #$issue now labelled user"
