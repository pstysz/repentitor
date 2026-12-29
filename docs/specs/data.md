# Stage spec: Data

Status: Accepted. It holds the mechanisms of stage "Data" in [roadmap.md](../roadmap.md#stage-3-data).

[ADR 0007](../adr/0007-data-model.md) holds the decision, the invariants and the bounds.
This file holds the mechanisms behind them and the tests that prove them.
Vendor facts without a source here come from the sources of ADR 0007.

## Paths

- Platform collections hang under fixed documents, because a document path has an even number of segments.
- In the field table, the rows from `sources` to `reports` are subcollections of `learners/{uid}`.
- Every other row of the field table is a full path from the database root.
- The limit check reads `usage/{uid}` and `platform/usage`, per the [cost guard](claude-integration.md#cost-guard). A closed month moves to `months/{YYYY-MM}`.
- The `docLinks` key is the lowercase hex SHA-256 of the Doc id, so a transaction finds the entry by Doc id.
- The hash gives a fixed key, not secrecy. The raw id stays in the source document.
- A Doc source has the same key as its `docLinks` entry: `sources/{sha256(docId)}`.
- `packages/core/src/store/` holds the path builders and the document schemas.
- Times set by a device are epoch milliseconds there.
- Times set by the server, such as `updatedAt` and `createdAt`, keep their key there. The storage layer sets their type.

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
| `accounts/{uid}` | settings: `uiLanguage`, `timezone`, `reminders.on`, `reminders.time`, `reminders.days`, `reminders.language` and `reminders.nextAt`. `pushTokens`, `consents` | `uiLanguage`, `timezone`, `reminders`, `pushTokens` | functions remove a rejected push token and advance `reminders.nextAt`, per [ADR 0019](../adr/0019-reminder-schedule.md#invariants) |
| `learners/{uid}` | profile: `displayName`, `nativeLanguage`, `level`, `interests`, `levelSuggestion`, `openReports`, `reportSeq`, `answeredReports` | `displayName`, `nativeLanguage`, `level`, `interests`, `openReports`, `reportSeq` | the counters follow [Report counters](#report-counters). `answeredReports` follows [Report lifecycle](error-reports.md#report-lifecycle) |
| `sources/{sourceId}` | Doc link, `linkedAt` (the link time), section states in `sections`, first import mark, the `sync` status of the [Automation stage spec](automation.md#sync-status), lease `{runId, at}`, open or pending batch of the [Lesson pipeline stage spec](lesson-pipeline.md#handoffs). `sync.deferredAt` and the `deferred` result of [First import pool](platform.md#first-import-pool). `regenerate` in a section state and `sync.regenerationDropped` of [Lesson regeneration](platform.md#lesson-regeneration) | none | |
| `lessons/{lessonId}` | content, `promptVersion`, `hash` of the section text the lesson was built from, `explanations.items.{id}` and `explanations.exercises.{id}` of hard entries, `updatedAt`, `deletedAt` of a tombstone | none | |
| `progress/{lessonId}` | review state of one lesson: `schemaVersion`, `updatedAt`, `items.{id}`, `exercises.{id}` | `items`, `exercises`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops |
| `removed/{lessonId}` | removal marks of one lesson: `schemaVersion`, `updatedAt`, `items.{id}`, `exercises.{id}`, each the removal time | `items`, `exercises`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops. A restore removes a mark with `deleteField()`. See [ADR 0017](../adr/0017-removal-marks.md#decision) |
| `words/{pageId}` | own words of one month: `schemaVersion`, `updatedAt`, `words.{id}`, `items.{id}`, `explanations.{id}` | `words`, `items`, `schemaVersion`, `updatedAt` | `updatedAt` equals `request.time`. `schemaVersion` never drops. `explanations` follow [Own word removal](#own-word-removal) |
| `stats/{YYYY-MM}` | `schemaVersion`, `activeDays`, `days.{DD}` counters, `days.{DD}.approx` of a day the legacy import rebuilt | `schemaVersion`, `activeDays`, `days` | increments and `arrayUnion()`. `schemaVersion` never drops. The id is a month key. `activeDays` is a list of at most 31 day keys of that month. `days` is a map |
| `stats/summary` | cache: `schemaVersion`, `at`, `streak`, `lastDay`, `due` and `hard` counts, the optional 7-day `forecast` | all | last write wins. `schemaVersion` never drops |
| `reviewLog/{YYYY-MM-DD}` | answers of one learner-local day: `schemaVersion`, `r.{reviewId}` records | `schemaVersion`, `r` | field-path updates. The diff of `r` has added keys only. `schemaVersion` never drops |
| `reports/r{reportSeq}` | `key`, `lessonId` or `pageId`, `kind`, `targetId`, `reason`, `comment`, `userAnswer`, `verdict`, `snapshot`, `createdAt`, `status`, `claudeVerdict`, `resolution`, `handling` | all but `claudeVerdict`, `resolution` and `handling` | create only, with status `open`, the id `r{new reportSeq}` and `createdAt` equal to `request.time`. Statuses follow [Report statuses](#report-statuses). The function fields follow [Function fields](error-reports.md#function-fields) |
| `docLinks/{sha256(docId)}` | `uid`, `sourceId`, `createdAt` | none | |
| `grants/{uid}` | `token` ciphertext, `createdAt`, per [Doc grant](claude-integration.md#doc-grant) | none | |
| `usage/{uid}` | `override`, the limit override of [Limit override](platform.md#limit-override), `blocked`, the end of week one, a `current` block for the month and the day, open cost reservations | none | `blocked` follows [Accounts](platform.md#accounts) |
| `usage/{uid}/months/{YYYY-MM}` | closed months | none | |
| `platform/config` | `serviceState`, switches, limits with the budget thresholds, the model, effort and `max_tokens` cap per task class, prices, policy and terms versions | none | |
| `platform/usage` | a global `current` block: learner cost, admin cost, open reservations of learner calls, the import pool `day`, `cost` and `waiting`, `pool` on a first import reservation, sign-ups, hourly buckets of cost, admin cost, requests and failures | none | |
| `platform/usage/months/{YYYY-MM}` | closed months: learner cost and admin cost, the sign-ups per UTC day, and the hourly buckets of the month | none | |
| `platform/health` | `dailySumAt`, `imports`, `budget` (the ratio, the time and the `costIntervalStart` of the newest budget message, per [Budget handler](platform.md#budget-handler)), `reportIssues` (the UTC day and the count of new report issues, per [Automatic issue](platform.md#automatic-issue)) | none | |
| `platform/health/hours/{YYYY-MM-DDTHH}` | the counters of one UTC hour, per [Health tab](platform.md#health-tab): `errors`, `docs`, `sync` and `fcm` | none | |
| `platform/stats/days/{YYYY-MM-DD}` | daily platform aggregate: `active`, the `telemetry` sums, and on the newest day `weekActive`, `modelLearners` and `funnel` | none | |
| `platform/admin/reports/{uid}_{reportId}` | admin mirror of reports per [Admin mirrors](#admin-mirrors), with the `uid` | none | |
| `platform/admin/syncFailures/{uid}` | admin mirror of failing syncs | none | |
| `auditLog/{id}` | admin actions and the raises of the budget handler: `at`, `action`, `actor`, `actorUid`, `subjectUid`, `details` and `result`, per [Audit log](platform.md#audit-log) | none | |

The learner profile is the four profile fields of `learners/{uid}`: display name, native language, CEFR level and interests.
The CEFR level is one of `A1`, `A2`, `B1`, `B2`, `C1` and `C2`.
`levelSuggestion` holds `level`, `reason` and `at`, per [Level suggestion](claude-integration.md#level-suggestion).
`uiLanguage` is optional. Without it the UI follows the browser, per [UI languages](../architecture.md#ui-languages).
`uiLanguage` and `nativeLanguage` are language tags: a language with optional script and region subtags, such as `en`, `pl`, `pt-BR` and `zh-Hant`.
`reminders.on` turns reminders on or off and keeps the chosen time and days.
`reminders.days` holds ISO weekdays, 1 for Monday to 7 for Sunday.
`reminders.language` is the UI language of the push texts. `reminders.nextAt` is the next reminder time, per [ADR 0019](../adr/0019-reminder-schedule.md#invariants).
`pushTokens` holds the FCM installation ids of the account's devices, one per device.
`accountSchema` and the rules check that `pushTokens` is a list of strings within the [Push id caps](../parameters.md#project-limits). Both count UTF-16 units.
`learnerSchema` and the rules check the type and size of the profile fields. `nativeLanguage` is a string within the [native language tag length](../parameters.md#project-limits). `level` is one of the CEFR levels. `interests` is a list of strings within the [interest caps](../parameters.md#project-limits). Both count UTF-16 units.
An own word `words.{id}` holds `native`, `en`, `example`, `note`, up to 3 `accept` variants and the creation time `at`.
A lesson tombstone keeps its content and adds `deletedAt`.

## Rule generation

`firestore.rules` is generated. It is never edited by hand.
The template `firestore.rules.tmpl` holds the rule logic. It holds no field name.
Every field name in the rules comes from the schemas in `packages/core/src/store/`.
A field reference such as `{{progress,words.updatedAt}}` names its documents and a field. Each named schema must have that field.
Each field of a schema that feeds the rules has a writer tag: `learner` or `function`.
A list such as `{{progress:learner}}` holds the learner fields of a document. `{{progress:required}}` holds its fields that are not optional.
`{{schemaVersions}}` holds `ACCEPTED_SCHEMA_VERSIONS` from core.
The scalar `{{openReportCap}}` holds `OPEN_REPORT_CAP` from core.
`{{cefrLevels}}` holds the CEFR levels of `cefrLevel`. The scalars `{{nativeLanguageMax}}`, `{{interestCap}}` and `{{interestMax}}` hold the learner profile caps from core.
The pattern `{{monthKey}}` holds the source of `MONTH_KEY` from core, as a quoted string.
`tools/generate-rules.mjs` fills the placeholders. `npm run rules:generate` writes `firestore.rules`.
A field without a writer tag, a missing field, an unknown placeholder, an unused list, scalar or pattern stops the generation.
`npm run rules:check` writes nothing. It fails when the committed `firestore.rules` differs from a fresh generation.
`npm run check` runs it.

### Repeats

Rules have no loop. `{{cap*:text}}` writes `text` once per index below the scalar `cap`, with `#` replaced by the index.
The push id check and the interests check of [Fields per document](#fields-per-document) use it.

## Read rules

- Rules let an account read `accounts/{uid}`, the `learners/{uid}` tree and `usage/{uid}` only when `request.auth.uid` equals `uid`, apart from the admin reads below.
- Rules let every signed-in account read `platform/config`, with `request.auth != null`.
- Onboarding reads it before `learners/{uid}` exists.
- Rules let only an account with `request.auth.token.admin` read the rest of `platform/*` and `auditLog`.
- The `admin` claim also reads single documents of any account by path. Rules allow it `get` there, never `list`.
- No rule allows a client read of `docLinks` or `grants`.
- These rules implement the read [invariants of ADR 0007](../adr/0007-data-model.md#invariants).

## Background functions

- Background functions run the `learners/{uid}` presence check of the [Layout of ADR 0007](../adr/0007-data-model.md#layout).
- The producer rule is in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- The producers are in [Producers and devices](platform.md#producers-and-devices) of the Platform stage spec.

## Onboarding and consent

- The app creates `accounts/{uid}` and `learners/{uid}` at onboarding, in one batch of learner writes.
- The create of `learners/{uid}` sets `openReports` and `reportSeq` to 0 and leaves out `levelSuggestion`.
- The create of `accounts/{uid}` leaves out `consents`.
- The consent callable runs after the onboarding batch is committed, never before it.
- So the learner create never meets a function-written field.
- The callable records consent in `accounts/{uid}.consents.{policyVersion}_{termsVersion}`.
- It checks the versions against `platform/config` and sets `acceptedAt` to the server time.
- It never overwrites an existing key, so the [consent record](../adr/0011-privacy-and-data-rights.md#consent-record) stays append-only.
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
- `reportSchema` and the rules cap the 9 text fields at the [Report text caps](../parameters.md#project-limits) and check that each is a string. Both count UTF-16 units, so a character outside the Basic Multilingual Plane counts as 2.
- `snapshot` has no cap in the rules. The report trigger caps its serialized form before a model call, per [Request](error-reports.md#request).

### Report targets

- A report on an item or an exercise holds `lessonId`, the lesson of its `key`.
- A report on an own word holds `pageId`, the word page of the word, because the key does not name the page.
- A report holds one of the two fields, never both.
- A report filed without an answer, such as one from the lesson view, has `userAnswer` and `verdict` set to `null`. `snapshot` is `null` when the target is missing.

### Report statuses

- A report starts as `open`.
- Over a limit it stays open as `limited`, per [Error reports](../adr/0008-claude-api-cost-guards.md#error-reports) of ADR 0008.
- A report that needs a code fix waits as `needs-code` for the [Automatic issue](platform.md#automatic-issue) step. It stays open. A report whose patch fails becomes `rejected`, per [Report patch](error-reports.md#report-patch).
- The final statuses are `fixed`, `rejected` and `issued`.
- `issued` means a function or the admin turned a `needs-code` report into a GitHub issue.
- An `issued` report becomes `fixed` once its fix ships, per [Shipped fix](error-reports.md#shipped-fix). Its place under the cap is already free.

## Word pages, hard flags and level

- The first page of a month is `{YYYY-MM}`. The next pages are `{YYYY-MM}-2`, `{YYYY-MM}-3` and so on.
- The month of a page comes from the account timezone, as day keys do.
- The client counts the `words` of a page in its cache and opens the next page at the [cap of ADR 0007](../adr/0007-data-model.md#bounds).
- Rules do not enforce the cap, because ADR 0007 allows an offline overshoot.
- The legacy import brings no own words.
- Words, review state and explanations share the page, so one read loads all three.
- The hard flag is the field `hard: {state, at, auto}` of an entry state.
- A function writes the explanation of a hard lesson entry into the lesson.
- It goes under `explanations.items.{id}` or `explanations.exercises.{id}`, as entries do in progress documents.
- A word page keeps `explanations.{id}`.
- A function suggests a level from imported lessons and homework.
- A "Suggest my level" button repeats the estimate within the limits of ADR 0008.

## Admin mirrors

- The report trigger mirrors every report that is not final and removes the mirror at a final status.
- Sync writes and removes `platform/admin/syncFailures/{uid}`, per [Run failures](automation.md#run-failures). The admin unlink removes the entry of its source.
- The admin account list comes from Firebase Auth through an admin function.

## Indexes

Maps that no query filters are exempt from indexing.

- `firestore.indexes.json` exempts `items` and `exercises` in `progress` and `removed`.
- It also exempts `words`, `items` and `explanations` in word pages, `days` in `stats`, `r` in `reviewLog` and `sections` in `sources`.
- The content arrays and `explanations` in `lessons` are exempt too. `updatedAt` stays indexed.
- The daily sum needs a collection-group index on `activeDays` in `stats`.
- The queue of [First import pool](platform.md#first-import-pool) needs a collection-group index on `sync.deferredAt` in `sources`.
- The [Daily retry](error-reports.md#daily-retry) needs a collection-group index on `resolution.code` in `reports`.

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
- The first write to a removal document is a merge write.
- Later marks are field-path updates.
- No process deletes a removal document.

### Day counters and summary

- The app flushes day counters every 20 answers, at session end and when the page is hidden.
- A flush that carries day counters also sets `days.{DD}.buckets`, the interval histogram. It is a snapshot, so the last write wins.
- A crash can lose up to 19 answers of counters, never review state.
- The app writes `stats/summary` at session end and on hide.
- Each start recomputes it from the stats months and writes it once after the start read.
- The first fresh read after the page becomes visible also recomputes it and writes it once.
- So a stale write from an offline device lasts until the next start.

### Own word removal

- Deleting an own word removes its `words`, `items` and `explanations` entries with `deleteField()`.
- Rules let the learner remove an `explanations` entry, never add or change one.
- A removed `explanations` key must have no `words` entry after the write. So it goes with its word or after it.
- A queued review from another device can recreate a state without its word.
- The loader ignores such a state, and the next write to the page removes it.
- That write also removes an `explanations` entry of the state.

## Delta loading

- At start the app renders from the cache, then queries lessons, progress documents, word pages and removal documents for `updatedAt` after the watermark of each collection.
- Delta loading covers only these four collections, the ones that carry `updatedAt` per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).
- A start reads from the server the stats months from the month of the last server read through the current month.
- That server read is usually 1 document, and 2 at a month change.
- Older stats months come from the persistent cache.
- The app stores the month of its last server read of stats with the watermarks.
- A queued write into a stats month older than that stored month shows on another device after its next full read.
- The watermark is the largest `updatedAt` of the last server read of that collection.
- It keeps the stored server time. A number converted from it can lose precision and make an unchanged document come back at every start.
- A cached document with a write the server has not confirmed has no server `updatedAt` yet. It never sets the watermark.
- An unchanged collection costs one read and no document bytes.
- Own writes come back once, because another device may have changed the same document.
- The app stores the document count with the watermark. A cache with fewer documents triggers a full read.
- The cache size is `CACHE_SIZE_UNLIMITED`, so the SDK never evicts these documents.
- A new device, a reinstall or a cleared cache starts with one full read.
- A start that ends offline reads again.
- While the browser reports a network, the retries come after 5 s, 30 s and 2 min.
- Without a network, or after the last retry, the read waits for the next `online` event.
- An `online` event after an offline read cancels a pending retry, restarts the retries and reads at once.
- An `online` event during a running read starts one more read when that read ends offline.
- When the page becomes visible, the app reads again as on an `online` event. A running full read absorbs it. A delta read of lessons that hears it emits nothing and is followed by a full read.
- A re-read shows no loading state.
- Listeners stay only on `accounts/{uid}`, `learners/{uid}`, the `sources` collection and `platform/config`. The listener on `learners/{uid}` follows [ADR 0022](../adr/0022-learner-document-listener.md).
- The report list reads `reports` from the server when it opens. That read is outside the start.
- A finished sync updates a source document, and the app then runs a delta read of lessons.
- That read also reads the stats months from the server, through the current month.
- Its first month is that of the visit's last full read, not the stored month, which another tab can move.
- A delta read sees a removed lesson through its tombstone.
- A removal or a restore applies to local data at once and survives the next load.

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
| Reads a day, functions included | 154 | 496 |
| Learners within the free reads a day | 324 | 100 |
| Egress a month | 47 MiB | 236 MiB |
| Learners within the free egress a month | 217 | 43 |

Reads:
- A start also reads the settings, the profile, `platform/config`, the sources, the stats month and the summary.
- A re-read of unchanged data on a visible page costs 5 reads, 6 at a month change, and one summary write.
- Functions add 58 reads per learner a day. The cost guard takes 40 of them, 4 per model call. The model call path takes 10, 1 `platform/config` read per call.
- Sync sections take about 1, at 4 reads per section and the 8 sections a month of ADR 0008.
- The cost guard and the recording of sync cost are in the [Claude integration stage spec](claude-integration.md#cost-guard).
- Their reads and writes count here.
- The listener on `learners/{uid}` bills at most one read per change after the start read. Its writers are the learner's profile edits and report batches, `suggestLevel`, per [Level suggestion](claude-integration.md#level-suggestion), and the report trigger, per [Report lifecycle](error-reports.md#report-lifecycle). Reports, profile edits and level suggestions are rare and stay outside the bounds.

Daily writes of an active learner:

| Source | Writes a day |
|---|---|
| progress | 100 |
| review log, 1 per answer | 100 |
| cost guard, 4 per model call | 40 |
| sync sections, 4 per section at 8 sections a month | 1 |
| stats and summary | 11 |
| sync lease, 2 per run at 4 runs a day per source, from the 6-hour check of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#decision) | 8 |
| health counters, 1 per sync run at 4 runs a day per source | 4 |
| health counters of reminders, at most 1 per learner | 1 |

Each linked source causes the 8 lease writes and the 4 counter writes, also when its learner does not train.

A reminder run adds at most one counter write, so the project adds at most 288 a day, per the 5-minute step of [ADR 0019](../adr/0019-reminder-schedule.md).

[Cost at scale](../parameters.md#cost-at-scale) holds the write overage, backups, PITR and stored data at 20, 75 and 100 learners.
It states that reads and egress stay in the free quota with delta starts.
Its full starts row holds the reads and egress with full starts instead.

Review log inputs:
- A record holds the fields of the [review log record](core-logic.md#review-log-record).
- With its map key, a record stores about 90 bytes.
- An exercise answer with a linked item writes 2 records.
- The bound counts half the answers as such answers, so 150 records a day.
- A one-year learner answers on 250 days, so the log holds about 3.2 MiB.
- The legacy import adds up to 8 records per entry, about 3.2 MiB for the operator's account once.
- Backups and PITR grow with the stored data, so the log raises them as well.
- An override adds one progress write and one log write. Overrides are rare and stay outside the bounds.

## Backup and restore

- Firestore picks the time of day of the daily backup.
- The daily schedule keeps each backup for the backup retention of [ADR 0011](../adr/0011-privacy-and-data-rights.md#retention).
- That retention is within the schedule maximum of [Vendor limits](../parameters.md#vendor-limits), and no weekly schedule is needed.
- PITR is turned on per the [bounds of ADR 0007](../adr/0007-data-model.md#bounds) and step 11 of [Before cutover](../migration.md#before-cutover).
- Step 0 of [Cutover](../migration.md#cutover) checks it.
- Within the PITR window, a stale read at a past minute restores single documents.
- A restore goes to a new database, and its reads are billed.
- For one learner, the [restore tool](automation.md#restore-tool) merges the documents back with `mergeProgress` and the rules of that section. The operator then deletes the restored database.
- The restore scope is in [What deletion keeps](../adr/0011-privacy-and-data-rights.md#what-deletion-keeps) in ADR 0011.
- The merge rules are in the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).

## Schema versions

- Each entry state also carries a shape version `v`, since an older build can write into a newer document.
- Rules check only `schemaVersion`. Code validates `v` on read.
- Rules accept only the current and the previous `schemaVersion`, per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants). They reject any other value.
- [ADR 0014](../adr/0014-repetition-algorithm.md) and the [Core logic stage spec](core-logic.md#entry-state) define the entry fields.
- Code reads every known version and writes only the current one.
- A field-path update leaves `schemaVersion` as stored, so it passes the no-drop check.
- A function migrates documents on the previous version before the next change.
- Review times and due dates are client epoch milliseconds, because reviews happen offline.

## Day boundary

- `accounts/{uid}.timezone` is an IANA name set at onboarding.
- A day starts at local midnight. Every device of the account uses this timezone.
- A device that does not know this timezone uses its own.
- A timezone change keeps the stored days, so a streak can gain or lose one day.
- The app computes the streak from the day keys of days with `n` above 0. `stats/summary.streak` is a cached copy for the first render.
- The reminder function reads the stats months for the streak and the answers of today.
- It reads `stats/summary` only for the due `forecast`, the `due` count as its fallback and the `hard` count, per the [App complete stage spec](app-complete.md#reminder-function).
- `platform/stats/days/{YYYY-MM-DD}` sums the learner-local days with that key.
- The sum runs daily at 12:00 UTC, when every timezone has closed the previous day.
- One `array-contains-any` query on `activeDays` finds the learners of the last 7 days. The sum reads it in pages.
- `activeDays` holds full day keys `YYYY-MM-DD`, because those 7 days can span two months.
- The sum rewrites those 7 days and caps each learner's day at plausible bounds.

## Legacy import

The steps are in [Before cutover](../migration.md#before-cutover). The verify mode is step 13 there.
The import script lives in `tools/import-legacy/`, because `.gitignore` ignores `tools/import/`.

Input:
- The input is the live legacy export, accepted per step 5 of [Before cutover](../migration.md#before-cutover).
- The import also takes the target uid.
- This section covers steps 3 to 7 and 10 of [Before cutover](../migration.md#before-cutover). Step 8 is in [Source seed](cutover.md#source-seed) of the Cutover stage spec.
- It reads the top-level JSON keys `lessons`, `srs`, `hard` and `days` of the export.
- Step 5 checks the top-level key `schemaVersion`.
- It drops the `own:` entries of `srs` and `hard`, since it imports no own words.
- So it also drops the hard flag and the `explain` of an own word.

Dry run:
- A dry run maps the whole export and writes nothing.
- It reports the counts per collection, the dropped entries, the dropped hard flags and the failures by kind.
- It reads the stored documents and reports the merge balance per collection: `added`, `replaced`, `keptDiffers`, `same` and `storedOnly`, and for lessons `added`, `kept`, `keptDiffers` and `explanationsAdded`.
- It counts the dropped `own:` entries apart from the drops of step 10 of [Before cutover](../migration.md#before-cutover).

Repeated run:
- Document ids and map keys come from the legacy lesson ids, item ids and day keys.
- Review log day ids are the exception. They come from the answer times, not from legacy day keys.
- Rebuilt days and review log day ids use the timezone of `accounts/{uid}`.
- Imported review log records take the `reviewId` of the [legacy mapping](core-logic.md#legacy-mapping).
- Lessons and progress documents get the server time as `updatedAt`, so delta loading sees the import.
- The import sets progress, review log and day counters directly, never with `increment()`, per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).
- It merges each target document with the stored one through `mergeProgress` of `packages/core/src/progress/merge.ts`.
- A stored entry with a later answer, every stored review log record and a stored day with more answers stay.
- `activeDays` holds the union of the stored and the imported day keys.
- A stored lesson stays. The import adds only its missing `explanations` entries.
- So a run after the first answer in the app removes nothing the app wrote.
- So two runs on the same export give the same documents apart from `updatedAt`.
- After the import the operator signs out once. Sign-out clears the cache, so the next start makes a full read and loads the imported stats months.

Verify mode:
- It reads the export and the stored documents of the uid and writes nothing.
- It never runs the mapping or the merge of the import.
- An expected entry is an `srs` key outside `own:` whose item or exercise is in its lesson of the export.
- Every other `srs` key is an expected drop, per step 10 of [Before cutover](../migration.md#before-cutover).
- Each expected entry has a stored state, and its `dueAt` equals the legacy `due`.
- Its stored hard flag state equals the legacy `hard.state` when the entry has answers. An entry without answers has no flag.
- Each legacy day from 2026-11-02 on has a stored day with equal `n`, `ok`, `typo`, `wrong`, `hint`, `ms` and `cat`. A missing legacy counter counts as 0.
- The stored `buckets` of that day equal the legacy `boxes`.
- Each stored day before 2026-11-02 carries `approx`.
- It compares counts with the export: lesson documents, expected entries, review log records and days from 2026-11-02 on.
- The expected review log records are the recent answers of each expected entry, per the [legacy mapping](core-logic.md#legacy-mapping).
- It prints one line per difference with the key, the field and both values. It prints no lesson text and no `explain`.
- It exits non-zero on any difference. So an entry the app answered after the export is a difference.

## Tests

- The unit test `packages/core/src/progress/merge.test.ts` covers the same-entry conflict and disjoint entries.
- The same test covers the union of review log records from two copies.
- It also covers the day rule of the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).
- An emulator test rejects a write that changes or removes an existing review log record.
- A unit test of the client write layer asserts field-path updates and never a whole-document `setDoc()`.
- Emulator tests cover the queued update, the rejected `schemaVersion` drop and the orphan state.
- They also cover a batch with two reports, which rules reject.
- A unit test maps a synthetic export with the cases of step 5 of [Before cutover](../migration.md#before-cutover): the `pl` field, a `source` outside the lesson schema, an item without `alt`, a `choice` exercise with an empty `accept`, an item with an empty `context` and another format id.
- The stage that builds the consent callable adds its functions emulator test. The Stage 3 emulator tests do not run it.
- That test checks that the callable keeps an existing consent key.
- The [lesson schema](core-logic.md#lesson-schema) holds the schema changes the "Pipeline spike" stage recorded.
- Those changes are in the [structured output schema](core-logic.md#structured-output-schema).

Emulator rule tests prove the rules of the [Data stage](../roadmap.md#stage-3-data):
- A learner write outside the learner fields of each learner document is rejected.
- An onboarding create passes only with both report counters at 0, no `levelSuggestion` and no `consents`.
- A report create over the [cap of ADR 0008](../adr/0008-claude-api-cost-guards.md#report-cap) is rejected.
- A report create with an id other than `r{new reportSeq}` is rejected.
- A report create with `createdAt` other than `request.time` is rejected.
- A raise of `openReports` or `reportSeq` without a report create is rejected.
- A learner write that lowers `openReports` is rejected.
- A learner removal of an `explanations` entry whose `words` entry stays is rejected.
- A learner write to a function-only document or field is rejected.
- A learner read of another account's documents is rejected.
- The `admin` claim reads `platform/*` and `auditLog`. A learner read of them, except `platform/config`, is rejected.
- The `admin` claim reads a single document of any account by path. Its list query of a learner collection is rejected.
- A client read of `docLinks` or `grants` is rejected.
- A `schemaVersion` other than the current or the previous value is rejected.
- A stats write with an id other than `summary` or a month key, with an active day outside its month, with more than 31 active days or with `days` that is no map is rejected.
- A progress, removal or word page write with `updatedAt` other than `request.time`, a report create with a status other than `open` and a learner update or delete of a report are rejected.

## Sources

- https://firebase.google.com/docs/reference/rules/rules.firestore (`getAfter()`)
- https://firebase.google.com/docs/reference/rules/rules.MapDiff (`affectedKeys()`, `removedKeys()`)
- https://firebase.google.com/docs/firestore/manage-data/transactions (batched writes are atomic)
- https://firebase.google.com/docs/reference/js/firestore_.md (`updateDoc()` on a missing document, write promises)
- https://firebase.google.com/docs/firestore/manage-data/enable-offline (web persistence, multi-tab manager, cache size)
- https://firebase.google.com/docs/firestore/query-data/queries (`array-contains-any`)
