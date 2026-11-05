#!/bin/sh
url=$(git remote get-url origin 2>/dev/null)
owner=$(printf '%s' "$url" | sed -nE 's#.*[:/]([^/:]+)/[^/]+$#\1#p')
if [ -n "$owner" ] && [ -n "$CLAUDE_ENV_FILE" ]; then
  t=$(gh auth token -u "$owner" 2>/dev/null)
  [ -n "$t" ] && echo "export GH_TOKEN=$t" >> "$CLAUDE_ENV_FILE"
fi
exit 0
