#!/usr/bin/env bash
# Writes a comment on a pull request, or replaces the one that it wrote before under the same name.
# Usage: comment.sh <pull request> <name> <text>
set -euo pipefail

marker="<!-- $2 -->"
body="$marker
$3"
id=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$1/comments" \
  --jq ".[] | select(.user.type == \"Bot\" and (.body | startswith(\"$marker\"))) | .id" | head -n 1)
if [ -n "$id" ]; then
  gh api --silent --method PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" --raw-field body="$body"
else
  gh api --silent "repos/$GITHUB_REPOSITORY/issues/$1/comments" --raw-field body="$body"
fi
