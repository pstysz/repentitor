---
name: task-end-report
description: Use when the work of an issue or a branch is done and the owner decides the next step (PR, merge).
---

# End a task

## Before the report

1. All work is committed, as in the [Commits](../open-pr/SKILL.md#commits) of `open-pr`. `git status --porcelain` prints nothing.
2. `HEAD` is the reviewed head of the [record](../open-pr/SKILL.md#record). Otherwise follow the [Review](../open-pr/SKILL.md#review) of `open-pr`. Its rounds start with the rebase and `npm run check`.

## Report

The report is printed in the chat before every action question, in the owner's language. The question never appears without it. The reader knows neither the code nor the context. A file name or term appears only with a plain explanation.

Layout:

- A `---` line separates the parts. Each part has a heading such as `## 1 · <name>`.
- Inside parts 2 to 6, every item is a bullet. A blank line follows each bullet.
- Labels such as Before, After, Defect and Reason are written in the owner's language.

The parts, in this order:

1. **What changes after the merge.** No bullets in this part. Each area of the app, the data or the workflow starts with its own line `**▸ <area>**`. A blank line, then a `Before:` line, then its text as a blockquote with one sentence per `>` line. A blank line, then an `After:` line and its blockquote the same way. A blank line before the next area.
2. **Decisions.** One bullet per decision: the choice in bold, then its reason.
3. **Gains and losses.** Three bullets: gain, loss, risk.
4. **Review.** A first bullet with the rounds, the reviewed head and the open count. Then one bullet per group: fixed, dropped, open and closed. Dropped findings are grouped by reason. Each finding has a bold title and two nested bullets. The first says what was wrong, where and what breaks. The second gives the fix or the reason.
5. **Out of scope.** One bullet per item and what follows from it.
6. **Texts.** The exact PR title, and the description in a fenced block as it will be published. The description becomes the commit body on `main`. When a PR exists, its link `<PR URL>/files`. Then the verification evidence that the PR comment will hold.

## Question

The [owner questions](../open-pr/SKILL.md#owner-questions) of the review come first. The action question comes in its own later call. After a fix answer, the verify round runs and the report is printed again first. After `stop`, the action question is not asked.

1. Ask one `AskUserQuestion` with `multiSelect: true` and the [options](#options) `Open PR` and `Merge when ready`.
2. Offer only the actions not yet done. When only `Merge when ready` remains, the second option is `Wait`.
3. Selecting `Wait` cancels every other selection.

## Options

Each option's `description` is one line. The full texts are in the report.

1. `Open PR`: the PR title and the branch.
2. `Merge when ready`: the squash commit subject on `main`, which is the PR title followed by ` (#<PR>)`. Before the PR exists, `<PR>` stays a placeholder. Then what follows: the linked issue closes when there is one, and the worktree and the branch are removed.
3. The descriptions never explain what a PR or a merge is.

## After the answer

1. Actions run in the order `open-pr`, `merge-pr`. Their text follows `commit-changes`.
2. A selection that lacks a step it depends on publishes nothing. The session names the missing step and asks again.
3. `Merge when ready` is the merge approval. The merge happens only when `merge-pr` allows it.
4. A later commit can make the PR title or description wrong. Then the approval lapses. The [Commits](../open-pr/SKILL.md#commits) of `open-pr` update the PR text. The report is printed again with the new texts and the question repeats.
5. After the selected actions finish, the question repeats with the actions not yet done. It does not repeat when the owner chose `Wait` or everything is done.
