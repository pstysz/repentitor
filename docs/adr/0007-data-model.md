# 0007. Data model

## Status
Accepted

Date: 2026-11-05

## Context
Learners train on several devices. Offline training and the loss tolerance follow the [non-functional requirements](../architecture.md#non-functional-requirements).
Functions write content. A learner writes only own settings, profile, progress, review log, words, stats and reports.
The admin panel must work without scans over learner collections.
Prompts need learner facts such as level and native language, which the public repository must not hold.
The legacy app keeps one document per reviewed entry, own word, hard item and day, and reads all at boot.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices), [Vendor limits](../parameters.md#vendor-limits), [Measured sizes](../parameters.md#measured-sizes), [Project limits](../parameters.md#project-limits) and [Cost at scale](../parameters.md#cost-at-scale) of the parameter table.

Firestore facts for the Standard edition at `europe-west4`, the location of ADR 0002:
- The database of ADR 0002 holds the free quota of 50,000 reads, 20,000 writes and 20,000 deletes a day.
- The free quota also covers 1 GiB stored and 10 GiB of internet egress a month.
- PITR data, backup data and restores have no free usage.
- 100,000 reads cost 0.034 USD and 100,000 writes 0.102 USD. Egress beyond 10 GiB costs 0.12 USD per GiB.
- Stored and PITR data cost 0.17 USD and backup data 0.035 USD per GiB a month. A restore costs 0.23 USD per GiB.
- A document holds at most 1 MiB and 40,000 index entries. Map subfields are indexed by default.
- A query bills every returned document and at least one read.
- No fixed write rate per document is published. The counter guide sizes one shard at one increment per second.

## Options

### Review state and history

#### Option 1: One document per reviewed entry, own word, hard item and day
- Cost: none, it is the legacy shape.
- Gain: one small write per answer.
- Loss: a one-year learner reads 5,281 documents per start.

#### Option 2: One progress document per learner
- Cost: a migration of the legacy shape.
- Gain: one progress document per start.
- Loss: 4,700 entries at about 440 bytes make about 2.1 MB, over the 1 MiB limit.

#### Option 3: Progress per lesson, own words in month pages, history in month documents
- Cost: a migration of the legacy shape and field-path writes.
- Gain: two documents per lesson and a fixed few more. History adds one document a month.
- Loss: two devices that answer the same entry offline keep only the write that arrives last.

### Loading at app start

#### Option 4: A full read of every collection at each start
- Cost: none beyond the queries.
- Gain: the simplest client.
- Loss: a one-year learner moves megabytes per start. The [budget arithmetic](../specs/data.md#budget-arithmetic) counts the bytes and the learners the free egress covers.

#### Option 5: Listeners on every collection
- Cost: open listeners while the app runs.
- Gain: live updates across devices.
- Loss: with the persistent cache, a listener disconnected for over 30 minutes bills a full read again. Own writes update it.

#### Option 6: Delta reads by update timestamp
- Cost: an `updatedAt` field, lesson tombstones and a fallback to a full read.
- Gain: a start reads about 24 documents and 0.32 MB, whatever the history size.
- Loss: more client code and one more rule per write.

### Platform counters

#### Option 7: The app increments a shared platform document
- Cost: one more write per answer.
- Gain: live totals without a function.
- Loss: one document takes every learner's writes. Rules must open `platform/*`, so any learner can forge totals.

#### Option 8: A function call per answer
- Cost: one invocation per answer, with its latency on every card.
- Gain: only functions write counters.
- Loss: an offline answer cannot call a function, so offline training loses its counts.

#### Option 9: Own stats documents summed by a scheduled function
- Cost: one daily function and about one read per active learner a day.
- Gain: the app writes only own documents, writes queue offline and `platform/*` stays function-only.
- Loss: platform totals lag by up to a day.

### Backups

#### Option 10: Nightly JSON export by a function to a bucket
- Cost: one read per document each night and own code. 100 one-year learners use 48% of the free reads.
- Gain: one file per learner and one importer shared with the in-app export.
- Loss: with delta loading, the free reads would cover 148 instead of 520 active learners.

#### Option 11: Managed Firestore export to a bucket
- Cost: one billed read per exported document, as in option 10.
- Gain: no export code.
- Loss: an import works per collection group, not per learner.

#### Option 12: Firestore scheduled backups
- Cost: each retained backup at full size. Thirty daily backups cost 0.80 USD a month at 100 learners.
- Gain: no reads, no code and a consistent snapshot in the database location.
- Loss: a restore creates a new database. Restoring one learner means restore, copy and delete.

#### Option 13: Point-in-time recovery alone
- Cost: PITR data at the stored data price, with no free usage.
- Gain: one version per minute, and a stale read restores single documents.
- Loss: the window is 7 days, not 30.

### Learner profile

#### Option 14: An admin-maintained profile
- Cost: a few minutes of admin work per learner, for 20 learners.
- Gain: consistent data.
- Loss: no self-service, and the admin becomes a bottleneck for every profile change.

#### Option 15: A profile the learner owns and edits
- Cost: a profile screen and rules.
- Gain: self-service and no personal data in the repository.
- Loss: self-reported data can be wrong.

## Decision
Use option 3 for review state, option 6 for loading and option 9 for platform counters.
Use option 12 with PITR for backups, and option 15 for the profile.
Option 14 makes every profile change wait on the admin, while option 15 keeps personal data out of the repository and needs no admin step.
The app uses the `(default)` database of ADR 0002.
The [Data stage spec](../specs/data.md) holds the mechanisms, field rules and tests.

### Layout

| Path | Written by |
|---|---|
| `accounts/{uid}` | learner. Functions write `consents` and remove rejected push tokens |
| `learners/{uid}` | learner. Functions write `levelSuggestion`. The writers of the report counters are in [Report cap](0008-claude-api-cost-guards.md#report-cap) of ADR 0008 |
| `learners/{uid}/sources/{sourceId}` | functions |
| `learners/{uid}/lessons/{lessonId}` | functions |
| `learners/{uid}/progress/{lessonId}` | learner, field paths only |
| `learners/{uid}/words/{pageId}` | learner, field paths only. Functions write `explanations`, which are content |
| `learners/{uid}/stats/{YYYY-MM}` | learner, increments |
| `learners/{uid}/stats/summary` | learner, last write wins |
| `learners/{uid}/reviewLog/{YYYY-MM-DD}` | learner, field paths only. The [review log of ADR 0014](0014-repetition-algorithm.md#review-log) |
| `learners/{uid}/reports/r{reportSeq}` | learner creates, functions update |
| `docLinks/{sha256(docId)}` | functions, in a transaction |
| `usage/{uid}` and `usage/{uid}/months/{YYYY-MM}` | functions |
| `platform/config` | functions. The budget handler raises `serviceState`. Other changes go only through admin functions |
| `platform/usage` and `platform/usage/months/{YYYY-MM}` | functions |
| `platform/stats/days/{YYYY-MM-DD}` | scheduled function |
| `platform/admin/reports/{uid}_{reportId}` and `platform/admin/syncFailures/{uid}` | functions |
| `auditLog/{id}` | functions |

`accounts/{uid}` holds the settings, push tokens and consents of the account.
`learners/{uid}` holds the training data, and its presence marks a learner.
Background functions and the [deletion](0011-privacy-and-data-rights.md#deletion) of ADR 0011 check it.
Of the two root documents, the app listens only to the account document, so changes of the learner document, such as the report counters, do not fire it. See [Delta loading](../specs/data.md#delta-loading).

Month documents, the entry field `hard` and per-lesson progress replace the legacy day, hard and entry documents.

### Invariants
- The uid keys and their rule check are in [ADR 0006](0006-auth-open-signup-and-admin.md#decision).
- An account has at most one source. One Doc links to one account, as the [link invariants](0009-google-doc-access.md#link-invariants) of ADR 0009 set out.
- A learner writes only learner fields: settings, push tokens, the profile, the report counters and own learning data.
- Own learning data is review state, the review log, own words, stats, `schemaVersion` and `updatedAt`.
- A learner never writes `consents` or `levelSuggestion`. It may only remove an `explanations` entry, with its word.
- Learners read their own `accounts/{uid}`, `learners/{uid}` tree and `usage/{uid}`, and `platform/config`.
- Only the `admin` claim reads the rest of `platform/*` and `auditLog`. No client reads `docLinks`.
- The admin panel reads `platform/*`, `auditLog` and single documents by path, never learner collections.
- `levelSuggestion` never overwrites the learner's own level. Consent entries follow the [consent record](0011-privacy-and-data-rights.md#consent-record) of ADR 0011.
- Progress and word page writes are field-path updates, never whole-document overwrites.
- Rules cannot tell a field-path update from an overwrite of the same keys.
- So the client write layer enforces it, and its unit test covers it.
- One answer writes one progress document and one review log document. No start reads the review log.
- Day counters are `increment()` writes. `activeDays` grows with `arrayUnion()`.
- The one-time legacy import sets progress, review log and day counters directly before the first answer, so a repeated run gives the same result.
- Lessons, progress documents and word pages carry a server `updatedAt`. A removed lesson stays as a tombstone with `deletedAt`.
- Progress documents, word pages, stats months, review log days and the summary carry `schemaVersion`, as lessons do.
- A write must not lower `schemaVersion`. Rules require the new value to be at least the stored value.
- Rules accept the current and the previous `schemaVersion`, so an offline client on an old build still syncs.
- Day keys `YYYY-MM-DD` use the account timezone `accounts/{uid}.timezone`.
- Usage keys use UTC, so a timezone change cannot reset a daily limit.
- A restore merges a recovered copy into live data with `mergeProgress` in `packages/core`.
- Per entry it keeps the later review. A day both copies hold is taken whole from the copy with the larger `n`, and from the live copy on a tie. Review log records merge as a union.
- Account data outside the uid trees is listed in [Locations of account data](0011-privacy-and-data-rights.md#locations-of-account-data) of ADR 0011.

### Bounds
Reference learners:
- An active learner starts the app twice a day, answers 100 cards and makes 10 model calls.
- A new learner has the first import of the [import cap](0008-claude-api-cost-guards.md#registration-and-imports) and one month of training.
- A one-year learner has 100 lessons, 200 own words in 12 pages and 250 training days.
- A lesson is about 20 KB, and its progress document about 19.8 KB for 45 entries, about 440 bytes an entry.
- A session touches about 15 progress documents, which the next start reads again.

- A delta start reads about 24 documents and 0.32 MB, whatever the history size.
- An active learner causes about 96 reads a day, functions included. The free reads cover about 520 such learners.
- An active learner moves about 19 MiB a month. The free egress covers about 551 such learners.
- An active learner causes about 260 document writes a day, 100 of them review log records.
- The 20,000 free writes cover about 77 active learners, so writes bind first.
- At 100 active one-year learners Firestore costs about 1.12 USD a month. [ADR 0008](0008-claude-api-cost-guards.md#google-cloud-bill-at-scale) compares it with the budget.
- Storage is an estimate of about 7.8 MiB per one-year learner, 3.2 MiB of it review log. The free 1 GiB holds about 131.
- A word page holds at most 200 words of one month.
- At about 2.5 KB per word with its explanation, an offline overshoot of the cap stays under 1 MiB.
- A daily backup schedule on `(default)` keeps each backup for the period in the [retention table](0011-privacy-and-data-rights.md#retention) of ADR 0011.
- PITR is turned on when the first real learner data arrives.
- The recovery point is one minute within the PITR window and one day within the backup retention.
- The per-learner JSON export stays only for data rights, see ADR 0011.

## Consequences
- Positive: a start reads about 24 documents, whatever the history size.
- Positive: two devices that answer different entries never overwrite each other.
- Positive: offline training writes only own documents and needs no function.
- Positive: `platform/*` stays function-only, and the admin panel runs no scan.
- Positive: backups cost no reads, and PITR restores single documents to the minute.
- Positive: no personal data in the repository, and the learner controls the level.
- Negative: two answers to the same entry keep only the later arrival. The accepted loss is one review.
- Negative: two offline devices that create report `r{n}` at once keep only the first to arrive.
- Negative: an old build's merge write into a newer document is rejected, and that write is lost.
- Negative: rules cannot tell an increment from a plain write, so a learner can inflate own stats.
- Negative: platform totals lag by up to a day. Answers synced after 7 days stay out of them.
- Negative: `platform/usage` takes two writes per interactive call or sync section and needs shards above one write per second.
- Negative: restoring one learner needs a new database, a copy and a delete.
- Negative: a wrong self-chosen level can weaken generated content.
- Follow-up: [The Data stage](../roadmap.md#stage-3-data) builds this model.

## Sources
- https://firebase.google.com/docs/firestore/quotas (free quota, one free database, document size, index entries)
- https://cloud.google.com/firestore/pricing (prices per location, PITR, backup, restore and network egress)
- https://firebase.google.com/docs/firestore/pricing (query and listener billing, the 30-minute rule)
- https://firebase.google.com/docs/firestore/best-practices (update rate per document, exemptions for large maps)
- https://firebase.google.com/docs/firestore/solutions/counters (one increment per second per shard)
- https://firebase.google.com/docs/firestore/query-data/index-overview (map subfield indexing, exemptions, collection group scope)
- https://firebase.google.com/docs/firestore/manage-data/export-import (export billing)
- https://firebase.google.com/docs/firestore/backups (schedules, 14-week retention, location, restore into a new database)
- https://firebase.google.com/docs/firestore/pitr (7-day window, minute versions)

## Amendments

- 2026-11-27: [ADR 0017](0017-removal-marks.md) adds `learners/{uid}/removed/{lessonId}` to [Layout](#layout), written by the learner with field paths only.
  - Own learning data in [Invariants](#invariants) includes removal marks.
  - Removal documents carry a server `updatedAt` and `schemaVersion`, as progress documents do.
- 2026-11-30: [ADR 0019](0019-reminder-schedule.md), Proposed, adds `reminders.nextAt` to `accounts/{uid}`. The learner and the reminder function write it.
- 2026-11-30: [ADR 0020](0020-error-report-writers.md) supersedes the writers of `learners/{uid}`, `learners/{uid}/words/{pageId}` and `learners/{uid}/reports/r{reportSeq}` in [Layout](#layout). The report patch also writes an own word, functions write `answeredReports` and the admin script updates reports.
- 2026-12-01: An active learner causes about 106 reads a day, functions included, because each interactive model call reads `platform/config` once. The free reads cover about 471 such learners. The [Bounds](#bounds) keep the figures of their date. Source: [model calls](../specs/claude-integration.md#model-calls).
- 2026-12-06: [ADR 0022](0022-learner-document-listener.md) supersedes the sentence of [Layout](#layout) that the app listens only to the account document. The app also listens to `learners/{uid}`.
- 2026-12-08: [ADR 0023](0023-several-sources-per-account.md) supersedes the sentence of [Invariants](#invariants) that an account has at most one source. An account links several sources up to the limit in Project limits. One Doc still links to one account.
- 2026-12-10: [ADR 0024](0024-learner-grant-for-doc-reads.md) adds `grants/{uid}` to [Layout](#layout), written by functions. No client reads it.
