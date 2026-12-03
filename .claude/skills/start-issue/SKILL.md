---
name: start-issue
description: Use when work on an issue starts, such as `/start-issue 112`. Checks the issue against work in progress, creates the worktree and branch, sets the board status, holds the fact tags of a plan and runs the plan judge.
argument-hint: <issue number>
---

# Start an issue

The input is an issue number. The session runs in the main checkout.

## Steps

1. Read the issue: `gh issue view <N> --json title,body,labels,milestone,comments`. Comments can add scope.
2. Run `npm run --silent flow -- next <N>`. When it prints `step start`, the orchestrator already judged the conflicts and this step ends. An error or another step means the check runs. Read the work in progress: `git worktree list` and `gh issue list --state open --assignee @me --json number,title,body`. Judge conflicts between issue N and each of them as [Conflicts](../flow/skills/flow-orchestrate/SKILL.md#conflicts) of `flow-orchestrate` does, with its evidence line. A conflict is an owner question that follows `ask-owner`. It recommends waiting. When issue N has the `priority` label and the other work lacks it, issue N starts with no question, per that section.
3. Check the base of the scope in `main`. Find each view, dialog, write path or function that the Scope of issue N extends or calls. When one is missing, find the open issue that builds it. Issue N needs a native "blocked by" link to that issue. A missing link is an owner question that follows `ask-owner`. It recommends adding the link and waiting. When no open issue builds it, that is an owner question too. It recommends the `waiting` label and waiting, per [Main session](../../../AGENTS.md#main-session).
4. Name the branch `<type>/<N>-<slug>`. The type is `feat` for a new capability, `fix` for a defect, `docs` for documents only and `chore` for harness and tools. The slug is 2 to 4 lower-case words from the title. When step 2 printed `step start`, the branch is the one that `next` printed.
5. Run `node tools/flow/start-issue.mjs <branch>` with `dangerouslyDisableSandbox: true`, because `git worktree add` fails inside the sandbox. Add `--dry-run` first when unsure.
6. The script refuses the issue and names the cause when the issue is closed, another login holds it, an open native "blocked by" link exists, the issue carries the `waiting` label, a pause of the flow exists that does not allow the issue, every slot of `flow.config.json` is held, the slot of the issue belongs to another branch, to a start that still runs or to a ready start without its worktree. On a new start, a worktree, a local branch, an origin branch or the board status In Progress already carries the issue. A start in the existing worktree of the issue's own branch continues instead. Besides the causes above, it refuses there when another branch carries the issue, another live session works in that worktree, or the session state is unknown. A refusal goes to the owner as it is. Never work around it.
7. Otherwise the script claims a slot of the issue with `tools/flow/flow.mjs`. Then it fetches `origin`, creates the worktree from `origin/main` under the worktrees folder of `.claude/` and runs the `worktreeSetup` command of `flow.config.json` with `FLOW_SLOT` set to the slot number. That command runs `npm ci` and writes the emulator slot file `.emulator-slot.json`. Then the script assigns the issue and sets its board Status to In Progress. A failed start keeps the slot. A rerun with the same branch continues once the failed start has ended. A claim frees the slot of a start whose process has ended and whose branch has no worktree. When the worktree of the issue's own branch exists and no other live session works in it, the script continues there and prints `continued`.
8. Call `EnterWorktree` with `path` set to the printed path. `EnterWorktree` with `name` creates a branch named `worktree-...`, so use `path`. After a `continued` start, run `/flow:flow-resume <N>` instead of step 9.
9. Start the work with `superpowers:brainstorming`, then `superpowers:writing-plans`. The design and the plan go in the gitignored `.superpowers/` folder, never in the default `superpowers` folder of a skill. They are never committed. See `docs/roadmap.md`. The [plan judge](#plan-judge) replaces the approach pick, the design approval and the plan approval of both skills. When the judge passes the plan, run `node tools/flow/flow.mjs phase <N> planned`. Implementation starts after that. After the last plan task, run `node tools/flow/flow.mjs phase <N> implemented`.

## Plans

Stage plans tag every fact they rest on, one line each.

- `documented:` path and line, then the fact.
- `measured:` the command and what it printed, then the fact.
- `assumed:` the fact and what rests on it.

A load-bearing `assumed:` fact does not stay in a finished plan.
Measure it, ask it as a question, or end it with `(not load-bearing: <reason>)`.

## Plan judge

The plan judge is a new `general-purpose` agent with `model: fable`. It makes no edits. It gets the issue number, the plan path, the design path and the draft owner questions. It reads the issue body and comments with `gh issue view <N> --json title,body,comments`. It gets no summary of the session. The main session never changes a verdict.

The judge passes a plan when all of these hold:

- No load-bearing `assumed:` fact is left.
- Every Done-when item maps to a plan item.
- The plan touches only the files in Owns or names each extra file.
- No choice of the owner kind is left open.

A choice about internal structure gets the judge's verdict with its reason. A choice that changes user-visible behaviour, data, cost, security or scope also gets the judge's verdict when one of these settles it:

- a document line, such as a spec, an ADR, `docs/architecture.md` or `DESIGN.md`,
- a recorded owner answer on a like case,
- a public standard,
- the current behaviour of `main`.

That verdict names the option, the source and its location. The session copies it into one English comment on the issue.

A choice of the owner kind is an owner question under [ask-owner](../ask-owner/SKILL.md). It is a choice that:

- weakens security, such as a run outside the sandbox or wider access,
- changes the scope of the issue,
- contradicts a line of a spec, an ADR or `docs/architecture.md`,
- deletes a resource in production,
- sets a look that needs a mockup,
- or has no source that settles it.

The first five stay owner questions when a source settles them. The judge checks that each draft question can be answered from the dialog alone. The owner chose this boundary on 2026-12-02.

The order:

1. The session writes the plan.
2. The judge checks the plan and names each owner-kind choice.
3. The session drafts the owner-kind questions.
4. The judge checks the drafts.
5. The session asks them in `ask-owner` calls.
6. The answers go in the plan.
7. The judge runs once more.

A pass at step 2 ends the order there. A step 2 run that meets the first three conditions and names an owner-kind choice is not a fail. The order goes on to step 3.

A fail sends the plan back. The session revises it and the judge runs again. The third failed run in a row is one owner question. Every run counts, the draft check and the run after the answers too. A step 2 run that only names owner-kind choices does not count as a failed run.

A section Judge at the end of the plan holds the verdict lines as written.

A stage spec, stage issue drafts and mockups stay owner approvals. A branch without an issue keeps the owner approval of its design and plan.

## Stuck

The worker stops and asks the owner under [ask-owner](../ask-owner/SKILL.md) in one of three cases:

- A check cannot pass without weakening a test.
- Two fixes of the same check failed.
- The turns of one phase passed `maxTurns` of `flow.config.json`. The heartbeat hook then reminds the worker once.

Asking is a valid outcome, never a failure. After the answer the worker posts the record that the hook asks for, in English.
