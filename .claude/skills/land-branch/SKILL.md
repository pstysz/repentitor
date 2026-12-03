---
name: land-branch
description: Use when the work of a branch is committed and ready to land, from `start-issue` or for a branch without an issue. Reviews, gates, opens the PR, waits for CI, merges and cleans up with no owner pick.
---

# Land a branch

`<issue>` is the issue number of the branch, or `-` for a branch without one. `<PR>` is the PR number. `<main>` is the folder of the main checkout. Every `flow` call is `node <main>/tools/flow/flow.mjs`, so a branch cut before a CLI change still runs the current CLI. A branch without an issue skips each `phase` call and the `release`.

The main session dispatches and decides. It never edits a file. Each code change goes to one `implementer` agent with the finding lines, the worktree path and the check to pass. The session then commits its work with a message that follows `commit-changes`.

A merge needs no owner approval. The owner chose this on 2026-12-02 and 2026-12-03. Owner questions follow [Owner questions](../start-issue/SKILL.md#owner-questions).

## Review

1. `git status --porcelain` prints nothing. `git fetch origin`. When `origin/<branch>` does not exist and `git merge-base --is-ancestor origin/main HEAD` exits 1, run `git rebase origin/main` with `dangerouslyDisableSandbox: true`. A pushed branch is never rebased.
2. Write the diff from `git merge-base origin/main HEAD` to `HEAD` with `git diff --output=<scratchpad file>`.
3. Run the review set in parallel, each a fresh agent that makes no edits:
   - the `reviewer` agent, always,
   - `/security-review` in a `general-purpose` agent when `firestore.rules`, `functions/` or sign-in change,
   - `/impeccable critique` in a `general-purpose` agent when files under `app/src/` that render UI change.
4. A round without findings needs no judge. Otherwise the [judge](#judge) gives each finding a verdict.
5. Every `fix` verdict goes to one implementer in one brief. Then one verify round: the `reviewer` agent alone on the diff from the round's head to `HEAD`, then the judge when it reports a finding. It answers `resolved` or `not resolved` for each `fix` finding and reports new defects only on changed lines.
6. A `fix` still open after the verify round gets one more implementer brief and one more verify round. Still open after that is the stuck case of [Owner questions](../start-issue/SKILL.md#owner-questions).
7. The last round's head is the reviewed head. Write `review.md` in the worktree's `.superpowers` folder: the reviewed head, each round with its two SHAs and reviewers, and one line per finding with its source, verdict, reason and state.

## Gate

1. Run `flow gate` in one Bash call with a timeout of 600000 ms and `dangerouslyDisableSandbox: true`. It prints `gate pass <sha>`, `gate pass <sha> reused` or `gate fail <sha>`.
2. `gate fail` goes to an implementer with the failing output, then a verify round as in [Review](#review) step 5, then the gate again. The second failed fix of one check is the stuck case.
3. `flow phase <issue> reviewed`.

## Pull request

1. Write the title and the description to `pr-title.txt` and `pr-body.md` in `.superpowers`. They follow `commit-changes`. A branch with an issue ends its description with `Closes #<issue>`.
2. `gitleaks stdin --ignore-gitleaks-allow --config <cfg> < pr-body.md` passes. `<cfg>` is `<main>/private/gitleaks.toml` when it exists, else `.gitleaks.toml`.
3. `git push origin <branch>`. Every push takes this form. The sandbox cannot write an upstream, so `-u` fails.
4. `gh pr create --head <branch> --title "<title>" --body-file <file>`. Then `flow phase <issue> pr-open`.
5. Post `review.md` and the gate line as one PR comment.

## Checks

1. Run `gh pr checks <PR> --watch --fail-fast` as a background Bash with `run_in_background: true`. End the turn with no text. On its exit, `gh pr checks <PR> --json name,bucket,link` decides:
   - every bucket `pass` or `skipping`: go to [Merge](#merge),
   - a `pending` bucket: start the watch again,
   - a `fail` bucket: `gh run view <run> --log-failed` goes to an implementer. `<run>` is the run id in the `link` (`.../actions/runs/<id>/job/<id>`). Then the verify round, the gate and a push, and the watch again. The second failed fix of one check is the stuck case,
   - a `cancel` bucket: `gh run rerun <run>`, then the watch again. A second `cancel` of one check is the stuck case,
   - `no checks reported` after a push: run [Conflict](#conflict). After 3 watches with no checks, push one empty commit. The empty commit gets the gate and becomes the reviewed head. Still none is the stuck case.
2. A commit that changes what the PR title or description says updates both files and runs `gh pr edit <PR> --title "<title>" --body-file <file>`. Step 2 of [Pull request](#pull-request) passes on the file first.

## Conflict

1. `gh pr view <PR> --json mergeable`. `UNKNOWN` repeats, up to 5 times. Still `UNKNOWN` after that is the stuck case.
2. `MERGEABLE` ends this section.
3. `CONFLICTING`: `git fetch origin`, then `git merge origin/main` with `dangerouslyDisableSandbox: true`. An implementer resolves the conflicts. Commit the merge. Run `npm ci` with `dangerouslyDisableSandbox: true` when `package-lock.json` changed.
4. One verify round reads `git show --remerge-diff HEAD`. Then the gate and a push.
5. Temporary step: when `gh issue view 510 --json state` shows `OPEN`, run `gh issue comment 510 --body "<PR URL>"` and `gh issue edit 510 --remove-label waiting`.
6. Go to [Checks](#checks).

## Merge

1. `flow paused <issue> --root <main>` exits 0. Otherwise run it again with `--wait` as a background Bash, end the turn with no text, and continue on its exit.
2. `git rev-parse HEAD`, `git rev-parse origin/<branch>` and the reviewed head print one SHA. `git status --porcelain` prints nothing. A mismatch gets one verify round from the reviewed head to `HEAD`, the gate, a push and [Checks](#checks).
3. `gh pr merge <PR> --squash --match-head-commit <reviewed head>`. Never add `--delete-branch`. A refusal for a new conflict runs [Conflict](#conflict). Never push to a merged branch.
4. `flow phase <issue> merged`. Then `gh pr comment <PR> --body "Merged by the flow at <sha>: checks green, review record above."`

## Cleanup

Steps 2 to 4 run with `dangerouslyDisableSandbox: true`.

1. `ExitWorktree` with `keep`. `remove` refuses after a squash merge.
2. From `<main>`: `git worktree remove <path>`, then `git branch -D <branch>`.
3. From `<main>`, with a Bash timeout of 600000 ms:
   `node tools/flow/flow.mjs locked main <issue> "git pull --ff-only || exit 10; git diff --quiet ORIG_HEAD HEAD -- package-lock.json || npm ci || exit 11; npm run check"`
4. The result:
   - `locked main done`: when `flow paused -` prints `allows #<n>`, run `flow unpause`.
   - exit 10 or 11, or `lock main held by ...`: the stuck case.
   - any other `locked main failed`: `main` is red. When `flow paused -` exits 0, run `flow pause "main red at <sha> after #<PR>"` and open the fix issue with the `priority` label. It reverts the PR unless the failure names a fix of up to about 20 lines. Then `flow allow <fix issue>`. When a pause exists already, `flow note red-main-again <issue> "main red at <sha> after #<PR>"`. When the paused line holds `allows #<issue>` for the merged issue itself, the fix did not help. The pause stays and this is the stuck case.
5. `flow release <issue>`. End the turn with one line: the PR URL and `merged`.

## Judge

The judge is a new `general-purpose` agent with `model: fable`. It makes no edits. It gets the diff file, each finding as written, `review.md` and the issue number. It reads the code to confirm each finding. The main session never changes a verdict.

- `fix`: a confirmed break of a written rule, an unmet Done-when item or acceptance criterion, or a concrete failure with its trigger, caused by the branch. A confirmed finding in a file the diff changes with a fix of up to about 20 lines is also `fix`.
- `owner`: only a case of [Owner questions](../start-issue/SKILL.md#owner-questions).
- `drop`: everything else, with a one-line reason.

A reviewer brief gives the issue number, the two SHAs and the diff file. It never says what was decided or lists dropped findings.

## Dependabot

A Dependabot PR has no review and no gate. It passes `-` for `<issue>`. It runs [Checks](#checks), [Merge](#merge) steps 1 and 3 and [Cleanup](#cleanup) steps 3 and 4, and no other step. It merges with a short `--body` and no `--match-head-commit`. A `fail`, a conflict or `no checks reported` leaves the PR open with no question. The turn ends with one line that names it.
