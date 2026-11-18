#!/usr/bin/env bash
set -euo pipefail

paths=$(cat)
harness=$(grep -E '^\.(claude|githooks)/' <<<"$paths" || true)
product=$(grep -E '^((packages|app|functions|seed|sync|legacy)/|(firestore\.rules|firestore\.indexes\.json|firebase\.json)$)' <<<"$paths" || true)

if [[ -n "$harness" && -n "$product" ]]; then
  {
    echo "A pull request changes either harness paths or product paths, not both."
    echo "Harness paths:"
    echo "$harness"
    echo "Product paths:"
    echo "$product"
  } >&2
  exit 1
fi
