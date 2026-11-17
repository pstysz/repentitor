# Stage spec: Data

Status: Draft. It holds the mechanisms of stage "Data" in [roadmap.md](../roadmap.md#stage-3-data).

[ADR 0007](../adr/0007-data-model.md) holds the decision, the invariants and the bounds.
This file holds the mechanisms behind them and the tests that prove them.
Vendor facts without a source here come from the sources of ADR 0007.

## Paths

- Platform collections hang under fixed documents, because a document path has an even number of segments.
- In the field table, the rows from `sources` to `reports` are subcollections of `learners/{uid}`.
- Every other row of the field table is a full path from the database root.
- The limit check reads one `usage/{uid}` document. A closed month moves to `months/{YYYY-MM}`.
- The `docLinks` key is a hash of the Doc id, so a transaction finds the entry by Doc id.
- The hash gives a fixed key, not secrecy. The raw id stays in the source document.

## Entry keys

- Grammar: `key = lessonId ":" id | lessonId ":ex:" id | "own:" id`.
- `lessonId` is `[LH]` followed by 2 or more digits. It never equals `own`, so a key parses one way only.
- `id` matches `^[A-Za-z0-9_-]{1,32}$`.
- An item key is `{lessonId}:{id}`, for example `L01:L01-c01`.
- An exercise key is `{lessonId}:ex:{id}`, for example `L01:ex:L01-e01`.
- An own word key is `own:{id}`, for example `own:w1`.
- An item entry lives in `progress/{lessonId}` under `items.{id}`.
- An exercise entry lives in `progress/{lessonId}` under `exercises.{id}`.
- An own word entry lives in `words/{pageId}` under `items.{id}`. The page comes from the word, not from the key.
- `packages/core/src/entry/key.ts` builds and parses keys. It rejects any other string.

## Fields per document

Learner writes may touch only the learner fields below.
A create checks `request.resource.data.keys()` against them.
An update checks `request.resource.data.diff(resource.data).affectedKeys()` against them.
So function-written fields in the same document, such as `consents` and `levelSuggestion`, stay valid.
Neither check needs a lookup read.

| Document | Fields | Learner fields | Extra rule |
|---|---|---|---|
| `accounts/{uid}` | settings: UI language, timezone, reminder time and days. Push tokens, `consents` | UI language, timezone, reminder time and days, push tokens | |
| `learners/{uid}` | profile: display name, origin, native language, CEFR level, interests, `levelSuggestion`, `openReports`, `reportSeq` | display name, origin, native language, CEFR level, interests, `openReports`, `reportSeq` | the counters follow [Report counters](#report-counters) |
| `sources/{sourceId}` | Doc link, section hashes in `sections`, sync state, lease `{runId, at}` | none | |
| `lessons/{lessonId}` | content, `promptVersion`, `explanations.{itemId}` of hard items, `updatedAt`, `deletedAt` of a tombstone | none | |
| `progress/{lessonId}` | review state of one lesson: `schemaVersion`, `updatedAt`, `items.{id}`, `exercises.{id}` | `items`, `exercises`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops |
| `words/{pageId}` | own words of one month: `schemaVersion`, `updatedAt`, `words.{id}`, `items.{id}`, `explanations.{id}` | `words`, `items`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops. `explanations` follow [Own word removal](#own-word-removal) |
| `stats/{YYYY-MM}` | `schemaVersion`, `activeDays`, `days.{DD}` counters | `schemaVersion`, `activeDays`, `days` | increments and `arrayUnion()`. `schemaVersion` never drops |
| `stats/summary` | cache: `schemaVersion`, `at`, streak, last day, due and hard counts | all | last write wins. `schemaVersion` never drops |
| `reviewLog/{YYYY-MM-DD}` | answers of one learner-local day: `schemaVersion`, `r.{reviewId}` records | `schemaVersion`, `r` | field-path updates. The diff of `r` has added keys only. `schemaVersion` never drops |
| `reports/r{reportSeq}` | the report fields | the report fields | create only, with status `open` and the id `r{new reportSeq}` |
| `docLinks/{sha256(docId)}` | `uid`, `sourceId`, `createdAt` | none | |
| `usage/{uid}` | limit override, a `current` block for the month and the day, open cost reservations | none | |
| `usage/{uid}/months/{YYYY-MM}` | closed months | none | |
| `platform/config` | `serviceState`, switches, limits, models, prices, policy and terms versions | none | |
| `platform/usage` | a global `current` block: cost, open reservations, import pool, sign-ups | none | |
| `platform/usage/months/{YYYY-MM}` | closed months | none | |
| `platform/stats/days/{YYYY-MM-DD}` | daily platform aggregate | none | |
| `platform/admin/reports/{uid}_{reportId}` | admin mirror of reports that are not final, with the `uid` | none | |
| `platform/admin/syncFailures/{uid}` | admin mirror of failing syncs | none | |
| `auditLog/{id}` | admin actions, `subjectUid` of the account acted on | none | |

The learner profile is the five profile fields of `learners/{uid}`.
The CEFR level is one of `A1`, `A2`, `B1`, `B2`, `C1` and `C2`.
## Onboarding and consent

- The app creates `accounts/{uid}` and `learners/{uid}` at onboarding, in one batch of learner writes.
- The create of `learners/{uid}` sets `openReports` and `reportSeq` to 0 and leaves out `levelSuggestion`.
- The create of `accounts/{uid}` leaves out `consents`.
- The consent callable runs after the onboarding batch is committed, never before it.
- So the learner create never meets a function-written field.
- The callable records consent in `accounts/{uid}.consents.{policyVersion}_{termsVersion}`.
- It checks the versions against `platform/config` and sets `acceptedAt` to the server time.
- The rules for `openReports`, `reportSeq` and the report id are in [Report counters](#report-counters).

## Report counters

The report cap and its bounds are in [ADR 0008](../adr/0008-claude-api-cost-guards.md#report-cap).

- Rules cannot count documents, so a counter `openReports` in `learners/{uid}` holds the number of open reports.
- A second counter `reportSeq` in the same document only grows. Onboarding sets both to 0.
- The learner raises `reportSeq` and `openReports` by 1 together, only in the batch that creates report `r{new reportSeq}`.
- The report id must equal `r` followed by the new `reportSeq`.
- The new `openReports` must be at most the cap of ADR 0008.
- Rules read the new `reportSeq` with `getAfter()`, so every create in one batch would need the same id.
- That `getAfter()` read enforces the batch rule of [ADR 0008](../adr/0008-claude-api-cost-guards.md#report-cap).
- The decrease of `openReports` is 1 per report, applied at its final status. ADR 0008 names the only process that lowers it.
- Offline batches apply in order, so a queued report over the [cap of ADR 0008](../adr/0008-claude-api-cost-guards.md#report-cap) fails alone.

## Word pages, hard flags and level

- A full month opens page `{YYYY-MM}-2`.
- The legacy import brings no own words.
- Words, review state and explanations share the page, so one read loads all three.
- The hard flag is the field `hard: {state, at, auto}` of an entry state.
- A function writes the explanation of a hard lesson item into the lesson.
- A function suggests a level from imported lessons and homework.
- A "Suggest my level" button repeats the estimate within the limits of ADR 0008.

## Admin mirrors

- The report trigger mirrors every report that is not final and removes the mirror at a final status.
- Sync writes `platform/admin/syncFailures/{uid}` on failure and removes it after the next success.
- The admin account list comes from Firebase Auth through an admin function.

## Indexes

Maps that no query filters are exempt from indexing.

- `firestore.indexes.json` exempts `items` and `exercises` in `progress`.
- It also exempts `words`, `items` and `explanations` in word pages, `days` in `stats`, `r` in `reviewLog` and `sections` in `sources`.
- The content arrays and `explanations` in `lessons` are exempt too. `updatedAt` stays indexed.
- The daily sum needs a collection-group index on `activeDays` in `stats`.

## Writes across devices

- The first write to a progress document, word page or stats month is a merge write.
- That write is `setDoc()` with `merge: true`, and it creates the document. The first write to `stats/summary` creates it.
- Later progress writes are field-path updates of `items.{itemId}` and `exercises.{exerciseId}`.
- `updateDoc()` fails when the document does not exist.
- So the client updates only a document that exists in its cache, and merges otherwise.
- No process deletes a progress document while the account exists, so a queued update always finds it.
- An entry state has a fixed shape with every field present, so a merge keeps no stale field.
- The one document of an answer includes the linked item of an exercise.
- An answer also writes its review log records as field-path updates of `r.{reviewId}`, in one write.
- The first write to a day of the review log is a merge write, as for progress documents.
- A client-generated `reviewId` keeps records from two devices apart.
- The `increment()` writes of ADR 0007 target `days.{DD}.{counter}`, so counters stay correct across devices.
- Map keys go into field paths as `FieldPath` segments.
- The app never awaits a write in the answer path, because the promise waits for the server.

### Day counters and summary

- The app flushes day counters every 20 answers, at session end and when the page is hidden.
- Each flush also sets `days.{DD}.buckets`, the interval histogram. It is a snapshot, so the last write wins.
- A crash can lose up to 19 answers of counters, never review state.
- The app writes `stats/summary` at session end and on hide.
- Each start recomputes it from the stats months.
- So a stale write from an offline device lasts until the next start.

### Own word removal

- Deleting an own word removes its `words`, `items` and `explanations` entries with `deleteField()`.
- Rules let the learner remove an `explanations` entry, never add or change one.
- A queued review from another device can recreate a state without its word.
- The loader ignores such a state, and the next write to the page removes it.

## Delta loading

- At start the app renders from the cache, then queries each collection for `updatedAt` after its watermark.
- The watermark is the largest `updatedAt` of the last server read of that collection.
- An unchanged collection costs one read and no document bytes.
- Own writes come back once, because another device may have changed the same document.
- The app stores the document count with the watermark. A cache with fewer documents triggers a full read.
- The cache size is `CACHE_SIZE_UNLIMITED`, so the SDK never evicts these documents.
- A new device, a reinstall or a cleared cache starts with one full read.
- Listeners stay only on `accounts/{uid}`, the source document and `platform/config`.
- A finished sync updates the source document, and the app then runs a delta read of lessons.
- A delta read sees a removed lesson through its tombstone.

## Offline cache

- The web client turns on the persistent local cache with the multi-tab manager. It is off by default.
- The first render comes from the cache, so a returning start does not wait for the network.
- The cache survives between sessions, so sign-out terminates the client and clears it.

## Budget arithmetic

The totals are the bounds of ADR 0007. This section holds their inputs.

The prices are in the [Context of ADR 0007](../adr/0007-data-model.md#context).

The reference learners are in the [bounds of ADR 0007](../adr/0007-data-model.md#bounds).

Full starts, for comparison with the delta start bounds of ADR 0007:

| Per active learner | Full start, new | Full start, one year |
|---|---|---|
| Documents per start | 48 | 219 |
| Bytes per start | 0.8 MB | 4.1 MB |
| Reads a day, functions included | 144 | 486 |
| Learners within the free reads a day | 347 | 102 |
| Egress a month | 47 MiB | 236 MiB |
| Learners within the free egress a month | 217 | 43 |

Reads:
- A start also reads the settings, the profile, `platform/config`, the source, the stats month and the summary.
- Functions add 48 reads per learner a day. The cost guard takes 40 of them, 4 per model call.
- Sync sections take about 1, at 4 reads per section and the 8 sections a month of ADR 0008.
- The cost guard and the recording of sync cost are in the [Claude integration stage spec](claude-integration.md#cost-guard).
- Their reads and writes count here.

Daily writes of an active learner:

| Source | Writes a day |
|---|---|
| progress | 100 |
| review log, 1 per answer | 100 |
| cost guard, 4 per model call | 40 |
| sync sections, 4 per section at 8 sections a month | 1 |
| stats and summary | 11 |
| sync lease, 2 per run at 4 runs a day, from the 6-hour check of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#decision) | 8 |

A linked learner who does not train still causes the 8 lease writes.

Split of the monthly Firestore cost total in the [bounds of ADR 0007](../adr/0007-data-model.md#bounds):

| Item | USD a month |
|---|---|
| writes | 7.34 |
| backups | 8.00 |
| PITR | 1.30 |
| reads, egress and storage | 2.57 |

Full starts would add about 26 USD of egress and 4 USD of reads a month.
PITR costs 0.13 USD a month at 100 one-year learners.

Review log inputs:
- A record holds the entry key, the answer time, the rating, the outcome and the answer duration.
- With its map key, a record stores about 90 bytes.
- An exercise answer with a linked item writes 2 records.
- The bound counts half the answers as such answers, so 150 records a day.
- A one-year learner answers on 250 days, so the log holds about 3.2 MiB.
- The legacy import adds up to 8 records per entry, about 3.2 MiB for the operator's account once.
- Backups and PITR grow with the stored data, so the log raises them as well.
- An override adds one progress write and one log write. Overrides are rare and stay outside the bounds.

## Backup and restore

- Firestore picks the time of day of the daily backup.
- Daily and weekly backup schedules each keep backups up to 14 weeks.
- So the daily schedule covers the backup retention of [ADR 0011](../adr/0011-privacy-and-data-rights.md#retention), and no weekly schedule is needed.
- A restore goes to a new database, and its reads are billed.
- For one learner, a tool in `tools/` copies the documents back with `mergeProgress` and deletes the database.
- The merge rules are in [ADR 0007](../adr/0007-data-model.md#decision).

## Schema versions

- Each entry state also carries a shape version `v`, since an older build can write into a newer document.
- Rules check only `schemaVersion`. Code validates `v` on read.
- [ADR 0012](../adr/0012-repetition-algorithm.md) and the [Core logic stage spec](core-logic.md#entry-state) define the entry fields.
- Code reads every known version and writes only the current one.
- A field-path update leaves `schemaVersion` as stored, so it passes the no-drop check.
- A function migrates documents on the previous version before the next change.
- Review times and due dates are client epoch milliseconds, because reviews happen offline.

## Day boundary

- `accounts/{uid}.timezone` is an IANA name set at onboarding.
- A day starts at local midnight. Every device of the account uses this timezone.
- A timezone change keeps the stored days, so a streak can gain or lose one day.
- The app computes the streak from the day keys. `stats/summary.streak` is a cached copy for the first render.
- The reminder function reads the stats months, not the summary.
- `platform/stats/days/{YYYY-MM-DD}` sums the learner-local days with that key.
- The sum runs daily at 12:00 UTC, when every timezone has closed the previous day.
- One `array-contains-any` query on `activeDays` finds the learners of the last 7 days.
- The sum rewrites those 7 days and caps each learner's day at plausible bounds.

## Tests

- The unit test `packages/core/src/progress/merge.test.ts` covers the same-entry conflict and disjoint entries.
- The same test covers the union of review log records from two copies.
- An emulator test rejects a write that changes or removes an existing review log record.
- A unit test of the client write layer asserts field-path updates and never a whole-document `setDoc()`.
- Emulator tests cover the queued update, the rejected `schemaVersion` drop and the orphan state.
- They also cover a batch with two reports, which rules reject.

## Sources

- https://firebase.google.com/docs/reference/js/firestore_.md (`updateDoc()` on a missing document, write promises)
- https://firebase.google.com/docs/firestore/manage-data/enable-offline (web persistence, multi-tab manager, cache size)
- https://firebase.google.com/docs/firestore/query-data/queries (`array-contains-any`)
