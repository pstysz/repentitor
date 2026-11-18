---
name: open-pr
description: Use when a branch is ready for a pull request. Rebases, runs the checks and the review set, then opens the PR.
---

# Open a pull request

## Steps

1. `git fetch origin`, then [rebase](#rebase).
2. `npm run check`. Every step passes.
3. Run the [review rounds](#review-rounds).
4. Ask the [owner questions](#owner-questions). Then [commit and rebase](#commit-and-rebase).
5. Write the description to a file. It follows the `commit-changes` skill.
6. `gitleaks stdin --ignore-gitleaks-allow --config <cfg> < <file>` passes. `<cfg>` is the config the git hooks pick: `private/gitleaks.toml` of the main checkout when it exists, else `.gitleaks.toml`.
7. `git push origin <branch>`. Every later push of the branch takes the same form. The sandbox cannot write the upstream to the git config, so `-u` fails.
8. `gh pr create --head <branch> --title "<title>" --body-file <file>`.
9. Post verification evidence and the review record as one PR comment.
10. Give the link `<PR URL>/files`. Then ask the owner with `task-end-report`, unless the owner already chose `Merge when ready`.

## Commit and rebase

1. All uncommitted work gets a commit. One single-select question shows its text, with the options commit or stop. When a PR exists, it also shows the new PR comment.
2. When the commit changes text the owner approved, the action question of `task-end-report` comes again. Its answer decides what runs next.
3. `git fetch origin`, then [rebase](#rebase) again. Run `npm run check` when the rebase ran.
4. A changed [fingerprint](#fingerprint) returns to step 3 of [Steps](#steps). The worktree is clean before step 7 there.

## Rebase

- Skip it when `git merge-base --is-ancestor origin/main HEAD` exits 0.
- Otherwise run `git rebase origin/main` with `dangerouslyDisableSandbox: true`.
- After a conflict, `git rebase --continue`, `--skip` and `--abort` also run with `dangerouslyDisableSandbox: true`.
- Never rebase inside the sandbox. See [Tooling](../../../AGENTS.md#tooling).

## Review set

- The `code-review` skill on every PR.
- The `ponytail-review` skill when code changes.
- `/security-review` when `firestore.rules`, `functions/` or sign-in change.
- `/impeccable critique` when the UI changes.
- A branch review by the `reviewer` agent.

## Fingerprint

All files of this section live in the scratchpad, never in the worktree.

1. `git merge-base origin/main HEAD` prints the base.
2. `git rev-parse --git-path index` prints the real index. Copy it to a new `<tmp>`. `GIT_INDEX_FILE=<tmp> git add --all` adds every change and new file to the copy. The real index stays as it is.
3. `GIT_INDEX_FILE=<tmp> git diff --cached --binary --unified=1 --no-prefix --output=<file> <base>` writes the branch diff with one context line.
4. `git patch-id --verbatim < <file>` prints the fingerprint. It ignores line numbers, keeps whitespace and sees where a change sits. An empty fingerprint never matches.
5. The pushed form, for the merge check only: `git fetch origin`, then step 1 with `origin/<branch>` for `HEAD`. Step 3 becomes `git diff --binary --unified=1 --no-prefix --output=<file> <base> origin/<branch>`.

## Record

The file `review-rounds.md` in the worktree's gitignored `.superpowers` folder records fingerprints, pools, rounds, findings and answers. A PR comment repeats it at step 9 and at each later push. Without the file, the record in the last PR comment counts. Without both, no diff counts as reviewed.

## Review rounds

1. A branch diff with a new fingerprint gets a round before its push. The fixes of round 3 get the final review instead. Any other change with no round left is an [owner question](#owner-questions). A round runs the full review set.
2. Each review starts in a fresh context. The `reviewer` agent runs as itself. A skill or slash command runs in a new `general-purpose` agent that makes no edits and passes it the brief's diff file. If that fails, the main session runs it, noted in the record.
3. Each finding is fixed, rejected with a one-line reason, or [open](#owner-questions). Rejected and closed findings never return.
4. A round with nothing new to fix ends the review. Otherwise, after its fixes `npm run check` runs, and a failure is fixed in the same round. Then the next round or the final review follows.

## Owner questions

1. A branch starts with a pool of 3 rounds. Round numbers restart in each pool. Round 3 with fixes gets one final review of the set. It is not a round, fixes nothing, and its diff counts as reviewed.
2. A finding is open when it touches a decision of the owner, returns after a fix, or comes from the final review. Open findings and changed diffs without a round go to the owner before the next push, PR or merge. Each gets one question, up to 4 per `AskUserQuestion` call.
3. A finding's answers are keep the code, a fix in a new pool, or stop. A changed diff's answers are a new pool or stop.
4. Keep the code closes the finding. Stop wins over a new pool, changes nothing and ends `open-pr` and `merge-pr`.

## Reviewer brief

- Give the issue number, the branch diff with context and the pages to read first. `GIT_INDEX_FILE=<tmp> git diff --cached --output=<file> <base>` writes it to a second file after step 4 of the same [fingerprint](#fingerprint) run.
- Never say what was decided or why. Never list earlier findings. The reviewer reads the change without that framing.
