#!/usr/bin/env bash
# One compact line per PR: state, mergeable state and each check's result, read from GitHub (not local refs).
# Usage: scripts/dev/pr-status.sh [PR numbers...]     (default: every open PR into dev)
set -euo pipefail
repo=Andries11/Quote.ED
prs=("$@")
if [ ${#prs[@]} -eq 0 ]; then mapfile -t prs < <(gh api "repos/$repo/pulls?state=open&base=dev&per_page=50" --jq '.[].number'); fi
[ ${#prs[@]} -gt 0 ] || { echo "no open PRs into dev"; exit 0; }
for n in "${prs[@]}"; do
  read -r head line < <(gh api "repos/$repo/pulls/$n" --jq '"\(.head.sha) #\(.number) \(.state) merged=\(.merged) \(.mergeable_state) \(.title[0:50])"')
  checks="$(gh api "repos/$repo/commits/$head/check-runs" --jq '[.check_runs[] | select(.conclusion!="skipped") | "\(.name)=\(.conclusion // .status)"] | join(" ")')"
  echo "$line | $checks"
done
