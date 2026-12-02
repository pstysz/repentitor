---
name: merge-pr
description: Use when the owner approves the merge of a pull request. Merges it, removes the worktree and the local branch.
---

# Merge a pull request

The approval is any explicit owner approval, such as `Merge when ready` in `task-end-report`.

## Reviewed head

A Dependabot PR has no review and skips this section. It goes through CI only.

1. `git fetch origin`. `git status --porcelain` prints nothing and no finding is open.
2. `git rev-parse HEAD`, `git rev-parse origin/<branch>` and the reviewed head of the [record](../open-pr/SKILL.md#record) print one SHA.
3. `gh pr view <N> --json title,body` prints the title of the record and the text of the description file of [open-pr](../open-pr/SKILL.md#steps) step 3. Trailing whitespace does not count. Otherwise the merge waits. The PR text is updated as in the [Commits](../open-pr/SKILL.md#commits) of `open-pr` and the merge question repeats. Without the file, this skill stops and is an owner question.
4. When step 1 or 2 fails, the merge waits. Local work gets a commit, the verify round of [Review](../open-pr/SKILL.md#review), the owner questions and a push. Then this section runs again.
5. A pushed commit that the worktree lacks, or a conflict with `main`, stops this skill and is an owner question.

## Merge

1. Run `gh pr checks <N> --watch --fail-fast` with a Bash timeout of 600000 ms. It waits for pending checks. Merge only when it exits 0 with every check green. Stop otherwise.
2. `gh pr merge <N> --squash --match-head-commit <reviewed head>`. GitHub refuses the merge when the PR head is another commit. Never add `--delete-branch`. GitHub deletes the remote branch. Then `node tools/flow/flow.mjs phase <N> merged`, with N the issue number of the branch. A branch without an issue number skips it.
3. A Dependabot PR gets a short `--body` and no `--match-head-commit`. The PR body becomes the commit body and commitlint caps it.
4. Never push to a merged branch.

## Cleanup

1. Call `ExitWorktree` with `keep`. `remove` refuses after a squash merge.
2. Wait until `gh pr view <N> --json state` shows `MERGED`.
3. From the main checkout run `git worktree remove <path>`.
4. `git branch -D <branch>`.
5. `git pull --ff-only`.
6. Run `npm ci` when `git diff --name-only ORIG_HEAD HEAD -- package-lock.json` prints a path.
7. `node tools/flow/flow.mjs release <N>`, with N the issue number of the branch. A branch without an issue number skips this step.

Steps 3 to 6 run with `dangerouslyDisableSandbox: true`. The sandbox keeps the worktree list, the git config and the npm cache read-only. A pull that changes harness files fails with `unable to unlink old`.
