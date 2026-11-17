---
name: open-pr
description: Use when a branch is ready for a pull request. Rebases, runs the checks and the review set, then opens the PR.
---

# Open a pull request

## Steps

1. `git fetch origin`, then `git rebase origin/main`.
2. `npm run check`. Every step passes.
3. Run the review set below. Fix the findings.
4. Rebase again if `main` moved.
5. Write the description to a file. It follows the `commit-changes` skill.
6. `gitleaks stdin --ignore-gitleaks-allow --config <cfg> < <file>` passes. `<cfg>` is the config the git hooks pick: `private/gitleaks.toml` of the main checkout when it exists, else `.gitleaks.toml`.
7. `git push -u origin <branch>`.
8. `gh pr create --title "<title>" --body-file <file>`.
9. Post verification evidence and the review record as one PR comment.
10. Ask the owner to merge and give the link `<PR URL>/files`.

## Review set

- The `code-review` skill on every PR.
- The `ponytail-review` skill when code changes.
- `/security-review` when `firestore.rules`, `functions/` or sign-in change.
- `/impeccable critique` when the UI changes.
- A branch review by the `reviewer` agent.

## Reviewer brief

- Give the issue number, the commit range and the pages to read first.
- Never say what was decided or why. The reviewer reads the change without that framing.
