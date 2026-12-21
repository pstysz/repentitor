---
name: flow-resume
description: Use when a flow worker continues an issue after a stop, a crash or a kill, such as `/flow:flow-resume 12`. Derives the step from the slot, git and the PR, never from the conversation.
argument-hint: <issue number>
---

# Resume an issue

The input is an issue number `<N>`. After a worker gave its slot back, the owner answer to its stored question follows the number. A resumed conversation is context only. The facts come from the commands below. `<main>` is the folder of the main checkout. The config is `flow.config.json` in `<main>`. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of the config.

## Steps

1. Run `flow next <N>`. It prints `step <step>`, `worktree <path>` or `worktree -`, `branch <branch>` and `pr <state>`. Then it prints `answer <text>` when the record stores an owner answer, else `question <JSON>` when it stores a question.
2. When it prints a worktree path and the session works elsewhere, call `EnterWorktree` with that `path`.
3. Run `flow phase <N>`. It records this session in the slot and keeps the phase.

When `flow next` printed an `answer` line, the owner answered the stored question while the worker had no slot. Run `flow answered <N>`. Post the record of the question in `<planDir>/<N>-question.json` and the answer as [Owner questions](../start-issue/SKILL.md#owner-questions) of `flow:start-issue` says. Then continue at step 6 with that answer. Steps 4 and 5 run only without an `answer` line.
4. When it printed a question, the slot shows it unanswered: write the printed JSON to `<planDir>/<N>-question.json`, run `flow ask <N> <planDir>/<N>-question.json` and end the turn.
5. When `flow next` printed no question and the issue lacks the planning label of the config, read the issue with [Issue read](../start-issue/SKILL.md#issue-read) of `flow:start-issue`. An open owner question is a comment that asks the owner for an answer or an action, with no later comment that records the answer or the action. When one exists, write the latest one as AskUserQuestion input under the `questionSkill` of the config to `<planDir>/<N>-question.json`. Run `flow ask <N> <file>` and end the turn. When none exists, the issue carries `labels.question` of the config, `<planDir>/<N>-question.json` exists in the worktree and no comment records an answer to that question: run `flow ask <N> <planDir>/<N>-question.json` and end the turn.

In steps 4 and 5, when `flow ask` prints a line that starts with `deferred`, end the turn. `flow ask` already removed the slot record. The assignee, the board status and the worktree stay. When the answer arrives after a `flow ask` in step 4 or 5 that printed no `deferred` line, run `flow answered <N>`, then post the record as [Owner questions](../start-issue/SKILL.md#owner-questions) of `flow:start-issue` says.

6. Continue at the printed step:

| Step | Continue with |
|---|---|
| `start` | the Start section of `flow:start-issue` with `<N>` |
| `plan` | the Plan section of `flow:start-issue`, from the plan the planner already wrote |
| `implement` | the Implement section of `flow:start-issue`, from the first unchecked plan item |
| `review` | the Review section of `flow:land-branch` |
| `pr` | the Pull request section of `flow:land-branch` |
| `checks` | the Checks section of `flow:land-branch` |
| `cleanup` | the Cleanup section of `flow:land-branch` |
| `owner` | one owner question. It names the printed branch, the printed PR state and whether the printed worktree exists |

An issue with the planning label of the config continues at the Stage planning section of `flow:start-issue` for the steps `plan` and `implement`. When `flow next` printed no question, read the issue with Issue read of `flow:start-issue` and continue at the step of that section that the facts give:

- The latest record of an approval question on the issue is an approval: step 4, with the draft that `<planDir>/<N>-question.json` names. Post no second record. Draft nothing and ask nothing.
- That record asks for changes or rejects the draft: step 5, with the answer of that record. Post no second record. A new `general-purpose` agent revises the draft when the first agent is gone.
- No record, and `<planDir>/<N>-question.json` exists in the worktree: step 3, with the draft that the file names.
- Otherwise: step 1.

Step `start` reruns the Start section as for any issue.

7. Never redo a step the facts show as done. When the facts and the conversation disagree, the facts win.
