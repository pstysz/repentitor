---
name: flow-resume
description: Use when a flow worker continues an issue after a stop, a crash or a kill, such as `/flow:flow-resume 12`. Derives the step from the slot, git and the PR, never from the conversation.
argument-hint: <issue number>
---

# Resume an issue

The input is an issue number `<N>`. A resumed conversation is context only. The facts come from the commands below.

## Steps

1. Run `npm run --silent flow -- next <N>`. It prints `step <step>`, `worktree <path>` or `worktree -`, and `question <text>` when the slot holds one.
2. When it prints a worktree path and the session works elsewhere, call `EnterWorktree` with that `path`.
3. Run `npm run --silent flow -- phase <N>`. It records this session in the slot and keeps the phase.
4. When it printed a question, ask it again first. The question was lost with the old session.
5. Continue at the printed step:

| Step | Continue with |
|---|---|
| `start` | the start skill of the project with `<N>` |
| `plan` | the plan step, from the design and the plan in `.superpowers/` |
| `implement` | subagent-driven development from the first unchecked plan item. After the last item, run `npm run --silent flow -- phase <N> implemented` |
| `review` | the review of the PR skill |
| `pr` | the PR skill from its first step |
| `report` | the end report |
| `cleanup` | the cleanup of the merge skill |
| `owner` | one owner question. It names whether the printed worktree exists and the PR state from `gh pr list --head <branch> --state all`, with the branch from the line of `<N>` in `npm run --silent flow -- status` |

6. Never redo a step the facts show as done. When the facts and the conversation disagree, the facts win.
