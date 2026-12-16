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
The holder rule and the state copy live in [Lesson write](../specs/automation.md#lesson-write).

### Invariants
- An account links sources up to the [sources per account](../parameters.md#project-limits) limit. A link past it is refused.
- One Doc links to one account, per the [Link invariants](0009-google-doc-access.md#link-invariants) of ADR 0009.
- Lesson ids stay per account. One source holds an id at a time.
- A section whose id another source holds waits and sends no request.
- A section moved to another source keeps its lesson and its progress, unless an admin unlinks the old source before the new source holds the id.
- A run never writes another source's document.
- A source frees a lesson id only in its own run.
- A failed Doc read of a source that is not paused frees no id.
- A scheduled run of a source paused for the [paused source hold](../parameters.md#project-limits) frees every id it holds when the run finds the Doc gone: empty, without sections, or refused with 401, 403 or 404.
- So a short outage of the Docs API hands no heading to another Doc.
- Each source is synced, refreshed, counted and paused on its own.
- Each new source with no copied state is a first import.

### Bounds
As of 2026-12-08:
- 5 sources per account times the 20 learners of [Cost at scale](../parameters.md#cost-at-scale) gives the 100 sources of the `syncSource` sizing. At 100 learners the cap allows 500 sources.
- A check of more than 100 sources revisits the `syncSource` limits.
- A first import costs about 1.23 USD toward the per-learner month, per the [amendments](0008-claude-api-cost-guards.md#amendments) of ADR 0008. A moved unchanged section costs nothing.
- After one first import of 20 sections the month holds about 1.23 USD. A second one reserves about 3.38 USD, and the sum passes the per-learner model cost limit of 4 USD. So the second is refused until the month ends. An admin account skips the limit.
- A start reads one more document per extra source.
- Each extra source adds 8 lease writes a day, per [Budget arithmetic](../specs/data.md#budget-arithmetic). Each run reads every other source of the account twice. At 5 sources that is 40 lease writes and 160 such reads a day per learner.
- A moved section with unchanged text waits at most two sync checks after the edit, because nothing orders the runs within one check. Changed text goes through a batch, which can land one check later, per [ADR 0015](0015-batch-api-for-unattended-syncs.md#consequences). Both bounds hold only while the old source still reads its Doc.
- While the old source is paused and its Doc is gone, a moved section with unchanged text waits at most the paused source hold plus two sync checks after the pause, 36 hours as of 2026-12-16.
- Two sources that send the same new lesson id in overlapping runs or batches both pay for it. One result is kept. The loss is at most the model cost of the sections sent twice.

## Consequences
- Positive: a tutor can split notes into several Docs.
- Positive: no key of the data model changes.
- Positive: a moved section keeps its lesson and progress.
- Negative: the same heading number in two Docs gives one lesson, and the second shows "in another Doc".
- Negative: a moved section stays "in another Doc" while the old source fails its Doc read for any other reason. The admin unlink frees the ids at once.
- Negative: a Doc that answers 401, 403 or 404 at the probe counts as gone, even when the cause is brief.
- Negative: more first imports draw on the shared first import pool.
- Follow-up: #794 and the issues of the [Automation stage](../roadmap.md#stage-8-automation) build it.
- Follow-up: This record becomes Accepted when the [Automation stage](../roadmap.md#stage-8-automation) meets its exit criteria.
