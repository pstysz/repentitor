---
name: merge-pr
description: Use when the owner approves the merge of a pull request. Merges it and removes the worktree and the local branch.
---

# Merge a pull request

The approval is any explicit owner approval, such as `Merge when ready` in `task-end-report`.

## Merge

1. Compute the pushed form of the [fingerprint](../open-pr/SKILL.md#fingerprint). The merge goes on when it matches the last reviewed one and no finding is open. A Dependabot PR skips this step. On a mismatch:
   - Remote commits that the worktree lacks come in with `git pull --ff-only origin <branch>`, outside the sandbox.
   - When local and remote commits diverged, this skill stops and asks the owner.
   - Uncommitted work gets a commit approved by the owner. Reviewed local commits are then pushed as in `open-pr` step 7.
   - Then the worktree goes through the [review rounds](../open-pr/SKILL.md#review-rounds) and [owner questions](../open-pr/SKILL.md#owner-questions).
   - Fixes get a commit approved by the owner and a push as in `open-pr` step 7, without a rebase. The merge approval then lapses, this skill stops and `task-end-report` asks again.
   - Without fixes, the approval stands and this step starts again.
2. Run `gh pr checks <N> --watch --fail-fast` with a Bash timeout of 600000 ms. It waits for pending checks. Merge only when it exits 0 with every check green. Stop otherwise.
3. `gh pr merge <N> --squash`. Never add `--delete-branch`. GitHub deletes the remote branch.
4. A Dependabot PR gets a short `--body`. The PR body becomes the commit body and commitlint caps it.
5. Never push to a merged branch.

## Cleanup

1. Call `ExitWorktree` with `keep`. `remove` refuses after a squash merge.
2. Wait until `gh pr view <N> --json state` shows `MERGED`.
3. From the main checkout run `git worktree remove <path>`.
4. `git branch -D <branch>`.
5. `git pull --ff-only`.
6. Run `npm ci` when `git diff --name-only ORIG_HEAD HEAD -- package-lock.json` prints a path.

Steps 3 to 6 run with `dangerouslyDisableSandbox: true`. The sandbox keeps the worktree list, the git config and the npm cache read-only. A pull that changes harness files fails with `unable to unlink old`.
