# 0007. Data model

## Status
Accepted

Date: 2026-11-05

## Context
Learners train offline on several devices and sync later.
Functions write content. A learner writes only own settings, profile, progress, words, stats and reports.
The admin panel must work without scans over learner collections, and at most one day of progress may be lost.
Prompts need learner facts such as level and native language, which the public repository must not hold.
The legacy app keeps one document per reviewed entry, own word, hard item and day, and reads all at boot.

Firestore facts for the Standard edition at `europe-west4`, the location of ADR 0002:
- The free quota, held by the database of ADR 0002, is 50,000 reads, 20,000 writes and 20,000 deletes a day.
- The free quota also covers 1 GiB stored and 10 GiB of internet egress a month.
- PITR data, backup data and restores have no free usage.
- 100,000 reads cost 0.034 USD and 100,000 writes 0.102 USD. Egress beyond 10 GiB costs 0.12 USD per GiB.
- Stored and PITR data cost 0.17 USD and backup data 0.035 USD per GiB a month. A restore costs 0.23 USD per GiB.
- A document holds at most 1 MiB and 40,000 index entries. Map subfields are indexed by default.
- A query bills every returned document and at least one read.
- With the persistent cache, a listener disconnected for over 30 minutes is billed as a new query.
- `updateDoc()` fails when the document does not exist.
- No fixed write rate per document is published. The counter guide sizes one shard at one increment per second.
- A managed export bills one read per exported document.
- Daily and weekly backup schedules each keep backups up to 14 weeks.
- A backup stays in the database location and restores into a new database.
- Point-in-time recovery (PITR) keeps one version per minute for 7 days.

## Options

### Review state and history

#### Option 1: One document per reviewed entry, own word, hard item and day
- Cost: none, it is the legacy shape.
- Gain: one small write per answer.
- Loss: a one-year learner reads 5,281 documents per start.

#### Option 2: One progress document per learner
- Cost: a migration of the legacy shape.
- Gain: one progress document per start.
- Loss: 4,700 entries at about 300 bytes make about 1.4 MB, over the 1 MiB limit.

#### Option 3: Progress per lesson, own words in month pages, history in month documents
- Cost: a migration of the legacy shape and field-path writes.
- Gain: two documents per lesson and a fixed few more. History adds one document a month.
- Loss: two devices that answer the same entry offline keep only the write that arrives last.

### Loading at app start

#### Option 4: A full read of every collection at each start
- Cost: none beyond the queries.
- Gain: the simplest client.
- Loss: a one-year learner moves 3.5 MB per start. The free egress then covers about 51 such learners.

#### Option 5: Listeners on every collection
- Cost: open listeners while the app runs.
- Gain: live updates across devices.
- Loss: after 30 minutes disconnected a listener bills a full read again, and own writes update it.

#### Option 6: Delta reads by update timestamp
- Cost: an `updatedAt` field, lesson tombstones and a fallback to a full read.
- Gain: a start reads about 24 documents and 0.23 MB, whatever the history size.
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
- Cost: one read per document, as in option 10.
- Gain: no export code.
- Loss: an import works per collection group, not per learner.

#### Option 12: Firestore scheduled backups
- Cost: each retained backup at full size. Thirty daily backups cost 0.41 USD a month at 100 learners.
- Gain: no reads, no code and a consistent snapshot in the database location.
- Loss: a restore creates a new database. Restoring one learner means restore, copy and delete.

#### Option 13: Point-in-time recovery alone
- Cost: PITR data at the stored data price, with no free usage.
- Gain: one version per minute, and a stale read restores single documents.
- Loss: the window is 7 days, not 30.

### Learner profile

#### Option 14: Profile facts in prompts or code
- Cost: none.
- Gain: simple.
- Loss: personal data in the repository and no support for other learners.

#### Option 15: An admin-maintained profile
- Cost: manual work per learner.
- Gain: consistent data.
- Loss: no self-service.

#### Option 16: A profile the learner owns and edits
- Cost: a profile screen and rules.
- Gain: self-service and no personal data in the repository.
- Loss: self-reported data can be wrong.

## Decision
Use option 3 for review state, option 6 for loading and option 9 for platform counters.
Use option 12 with PITR for backups, and option 16 for the profile.
The app uses the `(default)` database of ADR 0002.

### Layout

| Path | Holds | Written by |
|---|---|---|
| `users/{uid}` | settings: UI language, timezone, reminder time and days. Push tokens, `consents` | learner. Functions write `consents` and remove rejected push tokens |
| `students/{uid}` | learner profile, `levelSuggestion`, `openReports`, `reportSeq` | learner. Functions write `levelSuggestion`. The learner raises `openReports` and `reportSeq` only by +1, in the batch that creates one report. Only functions lower `openReports` |
| `students/{uid}/sources/{sourceId}` | Doc link, section hashes, sync state, lease `{runId, at}` | functions |
| `students/{uid}/lessons/{lessonId}` | content, `promptVersion`, `explanations.{itemId}`, `updatedAt`, `deletedAt` | functions |
| `students/{uid}/progress/{lessonId}` | `schemaVersion`, `updatedAt`, `items.{id}`, `exercises.{id}` | learner, field paths only |
| `students/{uid}/words/{pageId}` | own words of one month: `words.{id}`, `items.{id}`, `explanations.{id}`, `updatedAt` | learner, field paths only. Functions write `explanations` |
| `students/{uid}/stats/{YYYY-MM}` | `schemaVersion`, `activeDays`, `days.{DD}` counters | learner, increments |
| `students/{uid}/stats/summary` | cache: `at`, streak, last day, due and hard counts | learner, last write wins |
| `students/{uid}/reports/r{reportSeq}` | error reports | learner creates, functions update |
| `docLinks/{sha256(docId)}` | `uid`, `sourceId`, `createdAt` | functions, in a transaction |
| `usage/{uid}` | limit override, a `current` block for the month and the day, open cost reservations | functions |
| `usage/{uid}/months/{YYYY-MM}` | closed months | functions |
| `platform/config` | `serviceState`, switches, limits, models, prices, policy and terms versions | functions. The budget handler raises `serviceState`. Other changes go only through admin functions |
| `platform/usage` | global `current` block: cost, `deletedCost`, open reservations, import pool, sign-ups | functions |
| `platform/usage/months/{YYYY-MM}` | closed months | functions |
| `platform/stats/days/{YYYY-MM-DD}` | daily platform aggregate | scheduled function |
| `platform/admin/reports/{uid}_{reportId}` | admin mirror of reports that are not final, with the `uid` | functions |
| `platform/admin/syncFailures/{uid}` | admin mirror of failing syncs | functions |
| `auditLog/{id}` | admin actions, `subjectUid` of the account acted on | functions |

Learners read their own `users/{uid}`, `students/{uid}` tree and `usage/{uid}`, and `platform/config`.
Only the `admin` claim reads the rest of `platform/*` and `auditLog`. No client reads `docLinks`.
Platform collections hang under fixed documents, because a document path has an even number of segments.
The limit check reads one `usage/{uid}` document. A closed month moves to `months/{YYYY-MM}`.
The `docLinks` key is a hash of the Doc id, so a transaction finds the entry by Doc id.
The hash gives a fixed key, not secrecy. The raw id stays in the source document.

A word page holds at most 200 words of one month. A full month opens page `{YYYY-MM}-2`.
At about 2.5 KB per word with its explanation, an offline overshoot of the cap stays under 1 MiB.
The legacy import fills pages by creation date with the same cap.
Words, review state and explanations share the page, so one read loads all three.
The learner writes the words and their review state.
A function writes the model-generated `explanations.{id}`, because it is content.
The hard flag is the field `hard: {state, at, auto}` of an entry state.
A function writes the explanation of a hard lesson item into the lesson, because it is content.

A callable function records consent in `users/{uid}.consents.{policyVersion}_{termsVersion}`.
It checks the versions against `platform/config` and sets `acceptedAt` to the server time.
Rules deny learner writes to `consents`, so they need no lookup read and the entries stay append-only.

The report trigger mirrors every report that is not final and removes the mirror at a final status.
Sync writes `platform/admin/syncFailures/{uid}` on failure and removes it after the next success.
The admin account list comes from Firebase Auth through an admin function.
The admin panel reads `platform/*`, `auditLog` and single documents by path, never learner collections.
`usage/{uid}`, the `docLinks` entry, mirror entries and `auditLog` entries are account data outside the uid trees.
Export and deletion in ADR 0011 cover them.

`firestore.indexes.json` exempts maps that no query filters: `items` and `exercises` in `progress`.
It also exempts `words`, `items` and `explanations` in word pages, `days` in `stats` and `sections` in `sources`.
The content arrays and `explanations` in `lessons` are exempt too. `updatedAt` stays indexed.
The daily sum needs a collection-group index on `activeDays` in `stats`.

### Creation and learner fields
The app creates `users/{uid}` and `students/{uid}` at onboarding, in one batch of learner writes.
Rules accept a create only when the path id equals `request.auth.uid`.
The create of `students/{uid}` sets `openReports` and `reportSeq` to 0 and leaves out `levelSuggestion`.
The create of `users/{uid}` leaves out `consents`.
The consent callable runs after the onboarding batch is committed, never before it.
So the learner create never meets a function-written field.

Learner writes may touch only the learner fields below.
A create checks `request.resource.data.keys()` against them.
An update checks `request.resource.data.diff(resource.data).affectedKeys()` against them.
So function-written fields in the same document, such as `consents` and `levelSuggestion`, stay valid.
The paths from `progress` down sit under `students/{uid}`.

| Document | Learner fields | Extra rule |
|---|---|---|
| `users/{uid}` | UI language, timezone, reminder time and days, push tokens | `consents` never in the touched keys |
| `students/{uid}` | display name, origin, native language, CEFR level, interests, `openReports`, `reportSeq` | both only +1 together, in the batch that creates report `r{new reportSeq}` |
| `progress/{lessonId}` | `items`, `exercises`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops |
| `words/{pageId}` | `words`, `items`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops. The learner may only remove an `explanations` entry, with its word |
| `stats/{YYYY-MM}` | `schemaVersion`, `activeDays`, `days` | increments and `arrayUnion()`. `schemaVersion` never drops |
| `stats/summary` | `schemaVersion`, `at`, streak, last day, due and hard counts | last write wins. `schemaVersion` never drops |
| `reports/r{reportSeq}` | the report fields | create only, with status `open` and the id `r{new reportSeq}` |

The first write to a progress document, word page or stats month is a merge write. It creates the document.
The first write to `stats/summary` creates it.

The rules for `openReports`, `reportSeq` and the report id are set in ADR 0008, with the report cap.

### Writes across devices
The first write to a progress document is a merge write, `setDoc()` with `merge: true`.
Later writes are field-path updates of `items.{itemId}` and `exercises.{exerciseId}`.
The client updates only a document that exists in its cache, and merges otherwise.
No process deletes a progress document while the account exists, so a queued update always finds it.
An entry state has a fixed shape with every field present, so a merge keeps no stale field.
Rules let the learner change only `items`, `exercises`, `schemaVersion` and `updatedAt`, which must equal `request.time`.

One answer writes one document, including the linked item of an exercise.
Answers from two devices to different entries both survive.
For the same entry the last write wins. The accepted loss is one review.
Counters stay correct, because they are `increment()` writes on `days.{DD}.{counter}`.
`activeDays` grows with `arrayUnion()`. Map keys go into field paths as `FieldPath` segments.

The app flushes day counters every 20 answers, at session end and when the page is hidden.
A crash can lose up to 19 answers of counters, never review state.
`stats/summary` is a cache, written at session end and on hide. The last write wins.
Each start recomputes it from the stats months.
So a stale write from an offline device lasts until the next start.
The app never awaits a write in the answer path, because the promise waits for the server.

Deleting an own word removes its `words`, `items` and `explanations` entries with `deleteField()`.
Rules let the learner remove an `explanations` entry, never add or change one.
A queued review from another device can recreate a state without its word.
The loader ignores such a state, and the next write to the page removes it.

Restores merge a recovered copy into live data with `mergeProgress` in `packages/core`.
Per entry it keeps the later review. For counters it keeps the larger value.
The test `packages/core/src/progress/merge.test.ts` covers the same-entry conflict and disjoint entries.
Emulator tests in the "Data" stage cover the queued update, the rejected `schemaVersion` drop and the orphan state.
They also cover a batch with two reports, which rules reject.

The cost guard and the recording of sync cost are set in ADR 0008. Their reads and writes count below.

### Delta loading
Lessons, progress documents and word pages carry `updatedAt`, a server timestamp.
At start the app renders from the cache, then queries each collection for `updatedAt` after its watermark.
The watermark is the largest `updatedAt` of the last server read of that collection.
An unchanged collection costs one read and no document bytes.
Own writes come back once, because another device may have changed the same document.
A removed lesson stays as a tombstone with `deletedAt`, so a delta read sees the removal.
The app stores the document count with the watermark. A cache with fewer documents triggers a full read.
The cache size is `CACHE_SIZE_UNLIMITED`, so the SDK never evicts these documents.
A new device, a reinstall or a cleared cache starts with one full read.
Listeners stay only on `users/{uid}`, the source document and `platform/config`.
A finished sync updates the source document, and the app then runs a delta read of lessons.

### Read and egress budget
Reference learners:
- A new learner has the first import of 20 lessons and one month of training.
- A one-year learner has 100 lessons, 200 own words in 12 pages and 250 training days.
- A lesson is about 20 KB, and its progress document about 13.5 KB for 45 entries.
- An active learner starts the app twice a day, answers 100 cards and makes 10 model calls.
- A session touches about 15 progress documents, which the next start reads again.

A start also reads the settings, the profile, `platform/config`, the source, the stats month and the summary.
Functions add 48 reads per learner a day. The cost guard takes 40 of them, 4 per model call.
The daily recompute of `platform/usage` in ADR 0008 takes 1.

| Per active learner | Full start, new | Full start, one year | Delta start, any history |
|---|---|---|---|
| Documents per start | 48 | 219 | 24 |
| Bytes per start | 0.7 MB | 3.5 MB | 0.23 MB |
| Reads a day, functions included | 144 | 486 | 96 |
| Learners within 50,000 reads a day | 347 | 102 | 520 |
| Egress a month | 40 MiB | 200 MiB | 13 MiB |
| Learners within 10 GiB egress a month | 256 | 51 | 779 |

The legacy layout reads 5,281 documents per start for the one-year learner.
Month documents, the entry field `hard` and per-lesson progress replace its day, hard and entry documents.

An active learner causes about 159 document writes a day:
- 100 progress writes.
- 40 cost guard writes, 4 per model call.
- 11 stats and summary writes.
- 8 sync lease writes, 2 per run at 4 runs a day.

A linked learner who does not train still causes the 8 lease writes.
The 20,000 free writes cover about 125 active learners, so writes bind first.
At 1,000 active one-year learners Firestore costs about 10.31 USD a month.
Writes take 4.25, backups 4.10, PITR 0.66, and reads, egress and storage 1.30.
Full starts would add about 22 USD of egress and 4 USD of reads a month.
Storage is an estimate of about 4 MiB per one-year learner, so the free 1 GiB holds about 250.

### Backups
A daily backup schedule on `(default)` keeps each backup for 30 days.
The daily schedule allows up to 14 weeks, so no weekly schedule is needed.
Firestore picks the time of day.
Backups cost no reads. Storage costs 0.41 USD a month at 100 one-year learners and 4.10 at 1,000.
A restore goes to a new database at 0.23 USD per GiB, and its reads are billed.
For one learner, a tool in `tools/` copies the documents back with `mergeProgress` and deletes the database.
PITR is turned on when the first real learner data arrives.
A stale read then restores single documents to the minute within 7 days.
PITR costs 0.07 USD a month at 100 one-year learners and 0.66 at 1,000.
The recovery point is one minute within 7 days and one day within 30 days.
The per-learner JSON export stays only for data rights, see ADR 0011.

### Versioning and time
Progress documents, word pages, stats months and the summary carry `schemaVersion`, as lessons do.
Each entry state also carries a shape version `v`, since an older build can write into a newer document.
Rules check only `schemaVersion`. Code validates `v` on read.
The repetition algorithm ADR of the "Core logic" stage defines the entry fields.
Code reads every known version and writes only the current one.
Rules accept the current and the previous `schemaVersion`, so an offline client on an old build still syncs.
A write must not lower `schemaVersion`. Rules require the new value to be at least the stored value.
A field-path update leaves `schemaVersion` as stored, so it passes this check.
A merge write from an old build into a document already on the newer version is rejected.
A function migrates documents on the previous version before the next change.
Review times and due dates are client epoch milliseconds, because reviews happen offline.

Day keys `YYYY-MM-DD` use the account timezone `users/{uid}.timezone`, an IANA name set at onboarding.
A day starts at local midnight. Every device of the account uses this timezone.
A timezone change keeps the stored days, so a streak can gain or lose one day.
The app computes the streak from the day keys. `stats/summary.streak` is a cached copy for the first render.
The reminder function reads the stats months, not the summary.
`platform/stats/days/{YYYY-MM-DD}` sums the learner-local days with that key.
The sum runs daily at 12:00 UTC, when every timezone has closed the previous day.
One `array-contains-any` query on `activeDays` finds the learners of the last 7 days.
The sum rewrites those 7 days and caps each learner's day at plausible bounds.
Usage keys use UTC, so a timezone change cannot reset a daily limit.

### Offline cache
The web client turns on the persistent local cache with the multi-tab manager. It is off by default.
The first render comes from the cache, so a returning start does not wait for the network.
The cache survives between sessions, so sign-out terminates the client and clears it.

### Learner profile
The learner owns the profile under `students/{uid}`: display name, origin, native language, CEFR level and interests.
Timezone, UI language and reminder time and days are settings under `users/{uid}`.
The CEFR level is one of `A1`, `A2`, `B1`, `B2`, `C1` and `C2`.
A function suggests a level from imported lessons and homework in `levelSuggestion`, never in the learner's field.
A "Suggest my level" button repeats the estimate within the limits of ADR 0008.

## Consequences
- Positive: a start reads about 24 documents, whatever the history size.
- Positive: two devices that answer different entries never overwrite each other.
- Positive: offline training writes only own documents and needs no function.
- Positive: `platform/*` stays function-only, and the admin panel runs no scan.
- Positive: backups cost no reads, and PITR restores single documents to the minute.
- Positive: no personal data in the repository, and the learner controls the level.
- Negative: two answers to the same entry keep only the later arrival.
- Negative: two offline devices that create report `r{n}` at once keep only the first to arrive.
- Negative: an old build's merge write into a newer document is rejected, and that write is lost.
- Negative: rules cannot tell an increment from a plain write, so a learner can inflate own stats.
- Negative: platform totals lag by up to a day. Answers synced after 7 days stay out of them.
- Negative: `platform/usage` takes two writes per interactive call and needs shards above one write per second.
- Negative: restoring one learner needs a new database, a copy and a delete.
- Negative: a wrong self-chosen level can weaken generated content.
- Follow-up: the "Data" stage writes the rules, the index exemptions and the tests named above.

## Sources
- https://firebase.google.com/docs/firestore/quotas (free quota, one free database, document size, index entries)
- https://cloud.google.com/firestore/pricing (prices per location, PITR, backup, restore and network egress)
- https://firebase.google.com/docs/firestore/pricing (query and listener billing, the 30-minute rule)
- https://firebase.google.com/docs/firestore/best-practices (update rate per document, exemptions for large maps)
- https://firebase.google.com/docs/firestore/solutions/counters (one increment per second per shard)
- https://firebase.google.com/docs/firestore/query-data/index-overview (map subfield indexing, exemptions, collection group scope)
- https://firebase.google.com/docs/firestore/query-data/queries (`array-contains-any`)
- https://firebase.google.com/docs/reference/js/firestore_.md (`updateDoc()` on a missing document, write promises)
- https://firebase.google.com/docs/firestore/manage-data/enable-offline (web persistence, multi-tab manager, cache size)
- https://firebase.google.com/docs/firestore/manage-data/export-import (export billing)
- https://firebase.google.com/docs/firestore/backups (schedules, 14-week retention, location, restore into a new database)
- https://firebase.google.com/docs/firestore/pitr (7-day window, minute versions)
