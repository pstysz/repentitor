---
name: start-issue
description: Use when work on an issue starts, such as `/flow:start-issue 112`. Starts the worktree, has a planner write the plan and runs the plan judge, or runs the small-issue lane, implements with subagents, then hands over to `flow:land-branch`.
argument-hint: <issue number>
---

# Start an issue

The input is an issue number `<N>`. The session starts in the main checkout `<main>`. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of `flow.config.json` in `<main>`. Every other value of the config is the effective value in the `values` of `flow config show --json`.

The main session dispatches agents and decides. It never writes the plan or code. It reads agent reports, not whole files. Each agent gets the issue number, the worktree path and the paths it needs, never a summary of the session.

## Start

1. Run [Issue read](#issue-read) for `<N>`. The comments it keeps can add scope.
2. `flow next <N>`. When it prints `step start`, the orchestrator judged the conflicts and the branch is the printed one. Otherwise judge conflicts as [Conflicts](../flow-orchestrate/SKILL.md#conflicts) of `flow-orchestrate` does. A conflict ends the start with `flow note skip <N> "<reason>" "<evidence>"` and no question. A dependency of [Conflicts](../flow-orchestrate/SKILL.md#conflicts) gets its `flow upkeep link` and ends the start, with no `note skip`. The start holds no slot yet, so it needs no `flow release`. An issue with the priority label of the config starts past work without it. An issue on the `queue` line of `flow status` counts as having that label. So does an issue whose `flow status` slot row ends in `queued`.
3. An issue with the planning label of the config gets no planner and skips the lane. It skips this step and the next. An issue that fits [Small-issue lane](#small-issue-lane) skips this step and the next. Any other issue gets the planner: a new `planner` agent with `model: opus`. It gets the issue number and `<main>`. It reads the issue with [Issue read](#issue-read), the docs the issue links and the code its Scope touches in `<main>`. It runs only read-only commands and writes no file. Its brief carries [Freshness](#freshness) and [Machine load](#machine-load). It runs [Freshness](#freshness) first. It reports the verdict and a missing base or none, with the facts it read, then waits. A missing base is a view, write path or function the Scope needs that `main` lacks.
4. An `obsolete` verdict runs steps 1 and 2 of [Close without a diff](#close-without-a-diff), then `flow release <N>`. The start ends. Otherwise a missing base that an open issue `<M>` builds gets `flow upkeep link <N> <M> "<missing base>"` and then `flow release <N>`. The link writes one comment with the reason. The start ends. A missing base with no issue gets a new backlog issue first, then the same link. A cycle refusal of the link is the stuck case.
5. Name the branch `<type>/<N>-<slug>`: `feat` for a new capability, `fix` for a defect, `docs` for documents only, `chore` for harness and tools, `ci` for workflows. The slug is 2 to 4 lower-case words from the title.
6. `node <main>/<flowDir>/start-issue.mjs <branch>` with `dangerouslyDisableSandbox: true`. A refusal ends the start and is printed as it is. Never work around it.
7. `EnterWorktree` with `path` set to the printed path. After a `continued` start, run `/flow:flow-resume <N>` instead of the next sections.
8. Continue at [Stage planning](#stage-planning) for an issue with the planning label of the config. Continue at [Small-issue lane](#small-issue-lane) or [Plan](#plan) for any other issue.

## Repository

`<repo>` is the `OWNER/REPO` path of the URL that `git remote get-url <remote>` prints, without `.git`. `<remote>` is `baseRef` of the config before its first `/`. Every `gh` command of this plugin runs with `-R <repo>`.

## Issue read

An issue is read with this command:

`gh issue view -R <repo> <N> --json title,body,labels,comments --jq '.comments |= map(select(.authorAssociation | IN("OWNER", "COLLABORATOR")))'`

Only the comments it keeps add scope. A comment of anyone else, or with no role, never reaches the reader. Every reader of an issue in this skill uses it. Each brief that names an issue carries it.

## Freshness

`flow fresh <N>` checks that an issue is still current before work starts. It only reads. It prints `since <time>`, the evidence lines `commit`, `gone` and `issue`, then one `verdict` line. Each brief of an agent that runs the check carries this section.

- `verdict current`: the issue is current.
- `verdict update`: a later commit removed a name of the Scope or Done when. The verdict is `update` or `obsolete`, never `current`.
- `verdict judge`: the agent reads each evidence line against the issue and gives `current`, `update` or `obsolete`. It names each line its verdict rests on.
- `update`: the agent writes the new body to `<worktree>/<planDir>/<N>-issue.md`. The planner of Start step 3 writes it at [Plan](#plan) step 1. It rewrites Context, Scope and Done when, keeps the other sections and names the source of each change. It writes the comment to `<worktree>/<planDir>/<N>-update.md`, which starts with `Upkeep: update.`. The session runs `gh issue edit -R <repo> <N> --body-file <issue file>`, then `gh issue comment -R <repo> <N> --body-file <update file>`.
- `obsolete`: the issue closes through [Close without a diff](#close-without-a-diff) with `--reason "not planned"`. The record holds the reason and the evidence.

One check runs per start, and one more after each applied `update` that keeps the issue on the lane. A planner that gets a lane report with a verdict runs no second check. A new start runs the check again and judges again. So does a resume that runs Start step 3 or lane step 1 again.

## Plan

An issue on the [Small-issue lane](#small-issue-lane) skips this section. An issue with a plan file or `<N>-lane.md` in the worktree's `planDir` stays on this section and never returns to the lane.

1. SendMessage gives the planner of Start step 3 the worktree path. On an `update` verdict it first writes the two files of [Freshness](#freshness). The session applies them before the [plan judge](#plan-judge) runs, and the plan rests on the new body. It writes the plan with the Write tool to the absolute path `<worktree>/<planDir>/<N>-plan.md`, with the `planDir` of the config, and edits no file other than the plan and the Freshness files. The plan has checkable tasks with files and tests, a Done-when map and the fact tags of [Plans](#plans).
2. The session checks that the plan file exists in the worktree. When it does not, or the planner is gone after a resume, a new `planner` agent with `model: opus` starts in the worktree. It gets the first planner's report when one exists and writes the plan. Its brief carries [Machine load](#machine-load). A missing base it reports is the stuck case.
3. The [plan judge](#plan-judge) checks the plan. A fail goes back to the same planner with the judge's lines, then the judge runs once more. A second fail is the stuck case of [Owner questions](#owner-questions).
4. `flow phase <N> planned`.

## Small-issue lane

An issue takes the lane when its Scope names 1 to 3 files. Count each distinct file path in backticks in the Scope section and in the comments that [Issue read](#issue-read) keeps, test files included. A folder or glob counts as more than 3. A Scope that names no file path takes the planner.

1. A new `implementer` agent gets the issue number, the worktree path and the issue Context, Scope and Done when. The brief carries the command of [Issue read](#issue-read), and the agent reads the issue only with it. The brief carries [Freshness](#freshness), [Commit](#commit) steps 1 to 5 and [Machine load](#machine-load). It first runs [Freshness](#freshness). A verdict other than `current` stops it. It reports the verdict to the session and writes no lane report. Next it reports a missing base and stops on one. A missing base here is the stuck case, because the worktree exists. Otherwise it works with TDD and runs the tests it touches. It may add or change a test file of a named file. When the work needs any other file the Scope does not name, it stops, writes its report with the files it edited to `<worktree>/<planDir>/<N>-lane.md` and reports. That report holds the `verdict` line and its evidence, so the planner of [Plan](#plan) step 2 runs no second check. The session then runs [Plan](#plan) from step 2, and the new planner gets that file. On an `update` verdict the session applies the files of [Freshness](#freshness) and counts the Scope of the new body again. 1 to 3 files get a new implementer. More files run [Plan](#plan) from step 2. On an `obsolete` verdict the session runs [Close without a diff](#close-without-a-diff).
2. The commit follows [Commit](#commit).
3. A report with a failing check goes back to the implementer up to twice. The second failed fix of one check is the stuck case.
4. `flow phase <N> implemented`. Then run `flow:land-branch`.

## Stage planning

An issue with the planning label of the config takes this section instead of [Plan](#plan), [Small-issue lane](#small-issue-lane) and [Implement](#implement).

1. The step is the one the issue Context names. A Context that names the `spec` or `issues` step of a milestone is that step. Any other issue with the planning label is the design step of the section its Context names.
2. A new `general-purpose` agent drafts the step with the stage planning skills that the project instructions name. Its brief carries the issue number, the worktree path, the step, the command of [Issue read](#issue-read) and [Machine load](#machine-load). The main session writes no draft. The draft stays uncommitted in the worktree, in `<planDir>` or on an artifact. The agent reports the absolute path or link of the draft and its open points.
3. Write one approval question under the `questionSkill` of the config to `<planDir>/<N>-question.json`. It holds the absolute path or link of the draft and the open points. Run `flow ask <N> <planDir>/<N>-question.json` and end the turn. Commit nothing before the answer. When the answer arrives and `flow ask` printed no `deferred` line, run `flow answered <N>` before step 4 or 5. A `deferred` ask released the slot, so no `answered` call follows. A wait longer than `ownerWaitMinutes` ends the session and frees the slot. The answer then arrives with `/flow:flow-resume <N>`, which posts the record. No `answered` call follows it.
4. An approval: post the record of the question and the answer on the issue with `gh issue comment -R <repo>`. The record names no private link, such as an artifact URL. Then the draft lands as the project instructions say. A tracked change follows [Commit](#commit), with the drafting agent in the place of the implementer, then `flow phase <N> implemented` and `flow:land-branch`. A review fix that changes the approved draft goes to the owner as a new approval question. An `issues` step, or a design step whose mockups live only on an artifact, takes [Close without a diff](#close-without-a-diff).
5. Changes or a rejection: post the record of the question and the answer on the issue as in step 4. Then the same agent revises the draft with the answer. Then step 3 runs again. The session keeps the slot.

## Implement

1. Run `superpowers:subagent-driven-development` on the plan with these limits. One `implementer` agent per task, or per group of small tasks on the same files. It works with TDD and runs the tests it touches. No per-task spec or quality review runs, because [flow:land-branch](../land-branch/SKILL.md#review) reviews the whole branch once. The brief carries [Commit](#commit) steps 1 to 5 and [Machine load](#machine-load). The Commit steps replace the commit step of the implementer prompt.
2. The commit follows [Commit](#commit). The session ticks the task in the plan.
3. A task report with a failing check goes back to its implementer up to twice. The second failed fix of one check is the stuck case.
4. `flow phase <N> implemented`. Then run `flow:land-branch`.

## Close without a diff

An issue whose work changes no repository file takes this path instead of `flow:land-branch`. It gets no commit and no PR.

1. Post the record of the result on the issue with `gh issue comment -R <repo>`.
2. `gh issue close -R <repo> <N>`, with `--reason "not planned"` for an `obsolete` verdict of [Freshness](#freshness).
3. Run steps 1, 2 and 5 of [Cleanup](../land-branch/SKILL.md#cleanup) of `flow:land-branch`.

## Commit

The implementer of a task prepares its commit. The session runs it.

1. The brief gives the path of the `SKILL.md` of the `commitSkill` of the config and the message file `<worktree>/<planDir>/<N>-commit.txt`. It replaces any commit step of a prompt template.
2. The implementer stages only the files of its task with `git add -- <files>` and checks `git diff --cached --stat`.
3. It writes the message to the message file with the Write tool. The message follows the `commitSkill` of the config.
4. It runs `git hook run pre-commit` and `git hook run commit-msg -- <message file>`. Both pass before it reports.
5. Its report names the message file.
6. The session runs one `git commit -F <message file>`.
7. A hook failure goes back to the same implementer with the hook output. The second failed fix of one check is the stuck case.

## Machine load

A worker and its agents never generate synthetic CPU, memory or disk load on the owner's machine. A timing or load fix is proven by a deterministic test, fake timers or a measured timeout. A bounded slow step inside one test body is a deterministic test. The CPU throttling setting of a Playwright test is not generated load. No issue gets a Done when item that needs a run under generated load.

## Plans

Every fact a plan rests on carries one tag:

- `documented:` path and line, then the fact.
- `measured:` the command and what it printed, then the fact.
- `assumed:` the fact and what rests on it.

A load-bearing `assumed:` fact does not stay in a finished plan. The planner measures it or ends it with `(not load-bearing: <reason>)`.

An issue item that conflicts with the current spec, an ADR or `main` goes under a `Conflicts` section of the plan with its source. The plan follows the source.

## Plan judge

A new `judge` agent with `model: opus`. It gets the issue number and the plan path, and reads the issue itself with [Issue read](#issue-read). The session never changes a verdict.

It passes a plan when:

- no load-bearing `assumed:` fact is left,
- every Done-when item maps to a task,
- the plan touches only the files in Owns or names each extra file,
- no task implements an issue item that contradicts the current spec, an ADR or `main`, and each such item is named under `Conflicts` with its source,
- each open choice has a verdict.

The judge settles every choice itself. It takes the option that a spec, an ADR, a design document of the project, a recorded owner answer, a public standard or the current behaviour of `main` supports. Without such a source it takes the planner's recommendation. Each verdict names the option and its source. The session posts the verdicts as one English comment on the issue. The plan ends with a section Judge that holds the verdict lines.

## Owner questions

The agent takes its own recommendation and records it on the issue. A question to the owner, under the `questionSkill` of the config, comes only:

- before a delete in production,
- before a setting that weakens security, such as wider access or a run outside the sandbox,
- before a paid run above the limits of the cost guard,
- after a classifier block,
- for the approval of a stage planning draft, or of a change to an approved draft,
- for a step that only the owner can do in a signed-in console, such as accepting terms. One question holds all such steps of the issue,
- in the stuck case: a check cannot pass without weakening a test, the second failed fix of one check, past `maxTurns` of the config, any step of `flow:start-issue` or `flow:land-branch` that names the stuck case, or a failure of the flow itself: a `tick` or `watch` failure, an unknown session state, a worker the tick reports as stalled, busy with a stale heartbeat or gone after 2 respawns, or a resume that `flow next` sends to `owner`.

A step in a CLI or API, such as gcloud, firebase, gh or curl, is never an owner step at first. The worker runs it itself, unsandboxed where needed. It becomes an owner step only after a refusal: a classifier block, a permission error of the worker's account, or a browser sign-in. The question then shows the refusal output. Leaving the sandbox for such a step needs no question.

Asking is a valid outcome in these cases. A worker never calls AskUserQuestion itself. It writes the AskUserQuestion input JSON under the `questionSkill` of the config to `<planDir>/<N>-question.json`, runs `flow ask <N> <planDir>/<N>-question.json` and ends its turn. The answer arrives as the next message. A wait longer than `ownerWaitMinutes` ends the session and frees the slot. The answer then arrives with `/flow:flow-resume <N>`, which posts the record. No `answered` call follows it. When the answer arrives as the next message and `flow ask` printed no `deferred` line, run `flow answered <N>`. A `deferred` ask released the slot, so no `answered` call follows. Then post a short record of the question and the answer on the issue with `gh issue comment -R <repo>`. The record names no secret or private link, such as an app URL or a service account of an owner step. The owner writes no comment. Scope that the issue lacks becomes a new issue only when it blocks an exit criterion of an open stage. Otherwise it goes to the PR description. It never goes into the branch or to a question. A step that only the owner does by hand, found outside the issue, becomes a new issue with the `labels.ownerSteps` label of the config. It never stays only in the final text of a report.
