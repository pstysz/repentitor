---
name: task-end-report
description: Use when the work of an issue or a branch is done and the owner decides the next step (commit, PR, merge).
---

# End a task

## Before the report

1. `git fetch origin`. Move the branch onto `origin/main`, so the end question approves the final text. Skip this when `git merge-base --is-ancestor origin/main HEAD` exits 0 or `git ls-remote --exit-code --heads origin <branch>` exits 0.
   - No commits on the branch, so `git merge-base --is-ancestor HEAD origin/main` exits 0: `git merge --ff-only origin/main` with `dangerouslyDisableSandbox: true`. It refuses and changes nothing when uncommitted work touches a file that `main` changed.
   - Commits and no uncommitted work: the [rebase](../open-pr/SKILL.md#rebase) of `open-pr`.
   - Otherwise, or after a refusal, the report says that `main` moved. `open-pr` rebases after the commit.
2. `npm run check` passes.
3. The [review rounds](../open-pr/SKILL.md#review-rounds) of `open-pr` have run.

## Report

Print the report as text before the question, in the owner's language. It has three parts in this order.

1. Summary of changes for a reader who knows neither the code nor the context. It says what the app, the data or the workflow now does differently, and why it matters. A file name or term appears only with a plain explanation.
2. Review findings in four groups: fixed, rejected, open and closed. Each has a one-line reason. It states the pools and the rounds of each.
3. Extra information that helps the owner: risks, follow-ups, what stayed out of scope.

## Question

The [owner questions](../open-pr/SKILL.md#owner-questions) of the review rounds come first. The action question comes in its own later call. When an answer moves a finding to another group, the report is printed again first. When the owner picks a new pool, the action question waits until that review ends and the report is printed again. After `stop`, the action question is not asked.

1. Ask one `AskUserQuestion` with `multiSelect: true` and the options `Commit`, `Open PR` and `Merge when ready`.
2. Each option's `description` holds the exact text that action publishes. `preview` is not used. It works only for single-select.
3. `Commit` shows the exact commit title and body, and the files it takes with their changed line counts. When a PR exists, the commit is also pushed as in `open-pr` step 7. The option then says so. It also shows the PR comment with the review record. When the commit makes the PR description wrong, the option also shows the new description.
4. `Open PR` shows the exact PR title, description and PR comment with the verification evidence and the review record, and the branch.
5. `Merge when ready` shows the squash commit subject on `main`. It is the PR title followed by ` (#<PR>)`. Before the PR exists, `<PR>` stays a placeholder. The option also says what follows: the linked issue closes when there is one, the worktree and the branch are removed.
6. The descriptions show the concrete text only. They never explain what a commit, a PR or a merge is.
7. Offer only the actions not yet done. When only `Merge when ready` remains, the second option is `Wait`.
8. Selecting `Wait` cancels every other selection.
9. When a PR exists, the question text ends with the link `<PR URL>/files`.

## After the answer

1. Actions run in the order commit, `open-pr`, `merge-pr`. Their text follows `commit-changes`.
2. A selection that lacks a step it depends on publishes nothing. The session names the missing step and asks again.
3. `Merge when ready` is the merge approval. The merge happens only when `merge-pr` allows it.
4. A later step can change a text the owner approved, for example a rebase, a rerun review or a fix after a failed check. Then the approval lapses and the question repeats with the new text.
5. After the selected actions finish, the question repeats with the actions not yet done. It does not repeat when the owner chose `Wait` or everything is done.
