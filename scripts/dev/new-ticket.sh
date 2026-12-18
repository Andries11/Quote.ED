#!/usr/bin/env bash
# Log a GitHub issue through the REST API (gh issue create is blocked) with exactly ONE owner label.
# Usage: scripts/dev/new-ticket.sh "<title>" <body-file> [claude|user]    (label defaults to claude)
# Prints: the issue number and URL.
set -euo pipefail
title="${1:?usage: new-ticket.sh \"<title>\" <body-file> [claude|user]}"
body="${2:?usage: new-ticket.sh \"<title>\" <body-file> [claude|user]}"
label="${3:-claude}"
case "$label" in claude|user) ;; *) echo "label must be claude or user" >&2; exit 2;; esac
[ -f "$body" ] || { echo "body file not found: $body" >&2; exit 2; }
gh api repos/Andries11/Quote.ED/issues -f title="$title" -F body=@"$body" -f "labels[]=$label" --jq '"#\(.number) \(.html_url)"'
