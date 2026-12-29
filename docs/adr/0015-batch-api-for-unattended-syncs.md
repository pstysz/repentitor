# 0015. Batch API for unattended syncs

## Status
Accepted

Date: 2026-11-24

## Context
[ADR 0005](0005-lesson-pipeline-code-and-claude-api.md#decision) sends one structured model request per changed section.
[ADR 0008](0008-claude-api-cost-guards.md#cost-recording) reserves the maximum cost of each section before it runs and settles the actual cost after it.
A sync starts on the 6-hour check, on a first import, on a Doc link or on "Refresh". Nobody waits for the first two. The learner who presses "Refresh" waits for the result.
At cutover the operator links the Doc of a source that the legacy import wrote, per [Cutover](../migration.md#cutover). Its 25 sections take about an hour as single calls and took 424 s as a batch in the spike.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices), [Measured sizes](../parameters.md#measured-sizes) and [Project limits](../parameters.md#project-limits) of the parameter table.

Facts from the [Pipeline spike results](../specs/pipeline-spike.md#results), Sonnet 5.5 at effort `high`, 25 sections:
- Single calls cost 2.99 USD. The same requests through the Batch API cost 1.45 USD.
- The batch took 424 s and had no expired request. A batch request expires after 24 hours.
- A typical learner costs about 1.11 USD a month at single-call prices, per the [ADR 0008 amendment of 2026-11-20](0008-claude-api-cost-guards.md#amendments).
- About 0.12 USD of that is interactive calls on Haiku. 8 changed sections at about 0.06 USD would cost about 0.48 USD through the Batch API.

The maximum cost of a section is about 0.35 USD at single-call prices and about 0.17 USD at Batch prices.

## Options

### Option 1: Single calls for every trigger
- Cost: none beyond today's design.
- Gain: one request path. Every result lands in minutes.
- Loss: unattended syncs pay twice the price. The design capacity stays about 36 typical learners.

### Option 2: The Batch API for every trigger
- Cost: a submit and collect path, and a state in the app for a sync in progress.
- Gain: the lowest cost, about 0.60 USD per typical learner and month.
- Loss: "Refresh" waits minutes, up to 24 hours. A button with no quick result reads as broken.

### Option 3: The Batch API for the schedule and the first import, single calls for "Refresh"
- Cost: two request paths.
- Gain: unattended syncs pay half. The learner who waits gets the result in minutes.
- Loss: a learner who presses "Refresh" for every change pays the single-call price.

### Option 4: The path by the number of changed sections
- Cost: two paths and a threshold to maintain for one button.
- Gain: a small "Refresh" lands in minutes, a large one is cheap.
- Loss: the learner cannot tell why one "Refresh" takes minutes and another hours.

### Reservation A: The whole batch before submit
- Cost: the first import reserves about 3.46 USD and pays about 1.2 USD.
- Gain: the invariants of ADR 0008 hold unchanged. No limit is passed.
- Loss: the 5 USD first import pool covers 2 first imports a day, the same as at single-call prices.

### Reservation B: Only the sections that fit
- Cost: partial imports and their tests.
- Gain: the pool processes more sections a day.
- Loss: a learner sees an incomplete first import for hours.

### Reservation C: A reservation below the maximum
- Cost: a changed invariant of ADR 0008.
- Gain: about twice the first imports a day from the same pool.
- Loss: a long section passes the limit. Only the console spend limit stops it.

## Decision
Use option 3 with reservation A.
The owner chose both on 2026-11-24, as recorded on [#254](https://github.com/pstysz/repentitor/issues/254).
Option 3 halves the cost of the calls nobody waits for and keeps "Refresh" fast.
Reservation A keeps every bound of ADR 0008.

- Each section is still one request, so ADR 0005 holds.
- A batch reserves the maximum cost of all its sections at the Batch prices in one step, before it is submitted.
- The reservation settles when the batch is collected.
- A batch reservation stays open until its batch is collected. It never counts as stale.
- A create call with an unclear outcome keeps its reservation for the pending batch lifetime of [Project limits](../parameters.md#project-limits). A batch may exist, so no second batch starts in that time.
- A source with an open batch submits no second batch.
- "Refresh" on a source with an open batch sends single calls only for sections outside it. The owner chose this on 2026-11-24, so no section is paid twice.
- A Doc link to a source that the legacy import wrote also takes the Batch path. The owner chose this on 2026-11-24.
- A sync batch of N sections counts N toward the daily model requests and nothing toward the burst limit. The owner chose this on 2026-11-24. The burst limit guards repeated calls a learner starts. The server starts a batch once per trigger.
- Deleting a source releases the reservation of its batch and records no cost, as a stale release does in ADR 0008. The owner chose this on 2026-11-24.
- A batch older than the [Message Batch result retention](../parameters.md#vendor-limits) is dropped with its reservation. The owner chose this on 2026-11-24.
- The first import pool still covers 2 first imports a day. A first import reserves about 3.46 USD, and the second fits once the first settles at about 1.2 USD.
- The [Lesson pipeline stage spec](../specs/lesson-pipeline.md#request-paths) holds the mechanism.

## Consequences
- Positive: unattended syncs and first imports pay about half.
- Positive: the bounds of [Cost recording](0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) hold.
- Negative: the run that submits a batch waits for it until the function timeout. A batch that outlasts it lands at the next check. The owner chose this on 2026-11-24, so a new section usually lands after the next check.
- Negative: a deleted source whose batch has run records no cost for it. The console spend limit stays the backstop.
- Negative: an uncollected batch keeps its budget reserved, for example while the schedule is paused.
- Negative: the burst limit no longer counts batch requests.
- Follow-up: the [Lesson pipeline stage](../roadmap.md#stage-14-lesson-pipeline) measures the Batch cost per section with the current prompt. An amendment of ADR 0008 records the design capacity, and this ADR becomes Accepted.

## Sources
- https://platform.claude.com/docs/en/build-with-claude/batch-processing (24-hour expiry, result types)
- https://platform.claude.com/docs/en/about-claude/pricing (Batch discount)

## Amendments

- 2026-12-07: Interactive calls of task classes `explain` and `level` run on Claude Sonnet 5.5, per the [ADR 0008 amendment of 2026-12-07](0008-claude-api-cost-guards.md#amendments). The 0.12 USD of interactive calls in [Context](#context) was the Haiku estimate. A typical learner now pays about 0.10 USD a month of interactive calls. Explanations and level suggestions are rare and stay outside it. Current values are in [Measured sizes](../parameters.md#measured-sizes).
- 2026-12-16: the import of 2026-12-10 wrote no source. A one-time link day seed writes it, per the [Cutover stage spec](../specs/cutover.md#source-seed). The first sync of that source takes the Batch path and sends each section with an imported lesson as changed, except short sections.
- 2026-12-28: the seed of the 2026-12-16 amendment never ran. The resync of the [Cutover stage spec](../specs/cutover.md#source-seed) replaced it on 2026-12-28. The next scheduled sync took the Batch path and sent the 19 resynced sections as changed. None was short.
- 2026-12-29: [ADR 0027](0027-batch-cost-at-account-deletion.md) supersedes the sentence 'Deleting a source releases the reservation of its batch and records no cost, as a stale release does in ADR 0008.' of [Decision](#decision) for an account deletion. An account deletion settles the reservation at its reserved maximum. The Consequence that a deleted source whose batch has run records no cost no longer holds for it. Both stay for an admin unlink. ADR 0027 also supersedes the sentence 'The first import pool still covers 2 first imports a day.' of [Decision](#decision) for a day with such a deletion of a first import batch. The second first import no longer fits the first import pool on that day.
