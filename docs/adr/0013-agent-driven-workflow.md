# 0013. Agent-driven workflow

## Status
Accepted

Date: 2026-11-04

## Context
AI agents write the code under the control of one owner.
The repository is public, so process quality is visible.
The rules themselves live in `AGENTS.md` and are not repeated here.

## Options

### Option 1: Free-form agent sessions
- Cost: none.
- Gain: speed on small changes.
- Loss: no record of intent, uneven quality and unreviewed commits.

### Option 2: A harness with spec, plan, worktree, TDD, review and PR
- Cost: setup and ceremony per change.
- Gain: traceable, reviewed and reproducible work.
- Loss: slower on trivial changes.

## Decision
Use the harness with owner approval gates, git hooks, permission rules and review seats.
The owner approves every commit, push and merge.
Hooks and deny rules enforce what prose cannot.
Review runs per task and per branch, so a defect is caught early and again at the end.
The Impeccable plugin is pinned by commit SHA, because a tag can be moved upstream.

## Consequences
- Positive: each change has a spec, a plan, a review and an approval.
- Positive: enforcement does not depend on an agent following prose.
- Negative: ceremony slows small changes.
- Negative: the pinned plugin needs a manual bump to update.
