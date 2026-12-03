---
name: start-issue
description: Use when work on an issue starts, such as `/start-issue 112`. Starts the worktree, has a planner write the plan, runs the plan judge, implements with subagents, then hands over to `land-branch`.
argument-hint: <issue number>
---

# Start an issue

The input is an issue number `<N>`. The session starts in the main checkout `<main>`. Every `flow` call is `node <main>/tools/flow/flow.mjs`.

The main session dispatches agents and decides. It never writes the plan or code. It reads agent reports, not whole files. Each agent gets the issue number, the worktree path and the paths it needs, never a summary of the session.

## Start

1. `gh issue view <N> --json title,body,labels,comments`. Comments can add scope.
2. `flow next <N>`. When it prints `step start`, the orchestrator judged the conflicts and the branch is the printed one. Otherwise judge conflicts as [Conflicts](../flow/skills/flow-orchestrate/SKILL.md#conflicts) of `flow-orchestrate` does. A conflict ends the start with `flow note skip <N> "<reason>" "<evidence>"` and no question. An issue with the `priority` label starts past work without it.
3. A new read-only `Explore` agent reads the issue and `<main>`. It reports a missing base: a view, write path or function the Scope needs that `main` lacks. A missing base that an open issue `<M>` builds gets `gh issue edit <N> --add-blocked-by <M>` and `flow release <N>`. The start ends. A missing base with no issue gets a new backlog issue first, then the same link.
4. Name the branch `<type>/<N>-<slug>`: `feat` for a new capability, `fix` for a defect, `docs` for documents only, `chore` for harness and tools, `ci` for workflows. The slug is 2 to 4 lower-case words from the title.
5. `node tools/flow/start-issue.mjs <branch>` with `dangerouslyDisableSandbox: true`. A refusal ends the start and is printed as it is. Never work around it.
6. `EnterWorktree` with `path` set to the printed path. After a `continued` start, run `/flow:flow-resume <N>` instead of the next sections.

## Plan

1. A new `general-purpose` agent with `model: opus` is the planner. It reads the issue, the docs the issue links and the code its Scope touches. It writes the plan to `.superpowers/<N>-plan.md` in the worktree and edits nothing else. The plan has checkable tasks with files and tests, a Done-when map and the fact tags of [Plans](#plans).
2. The [plan judge](#plan-judge) checks the plan. A fail goes back to the same planner with the judge's lines, then the judge runs once more. A second fail is the stuck case of [Owner questions](#owner-questions).
3. `flow phase <N> planned`.

## Implement

1. Run `superpowers:subagent-driven-development` on the plan with these limits. One `implementer` agent per task, or per group of small tasks on the same files. It works with TDD and runs the tests it touches. No per-task spec or quality review runs, because [land-branch](../land-branch/SKILL.md#review) reviews the whole branch once.
2. The session commits after each task. The message follows `commit-changes`. It ticks the task in the plan.
3. A task report with a failing check goes back to its implementer up to twice. The second failed fix of one check is the stuck case.
4. `flow phase <N> implemented`. Then run `land-branch`.

## Plans

Every fact a plan rests on carries one tag:

- `documented:` path and line, then the fact.
- `measured:` the command and what it printed, then the fact.
- `assumed:` the fact and what rests on it.

A load-bearing `assumed:` fact does not stay in a finished plan. The planner measures it or ends it with `(not load-bearing: <reason>)`.

## Plan judge

A new `general-purpose` agent with `model: fable` that makes no edits. It gets the issue number and the plan path, and reads the issue with its comments itself. The session never changes a verdict.

It passes a plan when:

- no load-bearing `assumed:` fact is left,
- every Done-when item maps to a task,
- the plan touches only the files in Owns or names each extra file,
- each open choice has a verdict.

The judge settles every choice itself. It takes the option that a spec, an ADR, `docs/architecture.md`, `DESIGN.md`, a recorded owner answer, a public standard or the current behaviour of `main` supports. Without such a source it takes the planner's recommendation. Each verdict names the option and its source. The session posts the verdicts as one English comment on the issue. The plan ends with a section Judge that holds the verdict lines.

## Owner questions

The agent takes its own recommendation and records it on the issue. The owner chose this on 2026-12-03. A question to the owner, under `ask-owner`, comes only:

- before a delete in production,
- before a setting that weakens security, such as wider access or a run outside the sandbox,
- before a paid run above the limits of the cost guard,
- after a classifier block,
- in the stuck case: a check cannot pass without weakening a test, the second failed fix of one check, past `maxTurns` of `flow.config.json`, any step of `start-issue` or `land-branch` that names the stuck case, or a failure of the flow itself: a `tick` or `watch` failure, an unknown session state, a worker the tick reports as stalled, busy with a stale heartbeat or gone after 2 respawns, or a resume that `flow next` sends to `owner`.

Asking is a valid outcome in these cases. A worker never calls AskUserQuestion itself. It writes the AskUserQuestion input JSON under `ask-owner` to `.superpowers/<N>-question.json`, runs `flow ask <N> .superpowers/<N>-question.json` and ends its turn. The answer arrives as the next message. Then post a short English record of the question and the answer on the issue with `gh issue comment`. The owner writes no comment. Scope that the issue lacks goes to a new backlog issue, never into the branch and never to a question.

A stage spec, the issue drafts of a stage and the mockups a stage spec names stay owner approvals. They belong to stage planning, not to a worker.
