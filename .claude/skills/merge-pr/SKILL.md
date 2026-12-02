---
name: merge-pr
description: Use when the owner approves the merge of a pull request. Merges it, removes the worktree and the local branch.
---

# Merge a pull request

The approval is any explicit owner approval, such as `Merge when ready` in `task-end-report`.

In this skill `<PR>` is the PR number and `<issue>` the issue number of the branch. `<main checkout>` is the folder of the main checkout, which holds the worktrees folder of `.claude/`.

## Reviewed head

A Dependabot PR has no review and skips this section. It goes through CI only.

1. `git fetch origin`. `git status --porcelain` prints nothing and no finding is open.
2. `git rev-parse HEAD`, `git rev-parse origin/<branch>` and the reviewed head of the [record](../open-pr/SKILL.md#record) print one SHA.
3. `gh pr view <PR> --json title,body` prints the title of the record and the text of the description file of [open-pr](../open-pr/SKILL.md#steps) step 3. Trailing whitespace does not count. Otherwise the merge waits. The PR text is updated as in the [Commits](../open-pr/SKILL.md#commits) of `open-pr` and the merge question repeats. Without the file, this skill stops and is an owner question.
4. When step 1 or 2 fails, the merge waits. Local work gets a commit, the verify round of [Review](../open-pr/SKILL.md#review), the owner questions, the gate of [open-pr](../open-pr/SKILL.md#rounds) Rounds step 6 and a push. Then this section runs again.
5. A pushed commit that the worktree lacks stops this skill and is an owner question. A conflict with `main` follows [Conflict](#conflict).

## Conflict

A Dependabot PR runs steps 1 and 2 only. `CONFLICTING` on it stops this skill and is an owner question.

1. Run `gh pr view <PR> --json mergeable`. `UNKNOWN` repeats the call, up to 5 times. Still `UNKNOWN` after that is an owner question.
2. `MERGEABLE` changes nothing and ends this section.
3. `CONFLICTING`: run `git fetch origin`, then `git merge origin/main` with `dangerouslyDisableSandbox: true`. Resolve the conflicts and commit the merge.
4. When `git diff --quiet HEAD^1 HEAD -- package-lock.json` exits 1, run `npm ci` with `dangerouslyDisableSandbox: true`.
5. One verify round reads `git show --remerge-diff HEAD`. It is the `reviewer` agent, then the [judge](../open-pr/SKILL.md#judge). A `fix` verdict is applied once, in one commit with one more verify round. A second `fix` verdict is an [owner question](../open-pr/SKILL.md#owner-questions). The last round's head is the reviewed head.
6. The gate of [open-pr](../open-pr/SKILL.md#rounds) Rounds step 6 runs on the reviewed head, with its fallback for a branch cut before #378.
7. `git push origin <branch>`. The [record](../open-pr/SKILL.md#record) gets the rounds and the reviewed head. One PR comment repeats it.
8. Temporary step: when `gh issue view 510 --json state` shows `OPEN`, run `gh issue comment 510 --body "<PR URL>"`. Then remove its `waiting` label with `gh issue edit 510 --remove-label waiting`.

## Merge

1. Run `gh pr checks <PR> --watch --fail-fast` as a background Bash with `run_in_background: true` and end the turn. On its exit, `gh pr checks <PR> --json name,bucket` decides. The first line that matches applies:
   - The watch exited 1 with `no checks reported`: run [Conflict](#conflict), then start the watch again. After 3 rounds with no checks, an owner question.
   - A bucket is `fail`: a fix attempt. It is a commit, a verify round as in [Review](../open-pr/SKILL.md#review), the gate of [open-pr](../open-pr/SKILL.md#rounds) Rounds step 6 and a push. Then start the watch again. A `fail` after two attempts is an owner question.
   - A bucket is `cancel` on the head: an owner question.
   - A bucket is `pending`: start the watch again.
   - Every bucket is `pass` or `skipping`: go on.

   For a Dependabot PR, `no checks reported`, a `fail` bucket and a `cancel` bucket stop this skill and are an owner question.
2. Directly before `gh pr merge`, `node <main checkout>/tools/flow/flow.mjs paused <issue> --root <main checkout>` exits 0. It prints `not paused`, or `allowed #<issue>` when the pause allows the issue. `--root` makes the CLI read the config of the main checkout, not the branch's. That copy of the CLI is always current, also for a branch cut before #378. A Dependabot PR and a branch without an issue number pass `-` for `<issue>`.
3. When it exits 1, the merge waits and the owner's merge approval stands. Print its paused line, which starts with `paused since`. Run `node <main checkout>/tools/flow/flow.mjs paused <issue> --wait --root <main checkout>` as a background Bash with `run_in_background: true` and end the turn. `--wait` checks every 20 s. It exits 0 once the pause is gone or allows the issue. Then run [Conflict](#conflict), step 1 and step 2 again, and merge. No second owner question. While paused, the tick sends this worker no nudge.
4. `gh pr merge <PR> --squash --match-head-commit <reviewed head>`. GitHub refuses the merge when the PR head is another commit. Never add `--delete-branch`. GitHub deletes the remote branch. Then `node tools/flow/flow.mjs phase <issue> merged`. A branch without an issue number skips it.
5. When `gh pr merge` refuses because a conflict arose during the checks wait, run [Conflict](#conflict) and step 1 again. After 2 such refusals, an owner question.
6. A Dependabot PR gets a short `--body` and no `--match-head-commit`. The PR body becomes the commit body and commitlint caps it.
7. Never push to a merged branch.

## Cleanup

1. Call `ExitWorktree` with `keep`. `remove` refuses after a squash merge.
2. Wait until `gh pr view <PR> --json state` shows `MERGED`.
3. From the main checkout run `git worktree remove <path>`.
4. `git branch -D <branch>`.
5. From the main checkout run one call with a Bash timeout of 600000 ms. One lock holds the pull, the install and the check, so a peer cannot pull or install during the check. A Dependabot PR or a branch without an issue number passes `-` for `<issue>`.
   `node tools/flow/flow.mjs locked main <issue> "git pull --ff-only || exit 10; git diff --quiet ORIG_HEAD HEAD -- package-lock.json || npm ci || exit 11; npm run check"`
   - `locked main done`: `main` is green. Run `node tools/flow/flow.mjs paused -`. When it exits 1 and its line holds `allows #<n>`, run `node tools/flow/flow.mjs unpause`.
   - `locked main failed: exit 10` or `locked main failed: exit 11`: the pull or the install failed. An owner question. No pause.
   - `lock main held by ...`: an owner question. No pause.
   - Any other `locked main failed`: `main` is red. `<sha>` is `git rev-parse HEAD` of the main checkout. First run `node tools/flow/flow.mjs paused -`. Its paused line names the allowed issue as `allows #<n>`.
     - It exits 1 and `<n>` is the merged issue: the fix did not help. The pause stays. Ask the [red main question](#red-main-question) again.
     - It exits 1 for any other PR: a pause for a red `main` exists already. Run `node tools/flow/flow.mjs note red-main-again <issue> "main red at <sha> after #<PR>"` and go on with step 6. No second question, no second fix issue and no change to `allow`.
     - It exits 0: run `node tools/flow/flow.mjs pause "main red at <sha> after #<PR>"`. Then ask the [red main question](#red-main-question) with `ask-owner`.
6. `node tools/flow/flow.mjs release <issue>`. A branch without an issue number skips this step.

Steps 3 to 5 run with `dangerouslyDisableSandbox: true`. The sandbox keeps the worktree list, the git config and the npm cache read-only. A pull that changes harness files fails with `unable to unlink old`.

## Red main question

- The question offers a revert of the PR or a fix. Both get a new issue with the `priority` label.
- After the answer, run `node tools/flow/flow.mjs allow <new issue>`. Then run the release of [Cleanup](#cleanup) step 6.
- The release and the `pause changed` event wake the orchestrator. It starts only that issue.
- When every slot is held after the release, the question also asks which issue frees its slot for the fix. A Dependabot merge holds no slot, for example.
