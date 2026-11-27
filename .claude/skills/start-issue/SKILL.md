---
name: start-issue
description: Use when work on an issue starts, such as `/start-issue 112`. Checks the issue against work in progress, creates the worktree and branch, sets the board status and holds the fact tags of a plan.
argument-hint: <issue number>
---

# Start an issue

The input is an issue number. The session runs in the main checkout.

## Steps

1. Read the issue: `gh issue view <N> --json title,body,labels,milestone,comments`. Comments can add scope.
2. Read the work in progress: `git worktree list` and `gh issue list --state open --assignee @me --json number,title,body`. Judge conflicts between issue N and each of them as step 5 of Next work in [merge-pr](../merge-pr/SKILL.md) does, with its evidence line. A conflict is an owner question that follows `ask-owner`. It recommends waiting.
3. Check the base of the scope in `main`. Find each view, dialog, write path or function that the Scope of issue N extends or calls. When one is missing, find the open issue that builds it. Issue N needs a native "blocked by" link to that issue. A missing link is an owner question that follows `ask-owner`. It recommends adding the link and waiting. When no open issue builds it, that is an owner question too. It recommends the `waiting` label and waiting, per [Main session](../../../AGENTS.md#main-session).
4. Name the branch `<type>/<N>-<slug>`. The type is `feat` for a new capability, `fix` for a defect, `docs` for documents only and `chore` for harness and tools. The slug is 2 to 4 lower-case words from the title.
5. Run `node tools/start-issue.mjs <branch>` with `dangerouslyDisableSandbox: true`, because `git worktree add` fails inside the sandbox. Add `--dry-run` first when unsure.
6. The script refuses the issue and names the cause when the issue is closed, another login holds it, an open native "blocked by" link exists, the issue carries the `waiting` label, every slot of `flow.config.json` is held, the slot of the issue belongs to another branch, to a start that still runs or to a finished start with its worktree, or a worktree, a local branch, an origin branch or the board status In Progress already carries it. A refusal goes to the owner as it is. Never work around it.
7. Otherwise the script claims a slot of the issue with `tools/flow.mjs`. Then it fetches `origin`, creates the worktree from `origin/main` under the worktrees folder of `.claude/`, runs `npm ci`, assigns the issue and sets its board Status to In Progress. A failed start keeps the slot. A rerun with the same branch continues once the failed start has ended. A claim frees the slot of a start whose process has ended and whose branch has no worktree.
8. Call `EnterWorktree` with `path` set to the printed path. `EnterWorktree` with `name` creates a branch named `worktree-...`, so use `path`.
9. Start the work with `superpowers:brainstorming`. The plan goes in the issue or in the gitignored `.superpowers/` folder. It is never committed. See `docs/roadmap.md`.

## Plans

Stage plans tag every fact they rest on, one line each.

- `documented:` path and line, then the fact.
- `measured:` the command and what it printed, then the fact.
- `assumed:` the fact and what rests on it.

A load-bearing `assumed:` fact does not stay in a finished plan.
Measure it, ask it as a question, or end it with `(not load-bearing: <reason>)`.
