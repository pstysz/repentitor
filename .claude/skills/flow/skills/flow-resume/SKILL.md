---
name: flow-resume
description: Use when a flow worker continues an issue after a stop, a crash or a kill, such as `/flow:flow-resume 12`. Derives the step from the slot, git and the PR, never from the conversation.
argument-hint: <issue number>
---

# Resume an issue

The input is an issue number `<N>`. A resumed conversation is context only. The facts come from the commands below.

## Steps

1. Run `npm run --silent flow -- next <N>`. It prints `step <step>`, `worktree <path>` or `worktree -`, `branch <branch>`, `pr <state>`, and `question <JSON>` when the slot holds one.
2. When it prints a worktree path and the session works elsewhere, call `EnterWorktree` with that `path`.
3. Run `npm run --silent flow -- phase <N>`. It records this session in the slot and keeps the phase.
4. When it printed a question, the slot shows it unanswered: write the printed JSON to a file, run `npm run --silent flow -- ask <N> <file>` and end the turn.
5. Continue at the printed step:

| Step | Continue with |
|---|---|
| `start` | the Start section of `start-issue` with `<N>` |
| `plan` | the Plan section of `start-issue`, from the plan the planner already wrote |
| `implement` | the Implement section of `start-issue`, from the first unchecked plan item |
| `review` | the Review section of `land-branch` |
| `pr` | the Pull request section of `land-branch` |
| `checks` | the Checks section of `land-branch` |
| `cleanup` | the Cleanup section of `land-branch` |
| `owner` | one owner question. It names the printed branch, the printed PR state and whether the printed worktree exists |

6. Never redo a step the facts show as done. When the facts and the conversation disagree, the facts win.
