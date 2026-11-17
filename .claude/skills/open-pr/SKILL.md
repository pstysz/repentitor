---
name: open-pr
description: Use when a branch is ready for a pull request. Rebases, runs the checks and the review set, then opens the PR.
---

# Open a pull request

## Steps

1. `git fetch origin`, then [rebase](#rebase).
2. `npm run check`. Every step passes.
3. Run the review set below. Fix the findings. Skip this step only when the review set ran for `task-end-report` and the rebase in step 1 changed nothing.
4. `git fetch origin`, then [rebase](#rebase) again.
5. Write the description to a file. It follows the `commit-changes` skill.
6. `gitleaks stdin --ignore-gitleaks-allow --config <cfg> < <file>` passes. `<cfg>` is the config the git hooks pick: `private/gitleaks.toml` of the main checkout when it exists, else `.gitleaks.toml`.
7. `git push origin <branch>`. Every later push of the branch takes the same form. The sandbox cannot write the upstream to the git config, so `-u` fails.
8. `gh pr create --head <branch> --title "<title>" --body-file <file>`.
9. Post verification evidence and the review record as one PR comment.
10. Give the link `<PR URL>/files`. Then ask the owner with `task-end-report`, unless the owner already chose `Merge when ready`.

## Rebase

- Skip it when `git merge-base --is-ancestor origin/main HEAD` exits 0.
- Otherwise run `git rebase origin/main` with `dangerouslyDisableSandbox: true`. The owner approves the prompt.
- After a conflict, `git rebase --continue`, `--skip` and `--abort` also run with `dangerouslyDisableSandbox: true`.
- Never rebase inside the sandbox. See [Tooling](../../../AGENTS.md#tooling).

## Review set

- The `code-review` skill on every PR.
- The `ponytail-review` skill when code changes.
- `/security-review` when `firestore.rules`, `functions/` or sign-in change.
- `/impeccable critique` when the UI changes.
- A branch review by the `reviewer` agent.

## Reviewer brief

- Give the issue number, the commit range, or the uncommitted diff against `origin/main`, and the pages to read first.
- Never say what was decided or why. The reviewer reads the change without that framing.
