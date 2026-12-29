---
name: land-branch
description: Use as `flow:land-branch` when the work of a branch is committed and ready to land, from `flow:start-issue` or for a branch without an issue. Reviews, gates, opens the PR, waits for CI, merges and cleans up with no owner pick.
---

# Land a branch

`<issue>` is the issue number of the branch, or `-` for a branch without one. `<PR>` is the PR number. `<main>` is the folder of the main checkout. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of `flow.config.json` in `<main>`. So a branch cut before a CLI change still runs the current CLI. Every other value of the config is the effective value in the `values` of `flow config show --json`. `<base ref>` is the `baseRef` of the config. `<repo>` is the [Repository](../start-issue/SKILL.md#repository) path. A branch without an issue skips each `phase` call and the `release`.

The main session dispatches and decides. It never edits a file. Each code change goes to one `implementer` agent with the finding lines, the worktree path and the check to pass. Its brief and its commit follow [Commit](../start-issue/SKILL.md#commit) of `flow:start-issue`, with `<issue>` as `<N>`. Its brief also carries [Machine load](../start-issue/SKILL.md#machine-load). Without an issue the message file is `<worktree>/<planDir>/commit.txt`. The session makes the merge commit and the empty commit itself.

A merge needs no owner approval. Owner questions follow [Owner questions](../start-issue/SKILL.md#owner-questions). A step that only the owner does by hand, found outside the issue, becomes a new issue with the `labels.ownerSteps` label of the config. It never stays only in the final text of a report.

## Review

1. `git status --porcelain` prints nothing. `git fetch origin`. When `origin/<branch>` does not exist and `git merge-base --is-ancestor <base ref> HEAD` exits 1, run `git rebase <base ref>` with `dangerouslyDisableSandbox: true`. A pushed branch is never rebased.
2. Write the diff from `git merge-base <base ref> HEAD` to `HEAD` with `git diff --output=<scratchpad file>`.
3. Run the review set in parallel, each a fresh agent that makes no edits:
   - the `reviewer` agent, always,
   - each extra reviewer that the project instructions name for the changed paths.
4. A round without findings needs no judge. Otherwise the [judge](#judge) gives each finding a verdict.
5. Every `fix` verdict goes to one implementer in one brief. Then one verify round: the `reviewer` agent alone on the diff from the round's head to `HEAD`, then the judge when it reports a finding. It answers `resolved` or `not resolved` for each `fix` finding and reports new defects only on changed lines.
6. A `fix` still open after the verify round gets one more implementer brief and one more verify round. Still open after that is the stuck case of [Owner questions](../start-issue/SKILL.md#owner-questions).
7. The last round's head is the reviewed head. Write `review.md` in the worktree's folder of the `planDir` of the config: the reviewed head, each round with its two SHAs and reviewers, and one line per finding with its source, verdict, reason and state.

## Gate

1. Run `flow gate` as a background Bash with `run_in_background: true` and `dangerouslyDisableSandbox: true`. End the turn with no text. On its exit it has printed `gate pass <sha>`, `gate pass <sha> reused`, `gate fail <sha>` or `lock gate held by ...`.
2. `gate fail` goes to an implementer with the failing output, then a verify round as in [Review](#review) step 5, then the gate again. The second failed fix of one check is the stuck case.
3. `lock gate held by` runs the gate again with no implementer. A second one in a row is the stuck case.
4. `flow phase <issue> reviewed`.
5. A gate after step 5 of [Pull request](#pull-request) posts its `gate pass` line on the PR with `gh pr comment -R <repo> <PR> --body "<gate line>"`. This covers each gate of [Checks](#checks), [Conflict](#conflict) and step 2 of [Merge](#merge).

## Pull request

1. Write the title and the description to `pr-title.txt` and `pr-body.md` in the `planDir` of the config. They follow the `commitSkill` of the config. A branch with an issue ends its description with `Closes #<issue>`, or with `Refs #<issue>` when the issue stays open after the merge.
2. The PR text passes each check that the project instructions name for PR text.
3. `git push origin <branch>`. Every push takes this form. The sandbox cannot write an upstream, so `-u` fails.
4. `gh pr create -R <repo> --head <branch> --title "<title>" --body-file <file>`. Then `flow phase <issue> pr-open`.
5. Post `review.md` and the gate line as one PR comment.

## Checks

1. Run `gh pr checks -R <repo> <PR> --watch --fail-fast` as a background Bash with `run_in_background: true`. End the turn with no text. On its exit, `gh pr checks -R <repo> <PR> --json name,bucket,link` decides:
   - every bucket `pass` or `skipping`: go to [Merge](#merge),
   - a `pending` bucket: start the watch again,
   - a `fail` bucket: `gh run view -R <repo> <run> --log-failed` goes to an implementer. `<run>` is the run id in the `link` (`.../actions/runs/<id>/job/<id>`). Then the verify round, the gate and a push, and the watch again. The second failed fix of one check is the stuck case,
   - a `cancel` bucket: `gh run rerun -R <repo> <run>`, then the watch again. A second `cancel` of one check is the stuck case,
   - `no checks reported` after a push: run [Conflict](#conflict). After 3 watches with no checks, push one empty commit. The empty commit gets the gate and becomes the reviewed head. Still none is the stuck case.
2. A commit that changes what the PR title or description says updates both files and runs `gh pr edit -R <repo> <PR> --title "<title>" --body-file <file>`. Step 2 of [Pull request](#pull-request) passes on the file first.

## Conflict

1. `gh pr view -R <repo> <PR> --json mergeable`. `UNKNOWN` repeats, up to 5 times. Still `UNKNOWN` after that is the stuck case.
2. `MERGEABLE` ends this section.
3. `CONFLICTING`: `git fetch origin`, then `git merge <base ref>` with `dangerouslyDisableSandbox: true`. An implementer resolves the conflicts. Commit the merge. Run the `installCommand` of the config with `dangerouslyDisableSandbox: true` when the `lockfile` of the config changed.
4. One verify round reads `git show --remerge-diff HEAD`. Then the gate and a push.
5. Run each step that the project instructions name for a resolved conflict.
6. Go to [Checks](#checks).

## Merge

1. `flow paused <issue> --root <main>` exits 0. Otherwise run it again with `--wait` as a background Bash, end the turn with no text, and continue on its exit.
2. `git rev-parse HEAD`, `git rev-parse origin/<branch>` and the reviewed head print one SHA. `git status --porcelain` prints nothing. A mismatch gets one verify round from the reviewed head to `HEAD`, the gate, a push and [Checks](#checks).
3. `gh pr merge -R <repo> <PR> --squash --match-head-commit <reviewed head>`. Never add `--delete-branch`. A refusal for a new conflict runs [Conflict](#conflict). Never push to a merged branch.
4. `flow phase <issue> merged`. Then `gh pr comment -R <repo> <PR> --body "Merged by the flow at <sha>: checks green, review record above."`
5. `gh pr view -R <repo> <PR> --json mergeCommit` gives the full `<merge sha>`. `gh run list -R <repo> --commit <merge sha> --event push --json databaseId,workflowName,status,conclusion,url` lists the runs that the merge push started. An empty list repeats, up to 5 times. Before each repeat, run `sleep 10` as a background Bash with `run_in_background: true`, end the turn with no text and list again on its exit. Still empty after that means no run. Run `gh run watch -R <repo> <id> --exit-status` for each unfinished run in turn, as a background Bash with `run_in_background: true`. End the turn with no text. After the last watch, list again and watch each new unfinished run. The step ends when a list shows no unfinished run, and that list gives the conclusions.
6. The conclusion of each run decides. No conclusion is a red `main`. None pauses the flow or reverts the PR.
   - `success` or `skipped`: it passes,
   - `cancelled` with a newer push run of the same workflow: it is superseded. `<base branch>` is `<base ref>` after its first `/`. `gh run list -R <repo> --workflow <workflowName> --event push --branch <base branch> --limit 1 --json databaseId,url` shows a newer run when its id is higher. The report names the newer run. Never rerun a cancelled run,
   - any other, such as `failure` or `cancelled` with no newer run: a failed deploy. The report names the run with its URL. A run of the `ownerQueue.deployWorkflow` of the config with a job that concluded `failure` already becomes an owner queue entry. Every other failed run, of any workflow, opens one issue that names the run URL and `<merge sha>`. Cleanup still runs.

## Cleanup

Steps 2 to 4 run with `dangerouslyDisableSandbox: true`.

1. `ExitWorktree` with `keep`. `remove` refuses after a squash merge.
2. From `<main>`: `git worktree remove <path>`, then `git branch -D <branch>`.
3. From `<main>`, with a Bash timeout of 600000 ms, and with the `lockfile`, the `installCommand` and the `mainCheckCommand` of the config:
   `flow locked main <issue> "git pull --ff-only || exit 10; git diff --quiet ORIG_HEAD HEAD -- <lockfile> || <installCommand> || exit 11; <mainCheckCommand>"`
4. The result:
   - `locked main done`: when `flow paused -` prints `allows #<n>`, run `flow unpause`.
   - exit 10 or 11, or `lock main held by ...`: the stuck case.
   - any other `locked main failed`: `main` is red. When `flow paused -` exits 0, run `flow pause "main red at <sha> after #<PR>"` and open the fix issue with the priority label of the config. Its Done when follows [Machine load](../start-issue/SKILL.md#machine-load). It reverts the PR unless the failure names a fix of up to about 20 lines. Then `flow allow <fix issue>`. When a pause exists already, `flow note red-main-again <issue> "main red at <sha> after #<PR>"`. When the paused line holds `allows #<issue>` for the merged issue itself, the fix did not help. The pause stays and this is the stuck case.
5. `flow release <issue>`. End the turn with one line: the PR URL and `merged`. After a merge, add one line for each deploy target that the project instructions name. The last list of [Merge](#merge) step 5 and `gh run view -R <repo> <id> --json jobs` decide it per job:
   - the target's job concluded `success`: the target holds the change. The line names the passed run and the live version check when the project names one,
   - the job failed: the target does not hold the change. The line names the failed job and the run URL,
   - the job was skipped or cancelled, or has no run: the target does not hold the change. The line says why, such as a release that has not happened yet or a newer run that superseded it.

## Judge

The judge is a new `judge` agent with `model: fable`. It gets the diff file, each finding as written, `review.md` and the issue number. It reads the code to confirm each finding. The main session never changes a verdict.

- `fix`: a confirmed break of a written rule, an unmet Done-when item or acceptance criterion, or a concrete failure with its trigger, caused by the branch. A confirmed finding in a file the diff changes with a fix of up to about 20 lines is also `fix`.
- `owner`: only a case of [Owner questions](../start-issue/SKILL.md#owner-questions).
- `drop`: everything else, with a one-line reason.

A reviewer brief gives the issue number, the two SHAs and the diff file. It carries the command of [Issue read](../start-issue/SKILL.md#issue-read), and the agent reads the issue only with it. It never says what was decided or lists dropped findings.

## Dependabot

A PR takes this section only when `gh pr view -R <repo> <PR> --json author,isCrossRepository` prints `author.login` `"app/dependabot"`, `author.is_bot` `true` and `isCrossRepository` `false`. Any other PR takes [Review](#review) and the sections after it, with the gate and `--match-head-commit`.

A Dependabot PR has no review and no gate. It passes `-` for `<issue>`. It first runs each check that the project instructions name for a dependency update PR. A named check passes when it exits 0. It prints the head that it read. Then the PR runs [Checks](#checks), [Merge](#merge) steps 1 and 3 and [Cleanup](#cleanup) steps 3 and 4, and no other step. It merges with a short `--body`. The head that a named check printed takes the place of `<reviewed head>` in Merge step 3. So the green checks, the named check and the merge hold one head. Without a named check the merge has no `--match-head-commit`. A `fail`, a conflict, `no checks reported`, a named check that does not exit 0 or a merge that is refused for a changed head leaves the PR open with no question. The turn ends with one line that names it.
