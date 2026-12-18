#!/usr/bin/env bash
# Audits WHO created every issue, pull request, issue comment and PR review comment (ticket #162). The assistant works through the owner's account, so the owner
# and the assistant show as the same login; the point is to catch anyone ELSE. Read-only: it only lists.
# Usage: scripts/dev/check-authors.sh [owner-login]        default login: Andries11
# Exit 0: everything was created by the owner login.  Exit 3: someone else created something (printed below).  Exit 1: bad input or GitHub unreachable (unverified).
set -euo pipefail
owner="${1:-Andries11}"; repo="Andries11/Quote.ED"
[[ "$owner" =~ ^[A-Za-z0-9][A-Za-z0-9-]*(\[bot\])?$ ]] || { echo "Usage: $0 [owner-login]" >&2; exit 1; }
rows="$( { gh api --paginate "repos/$repo/issues?state=all&per_page=100" --jq '.[] | "\(.user.login)\t\(if .pull_request then "pull request" else "issue" end) #\(.number)"'
           gh api --paginate "repos/$repo/issues/comments?per_page=100" --jq '.[] | "\(.user.login)\tcomment \(.id)"'
           gh api --paginate "repos/$repo/pulls/comments?per_page=100" --jq '.[] | "\(.user.login)\treview comment \(.id)"'; } )" || { echo "Cannot read $repo from GitHub: unverified." >&2; exit 1; }
total="$(printf '%s\n' "$rows" | grep -c . || true)"
others="$(printf '%s\n' "$rows" | awk -F'\t' -v o="$owner" 'NF >= 2 && $1 != o {print "  " $1 " -> " $2}')"
if [[ -n "$others" ]]; then
  echo "NOT CREATED BY THE OWNER ($owner):"; echo "$others"; exit 3
fi
echo "OK: $total item(s), all created by $owner."
