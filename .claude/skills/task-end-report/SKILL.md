---
name: task-end-report
description: Use when the work of an issue or a branch is done and the owner decides the next step (PR, merge).
---

# End a task

## Before the report

1. All work is committed, as in the [Commits](../open-pr/SKILL.md#commits) of `open-pr`. `git status --porcelain` prints nothing.
2. `HEAD` is the reviewed head of the [record](../open-pr/SKILL.md#record). Otherwise follow the [Review](../open-pr/SKILL.md#review) of `open-pr`. Its rounds start with the rebase and `npm run check`.

## Report

Print the report as text before the question, in the owner's language. It has three parts in this order.

1. Summary of changes for a reader who knows neither the code nor the context. It says what the app, the data or the workflow now does differently, and why it matters. A file name or term appears only with a plain explanation.
2. Review findings in four groups: fixed, dropped, open and closed. Each has a one-line reason. It states the number of rounds and the reviewed head.
3. Extra information that helps the owner: risks, follow-ups, what stayed out of scope.

## Question

The [owner questions](../open-pr/SKILL.md#owner-questions) of the review come first. The action question comes in its own later call. After a fix answer, the verify round runs and the report is printed again first. After `stop`, the action question is not asked.

1. Ask one `AskUserQuestion` with `multiSelect: true` and the [options](#options) `Open PR` and `Merge when ready`.
2. Offer only the actions not yet done. When only `Merge when ready` remains, the second option is `Wait`.
3. Selecting `Wait` cancels every other selection.
4. When a PR exists, the question text ends with the link `<PR URL>/files`.

## Options

1. Each option's `description` holds the exact text that action publishes. `preview` is not used. It works only for single-select.
2. `Open PR` shows the exact PR title, description and PR comment with the verification evidence and the review record, and the branch.
3. `Merge when ready` shows the squash commit subject on `main`. It is the PR title followed by ` (#<PR>)`. Before the PR exists, `<PR>` stays a placeholder. The option also says what follows: the linked issue closes when there is one, the worktree and the branch are removed.
4. The descriptions show the concrete text only. They never explain what a PR or a merge is.

## After the answer

1. Actions run in the order `open-pr`, `merge-pr`. Their text follows `commit-changes`.
2. A selection that lacks a step it depends on publishes nothing. The session names the missing step and asks again.
3. `Merge when ready` is the merge approval. The merge happens only when `merge-pr` allows it.
4. A later commit can make the PR title or description wrong. Then the approval lapses and the question repeats with the new text.
5. After the selected actions finish, the question repeats with the actions not yet done. It does not repeat when the owner chose `Wait` or everything is done.
