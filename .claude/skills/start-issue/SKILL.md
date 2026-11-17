---
name: start-issue
description: Use when work on an issue starts. Checks dependencies, creates the worktree and branch, sets the board status and holds the fact tags of a plan.
---

# Start an issue

## Steps

1. Check that every item under "Depends on" in the issue is closed. Stop if one is open.
2. From the main checkout run `node tools/start-issue.mjs <type>/<issue>-<slug>`. Add `--dry-run` first when unsure. The run without `--dry-run` uses `dangerouslyDisableSandbox: true`, because `git worktree add` fails inside the sandbox. The owner approves the prompt.
3. The script fetches `origin`, creates the worktree from `origin/main` under the worktrees folder of `.claude/` and runs `npm ci`.
4. The script assigns the issue and sets its board Status to In Progress.
5. Call `EnterWorktree` with `path` set to the printed path. `EnterWorktree` with `name` creates a branch named `worktree-...`, so use `path`.
6. Write the plan in the issue or in the gitignored `.superpowers/` folder. It is never committed. See `docs/roadmap.md`.

## Plans

Stage plans tag every fact they rest on, one line each.

- `documented:` path and line, then the fact.
- `measured:` the command and what it printed, then the fact.
- `assumed:` the fact and what rests on it.

A load-bearing `assumed:` fact does not stay in a finished plan.
Measure it, ask it as a question, or end it with `(not load-bearing: <reason>)`.
