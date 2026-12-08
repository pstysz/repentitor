# 0023. Several sources per account

## Status
Proposed

Date: 2026-12-08

## Context
This ADR supersedes the sentence 'An account has at most one source.' in [Invariants](0007-data-model.md#invariants) of ADR 0007.
The rest of ADR 0007 stays in force.

The owner decided on 2026-12-08, in #792, that an account links several Docs.
A tutor may split long notes into smaller Docs, and the learner links each of them.
Facts that shape the options:
- Sources are already a collection, `learners/{uid}/sources/{sourceId}`, per [Layout](0007-data-model.md#layout).
- A lesson id comes from the heading number, per [Lesson split](../specs/core-logic.md#lesson-split). Lessons, progress and every entry key derive from it, per [Data](../specs/data.md).
- So two Docs with `# Lesson 1` map to one lesson and one progress document.
- One run handles one source of one learner, per [Run steps](../specs/lesson-pipeline.md#run-steps).
- The first import works per source. A source without stored sections is a first import.
- The `syncSource` limits of [Project limits](../parameters.md#project-limits) are sized for 100 sources within one check.

## Options

### Option 1: One source per account
- Cost: none. It is the rule of ADR 0007.
- Gain: lesson ids stay unique within the account with no extra rule.
- Loss: a learner whose tutor splits the notes can link only one of the Docs.

### Option 2: Several sources, lesson ids per account
- Cost: a holder rule for lesson ids across sources, a state copy for a moved section and a read of the account's other sources in each run.
- Gain: every key of lessons, progress, the review log and reports stays. A section moved to another Doc keeps its lesson and progress at no model cost.
- Loss: the same heading number in two Docs gives one lesson. The second section waits until the id is free.

### Option 3: Several sources, lesson ids per source
- Cost: a new key grammar for lesson ids, progress, the review log, reports and the legacy import of [Stage 3](../roadmap.md#stage-3-data).
- Gain: two Docs never clash on a heading number.
- Loss: a section moved to another Doc becomes a new lesson. It is paid again and its progress starts over.

## Decision
Use option 2.
It keeps every key of the data model.
A tutor's split moves sections between Docs, and option 2 keeps their lessons and progress.
The mechanism lives in [Sync run](../specs/automation.md#sync-run).

### Invariants
- An account links sources up to the [sources per account](../parameters.md#project-limits) limit. A link past it is refused.
- One Doc links to one account, per the [Link invariants](0009-google-doc-access.md#link-invariants) of ADR 0009.
- Lesson ids stay per account. One source holds an id at a time.
- A source holds an id while its section state for that id exists without `missing` and without `inOtherSource`. A not imported state holds its id.
- A section whose id another source holds gets `inOtherSource` and no request.
- A section whose id another source has only as `missing` copies that section state, hash included, before the hash compare.
- A run never writes another source's document.
- Each source is synced, refreshed, counted and paused on its own.
- Each new source with no copied state is a first import.

### Bounds
As of 2026-12-08:
- 5 sources per account times the 20 learners of [Cost at scale](../parameters.md#cost-at-scale) gives the 100 sources of the `syncSource` sizing. At 100 learners the cap allows 500 sources.
- A check of more than 100 sources revisits the `syncSource` limits.
- A first import costs about 1.23 USD toward the per-learner month, per the [amendments](0008-claude-api-cost-guards.md#amendments) of ADR 0008. A moved unchanged section costs nothing.
- A start reads one more document per extra source.
- A moved section waits at most two sync checks after the edit, because nothing orders the runs within one check.

## Consequences
- Positive: a tutor can split notes into several Docs.
- Positive: no key of the data model changes.
- Positive: a moved section keeps its lesson and progress.
- Negative: the same heading number in two Docs gives one lesson, and the second shows "in another Doc".
- Negative: more first imports draw on the shared first import pool.
- Follow-up: #794 and the issues of the [Automation stage](../roadmap.md#stage-8-automation) build it.
- Follow-up: This record becomes Accepted when the [Automation stage](../roadmap.md#stage-8-automation) meets its exit criteria.
