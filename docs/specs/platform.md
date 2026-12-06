# Stage spec: Platform

Status: Draft. It holds the mechanisms of stage "Platform" in [roadmap.md](../roadmap.md#stage-9-platform).

[ADR 0008](../adr/0008-claude-api-cost-guards.md) and [ADR 0011](../adr/0011-privacy-and-data-rights.md) hold the decisions, the invariants and the bounds.
This file holds the mechanisms behind them.
Vendor facts without a source here come from the sources of those ADRs.
The stage spec also designs the items [Open until the Platform stage spec](../adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec) of ADR 0008.

## Budget handler

The thresholds, the raise-only rule and the admin clearing are in [ADR 0008](../adr/0008-claude-api-cost-guards.md#budget-handler).

1. The budget notification triggers a function through Pub/Sub.
2. The function computes the ratio of `costAmount` to `budgetAmount`.
3. It maps the ratio to a target state at the thresholds of ADR 0008.
4. A transaction on `platform/config` reads the current state and writes the target if it ranks higher.

## Stale reservations

- The daily sum function releases stale reservations of the [cost guard](claude-integration.md#cost-guard) in `platform/usage`.
- It skips batch reservations, which stay open until their batch is collected, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision).
- The [cost recording bounds](../adr/0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) of ADR 0008 rule out a rebuild of the month cost.

## Report list

The admin panel lists reports in two views. Neither scans a learner collection, per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).

- The queue view reads the mirrors in `platform/admin/reports`. They hold every report that is not final, per [Admin mirrors](data.md#admin-mirrors).
- A final report has no mirror. Its outcome stays in the report document.
- The account view reads `reportSeq` of `learners/{uid}`. It then reads reports by path from `r{reportSeq}` downward, up to the [report list length](../parameters.md#project-limits).
- Report ids have no gaps, per [Report counters](data.md#report-counters), and a learner never deletes a report. So the view needs no list query.
- Each row shows the target, the status, the resolution and the filing and answer dates.
- An opened account view costs at most one read more than the list length.

## Account deletion

First pass:

1. The function disables the Auth user and revokes its refresh tokens.
2. It deletes the account's data in every location of ADR 0011.
3. It deletes the Auth user.
4. It writes an audit entry.

- The retry and admin alert rules of a failed run are in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- Step 2 reads the locations from `ACCOUNT_LOCATIONS` of the [App complete stage spec](app-complete.md#data-export), which the export reads too.
- A failed run logs an error, and that error raises the admin alert.
- The function queries `docLinks` for `uid` equal to the account uid.
- It deletes those entries before the sources, so a retry still finds them after a partial run.
- Each report mirror in `platform/admin/reports/*` carries the `uid`, so the function finds the account's mirrors.
- Each `auditLog` entry carries its subject in a `subjectUid` field.
- Deletion removes `subjectUid` from the entries about the account.
- The function deletes `usage/{uid}`. The deletion never lowers the global month cost, per the [cost recording bounds](../adr/0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) of ADR 0008.
- An open reservation of the account goes stale, and the daily sum releases it, as in [Stale reservations](#stale-reservations).
- The deletion of a source releases the reservation of its batch with a settle at 0, per the [Lesson pipeline stage spec](lesson-pipeline.md#cost-guard-port).
- The function releases the batch reservations of the account's sources before it deletes `usage/{uid}`. The settle reads the reservation key from `usage/{uid}`.

### Second pass

- The token bound and the second pass are in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- A queued write with an ID token from before the disable can recreate a document after the tree deletion.
- The function enqueues the second pass as a task delayed by that token bound. It is not a Cloud Scheduler job.
- By then every ID token of the account has expired.
- A failed second pass logs an error that alerts the admin.

### Producers and devices

- The producer rule is in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- A producer applies that rule before its first write.
- The producers are the deferred first-import task, the daily retry of reports, sync, the report trigger and the reminder function.
- The second pass stays, because a queued client write can still recreate a document.
- A sync run that is in progress stops when its source document is gone.
- Other signed-in devices fail their next token refresh and clear the local cache.

### Deletion audit entry

The audit entry of a deletion holds:

- a random id
- the time
- the document count per location
- the actor kind, `self` or `admin`
- the admin uid, only when an admin acted

[What deletion keeps](../adr/0011-privacy-and-data-rights.md#what-deletion-keeps) in ADR 0011 holds the rule on uids in this entry.

### Safety net trigger

- The trigger and its purpose are in [Deletion outside the function](../adr/0011-privacy-and-data-rights.md#deletion-outside-the-function) in ADR 0011.
- For a deletion through the function it finds nothing.
