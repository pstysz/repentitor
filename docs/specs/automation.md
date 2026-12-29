# Stage spec: Automation

Status: Approved by the owner on 2026-11-30. It holds the mechanisms of stage "Automation" in [roadmap.md](../roadmap.md#stage-8-automation).

The decisions live elsewhere. This file holds the mechanisms behind them and the tests that prove them.

- [Sync runs](../architecture.md#sync-runs): the lease, the failure limit and the dead-letter list.
- [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md) and [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md): the sync check schedule, "Refresh" and the request paths.
- [ADR 0008](../adr/0008-claude-api-cost-guards.md): the cost guard and the service state of each function.
- [ADR 0024](../adr/0024-learner-grant-for-doc-reads.md#sync-access): the Doc read with the learner's grant, as `doc-sync`.
- [ADR 0007](../adr/0007-data-model.md#bounds) and [ADR 0011](../adr/0011-privacy-and-data-rights.md#retention): the backup schedule, its retention and the restore scope.
- [ADR 0011](../adr/0011-privacy-and-data-rights.md#other-rules): the logging rule.
- The [Lesson pipeline stage spec](lesson-pipeline.md): the run steps, the request paths and the cost guard port that sync calls.
- The [Claude integration stage spec](claude-integration.md): the Firestore cost guard, the call logs, the Doc link and the level suggestion.
- The [Data stage spec](data.md): the source document, the admin mirror and the restore merge.
- The [Parity table](../legacy-app.md#parity): the rows of stage 8 name the sync view.

Current values are in [parameters.md](../parameters.md).
The owner's decisions of 2026-11-30 are recorded on [#438](https://github.com/pstysz/repentitor/issues/438).

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Design. No stage 8 view code merges before the owner approves the mockups and `DESIGN.md` holds them.
2. Short sections. Sync run, after #412 and #839. Short sections and Sync run have no order between them. Neither waits for Design.
3. Run failures, after Sync run.
4. Sync queue, after Run failures. Level suggestion after a first import, after Sync run and #425.
5. Logs and Alerts, after Sync queue and #415. Sync view, after Design and Sync queue. Restore tool has no order against the sections above.
6. Exit checks, after every section above. Backups holds its operator steps.

- A section that grows past one PR splits into issues, each with its own part of the section.
- The Sync run PR also holds Doc read, Lesson write and Sync status. It runs every trigger as a run with no pause check.
- The Sync run PR also holds the `syncSource` bullets of Sync queue: the task payload with its schema and the invalid payload line, the service account and the limits.
- The Run failures PR adds step 4 and the mirror of step 8 of [Sync run](#sync-run), and the failure count.
- Backups and Test account hold operator steps only, so they have no PR.
- Each section ships the log lines of [Logs](#logs) that its code writes. The Logs PR adds the field test and the lines of `syncSchedule`.
- Each bullet of [Tests](#tests) ships with the section that holds its mechanism.
- Handoffs and Sources hold no work of this stage.

## Design

The Impeccable plugin of [Tooling](../../AGENTS.md#tooling) produces the mockups, as in the [App MVP Design](app-mvp.md#design).

- Mockups cover the Linked Docs row in the Data section of Profile and the sync view at `/sync`.
- The sync view mockups show each state of [Sync view](#sync-view): a run in progress, a finished run, each failure cause, a paused source and the section chips. They also show several sources.
- Each mockup shows 375 px and desktop width, in the light and the dark theme.
- The owner approves them before any view code of the stage.
- Mockup files are not committed.
- `DESIGN.md` gains the new components and views. It keeps the tokens and rules of stages 4 and 6.

## Sync queue

Every run goes through one Cloud Tasks queue and the task function `syncSource`. No function calls another to reach the model, per [Functions](../architecture.md#functions). `syncSource` is the sync itself, not a model proxy.

| Trigger | Function | Service account | What it does |
|---|---|---|---|
| sync check schedule | `syncSchedule`, scheduled | runtime | lists `docLinks` and enqueues one `schedule` task per entry. It skips an account under the [inactive learner pause](platform.md#inactive-learners). In `maintenance` it enqueues nothing. |
| "Refresh" | `refreshSync`, callable | runtime | enqueues one `refresh` task, per [Refresh](#refresh) |
| Doc link | the Doc link callable of the [Claude integration stage spec](claude-integration.md#doc-link) | `doc-sync` | enqueues one `link` task after its transaction, unless a run of that source is in progress. In `maintenance` it enqueues nothing. That spec sets out both cases. |

- `docLinks` is a top-level collection, so the schedule needs no collection-group index. A source without a Doc link gets no task.
- A task holds `uid`, `sourceId` and `trigger`. `syncSource` parses it with a zod schema. An invalid payload writes one `syncError` line and ends the task.
- The queue makes 1 attempt per task. So one trigger is one run, and a queue retry never adds a failed run.
- The enqueue sets the dispatch deadline to the `syncSource` timeout.
- `syncSource` runs as `doc-sync` and reads the model key and the OAuth client. It is the only function of this stage that reads the key.
- The Admin SDK signs a task with the account that enqueues it. So the runtime account invokes `syncSource` as itself and never acts as `doc-sync`.
- Operator steps: grant the runtime account and `doc-sync` `roles/cloudtasks.enqueuer` on the queue `syncSource`, Service Account User on their own account and the invoker role on `syncSource`.
- Operator step: grant `doc-sync` the role `roles/firebaseauth.viewer`. The run reads the `admin` claim and the cost guard reads the account creation time from Firebase Auth.
- The limits of the three functions and of the queue are in [Project limits](../parameters.md#project-limits).
- `syncSchedule` is the sync job of the 4 [scheduled jobs](../parameters.md#project-limits). Stage 9 pauses it in `hardStop` with the other jobs.

### Refresh

1. Firebase Auth must hold the caller. App Check follows [Functions](../architecture.md#functions). A call past the Refresh rate limit of [Project limits](../parameters.md#project-limits) returns `resource-exhausted`. The call carries a `sourceId`.
2. In `maintenance` or `hardStop` the callable returns `unavailable`.
3. It reads the source of that `sourceId`. Without that source or its Doc link it returns `failed-precondition`.
4. A run of that source in progress returns `already-exists`. A run is in progress while the lease of that source is younger than the `syncSource` timeout, or while its `sync.requestedAt` is newer than its `sync.lastRunAt` and younger than that timeout.
5. It writes `sync.requestedAt` on that source with the server time and enqueues a `refresh` task for it. A failed queue call removes that `sync.requestedAt`, unless a run finished since, and returns the error. A failed removal writes one `refreshMarkNotRemoved` log line, per [Logs](#logs). If the task exists after all, the lease stops a concurrent second run.
6. It returns at once. The sync view follows the run through the source document, per [Sync view](#sync-view).

- "Refresh" runs a paused source. A run that does not fail returns it to the schedule, per [Run failures](#run-failures).

## Sync run

`syncSource` handles one task. Its steps:

1. It exits when `learners/{uid}` or the source document is absent, per [Producers and devices](platform.md#producers-and-devices).
2. It exits when `platform/config.serviceState` is not `normal`. A queued task can outlive a paused job.
3. A transaction takes the lease `{runId, at}` on the source. A lease younger than the `syncSource` timeout makes the run exit.
4. A `schedule` run of a paused source releases the lease, collects the cost of an ended open batch and exits, unless the probe of [Lesson write](#lesson-write) is due. The collect follows [Run failures](#run-failures).
5. It reads the Doc, per [Doc read](#doc-read).
6. It calls `runPath` of `packages/pipeline` with the trigger, the stored section states and batch, the learner profile, the date in the account timezone and the Firestore cost guard of the [Claude integration stage spec](claude-integration.md#cost-guard).
7. One transaction writes the lessons, the section states, the batch record and the sync status, and removes the lease.
8. It writes or removes the admin mirror, except after a returned error, per [Run failures](#run-failures), and one `syncRun` log line.

- A thrown error stops the run. The run catches it, records `failed` with the cause `error` and removes the lease in one transaction. It writes one `syncError` line and ends the task. It never rethrows, so the runtime logs no raw error message.
- The run sets a deadline 60 s before its timeout. No single call starts when less than the model call timeout is left before the deadline. Batch polling stops at the deadline. The unsent sections stay changed for the next run.
- The batch step of the pipeline already takes a deadline. The Sync run PR adds it to the single call step.
- The profile holds only the fields of [Text sent to the model](../adr/0011-privacy-and-data-rights.md#text-sent-to-the-model).
- A task holds no ID token. So the run reads the account's `admin` claim from Firebase Auth and passes it as the `admin` option of the cost guard, per [Admin calls](claude-integration.md#admin-calls).

### Lesson write

- A lesson document gets the lesson, `promptVersion`, [`hash`](data.md#fields-per-document) and the server `updatedAt`, so [Delta loading](data.md#delta-loading) sees it.
- The transaction reads each lesson it writes. It keeps the `explanations` entries whose entry id is still in the new lesson and drops the rest. `keepEntryIds` keeps the ids of unchanged entries, per [Response check](lesson-pipeline.md#response-check).
- The run reads the stored lessons for the previous JSON only after it takes the lease. It reads the stored lesson of each free id before it compares hashes. It then reads the stored lesson of each section it sends, new or changed. The collect of the cost at the exit of step 4 is the exception to the lease. It reads the stored lessons of the sections of the batch record without a lease and writes no lesson.
- A section with a stored lesson sends that lesson as the previous JSON, so `keepEntryIds` keeps its entry ids. This covers a section with no stored hash. An imported lesson carries no `promptVersion`.
- The final transaction does not compare the new lesson with the stored content. A report patch commits no lesson while any source of the account holds a lease or a batch record of any source holds its section, per [Patch and sync](error-reports.md#patch-and-sync).
- The final transaction writes nothing when the source is gone or the lease does not hold its `runId`. A run that outlived its lease leaves the newer run's writes alone.
- The pipeline's `save` port stores the section states and the batch record mid-run. It is a transaction with the check of the final transaction. On a failed check it writes nothing and throws.
- When the source is gone or the lease does not hold its `runId`, the run writes nothing after the pipeline ends: no sync status, no `failed` record and no mirror. This covers the error path and step 8.
- A section absent from the Doc keeps its lesson and its progress. Its section state gets `missing: true`, and the sync view shows it. The mark goes when the section returns. Sync writes no lesson tombstone.
- The run reads the other sources of the account after it takes the lease. Lesson ids stay per account, per [ADR 0023](../adr/0023-several-sources-per-account.md).
- A source holds a lesson id while its section state for that id exists without `missing` and without `inOtherSource`. A not imported state holds its id.
- A section whose id another source holds gets `inOtherSource: true` and no request. It is outside the first import and never stored as not imported.
- A section whose id another source has only as `missing` copies that section state before the run compares hashes. The copy replaces the section's own old state of that id.
  - Same text: the section is unchanged. It sends nothing, and its lesson and progress stay.
  - Changed text: it is a changed section. It sends the stored lesson as the previous JSON, per [Requests](lesson-pipeline.md#requests). So `keepEntryIds` keeps the ids of unchanged entries.
- A section that takes a free id takes the `hash` of the stored lesson. This covers a copied `missing` state and the return of its own `missing` state. Two sources can hold `missing` states of one id with different hashes. A lesson without `hash` and a not imported state keep the hash of the state.
- A source that copies at least one state has stored sections, so it is no first import, per [Run steps](lesson-pipeline.md#run-steps). Its new sections are all sent on the `sync` budget, within the per-learner limits and outside the first import size and the first import pool.
- A run never writes another source's document. A source removes its own `missing` state of an id in its next run once another source holds that id. So one `missing` state is left to copy at the next move.
- The final transaction reads the other sources again. A section whose id another source took meanwhile gets `inOtherSource` and no lesson write.
- The `inOtherSource` mark goes when the id is free.
- A source frees a lesson id only in its own run, because only its own run marks a section `missing`. A failed Doc read of a source that is not paused frees no id. It counts toward the pause only.
- A paused source holds `sync.pausedAt`, the server time of its pause or of its last probe that freed nothing. A paused source with no `sync.pausedAt` counts as past the hold.
- A `schedule` run of a paused source is a probe when the source holds an id and `sync.pausedAt` is at least the [paused source hold](../parameters.md#project-limits) old. The probe is a normal run from step 5 on. Otherwise the run exits at step 4.
- A probe that does not fail returns the source to the schedule. Sections that moved get `missing` the normal way.
- A probe frees every id of its source when it fails with a cause that says the Doc is gone: `emptyBody`, `noSections`, or `readError` with HTTP status 401, 403 or 404. The failure transaction marks each held state `missing` and keeps its hash. It keeps `inOtherSource` states and drops `regenerate`. It writes no other source's document.
- A probe that fails with any other cause frees nothing. Those causes are `readError` with any other status or none, `error` and `duplicateHeadings`. The failure transaction sets `sync.pausedAt` to the server time, so the hold restarts.
- A probe that ends with a returned error, the cause `pipeline`, leaves `sync.paused` and `sync.pausedAt` as they are.
- Only a `schedule` run of a source that was already paused frees ids. A `refresh` run, and a run that pauses the source now, free none.
- After a freeing probe no state of the source holds an id, so later scheduled runs exit as paused again. No extra field marks this.
- A section that waits in another source copies the `missing` state, per the copy rule above. A source that comes back takes `inOtherSource` for a taken id and clears `missing` for a free one.
- The admin unlink of a source frees its ids at once. The waiting sections then have no stored hash, so they are new sections, per [Run steps](lesson-pipeline.md#run-steps). They still send the stored lesson as the previous JSON, so the entry ids and the progress stay.

### Doc read

- The run calls `documents.get` through `@googleapis/docs` with an access token from the learner's grant of [Sync access](../adr/0024-learner-grant-for-doc-reads.md#sync-access). It runs as `doc-sync`.
- `readDoc` of `functions/src/grant/read-doc.ts` makes the call with the grant of [Doc grant](claude-integration.md#doc-grant). It returns the document or the HTTP status, and never throws for a missing or refused grant.
- The call sets `suggestionsViewMode` to `PREVIEW_WITHOUT_SUGGESTIONS`.
- It refreshes the Doc title in `sync.title` for the sync view. The Doc link first writes it, per [Doc link](claude-integration.md#doc-link). The title never reaches a log line or the mirror.
- `flattenDoc` and `splitSections` of `packages/core` give the sections.

| Case | Run failure cause | Silent failure alert |
|---|---|---|
| The call fails | `readError`, with the HTTP status | yes |
| The flattened text is empty or whitespace | `emptyBody` | yes |
| The text has no section heading | `noSections` | yes |
| A heading repeats | `duplicateHeadings` | no |

- A silent failure case writes one `syncDocFailed` log line with its case, per [Logs](#logs).
- A revoked or expired grant is a `readError`, per [Lost grant](../adr/0024-learner-grant-for-doc-reads.md#lost-grant). Its status is in the revoked grant row of [Exit checks](#exit-checks).

## Short sections

The legacy rule of [Lesson split](core-logic.md#lesson-split) waits for a changed section to grow.

- `planRun` skips a changed section whose `chars` is below the [short section threshold](../parameters.md#project-limits). The skip is `short`.
- A changed section has a stored hash that differs from its new hash. A new section is never short.
- A short section keeps its stored hash and its lesson. The next run checks it again.
- Its section state gets `short: true`. The mark goes when a run sends the section or finds it unchanged.
- The run report lists short sections, and the sync view shows them.

## Run failures

A failed run counts toward the [sync failure limit](../parameters.md#project-limits) of [Sync runs](../architecture.md#sync-runs).

| Outcome | `sync.result` | Counts as a failed run |
|---|---|---|
| Lessons written, or nothing changed | `ok` or `noChanges` | no |
| An open batch has not ended | `waiting` | no |
| A batch create with an unclear outcome left a pending batch | `waiting` | no |
| The guard refused a reservation | `limited` | no |
| A section failed or is held | `ok` with the section state | no. The pipeline holds the section, per [Run steps](lesson-pipeline.md#run-steps) |
| A section's lesson id is held by another source | `ok` with the section state | no |
| A case of [Doc read](#doc-read) | `failed` with the cause | yes |
| An unhandled error | `failed` with the cause `error` | yes |
| The pipeline returned an error, such as a failed reserve, `save` or batch create | `failed` with the cause `pipeline` | no |

- A skipped run of [Sync run](#sync-run) steps 1 to 4 writes no result and counts nothing.
- A run that ends with a case of [Doc read](#doc-read), or with an unhandled error after it took the lease, collects the cost of an ended open batch before it records the failure. The exit of step 4 collects it too.
- That collect settles the results at their cost and keeps the batch record. It writes no lesson and no `modelCall` line. A later run that reads the Doc writes the lessons and their `modelCall` lines, and its settle changes nothing, per [Cost guard port](lesson-pipeline.md#cost-guard-port).
- A batch that has not ended stays as it is. After an unhandled error the collect uses the batch record that the run read with its lease.
- A collect that fails writes one `syncError` line and stops nothing. The run still records its failure, and the exit of step 4 still writes its `syncSkipped` line.
- A failed Doc read also drops a batch older than the [Message Batch result retention](../parameters.md#vendor-limits) and a pending batch older than the [pending batch lifetime](../parameters.md#project-limits), each with its reservation, per [Batch](lesson-pipeline.md#batch) and [Cost guard port](lesson-pipeline.md#cost-guard-port). It stores the source without the batch record before it records the failure.
- Step 7 writes the lessons and the section states of every result the pipeline returns, so the lessons of finished calls stay.
- A returned error writes one `syncError` line, so the Function errors alert sends an email. It leaves `sync.failedRuns`, `sync.paused` and the mirror as they are. This follows the owner's decision on [#438](https://github.com/pstysz/repentitor/issues/438).
- A failed run adds 1 to `sync.failedRuns`. At the limit it sets `sync.paused` and `sync.pausedAt` and writes one `syncPaused` log line.
- Any other run that does not count sets `sync.failedRuns` to 0 and removes `sync.paused` and `sync.pausedAt`.
- The mirror `platform/admin/syncFailures/{uid}` holds one entry per failing source under `sources.{sourceId}`.
- Every run that is not skipped sets or removes its own entry in a transaction, except after a returned error. It removes the document when no entry is left.
- It sets its entry after a failed run or while a section is held, because a held section never gets its lesson. It removes its entry otherwise.
- Each entry holds the cause of the last failed run, `failedRuns`, `paused`, the time and the held sections with their failure class.
- The failure classes are those of the [Pipeline spike](pipeline-spike.md#failure-classes). The section state keeps the class of its last failure.
- The mirror holds ids, causes and classes only.
- That mirror is the dead-letter list. Stage 9 shows it in Health and adds the admin retry.

## Sync status

The source document gains a function-written map `sync`. The [Data stage spec](data.md#fields-per-document) lists it.

| Field | Holds |
|---|---|
| `title` | the Doc title of the last read |
| `requestedAt` | the time of the last "Refresh" or Doc link that requested a run |
| `lastRunAt` | the end time of the last run that was not skipped |
| `result` | the value of [Run failures](#run-failures) |
| `cause` | the failure cause of a `failed` run |
| `failedRuns` | failed runs in a row |
| `paused` | `true` when the source left the schedule |
| `pausedAt` | the time the source left the schedule, or of its last probe that freed nothing |
| `sections` | the counts of the last run: sections in the Doc and sections with a lesson |

- A section state gains `missing`, `short`, `inOtherSource` and the failure class.
- The learner reads the source document, per [Read rules](data.md#read-rules). No learner write reaches it.
- The operator reads `sync.lastRunAt` and the batch record on the source document, as step 4 of [Rollback](cutover.md#rollback) needs.

## Level suggestion after a first import

- A run that writes the first lessons of a source runs the level suggestion once, after its final transaction.
- It imports the level code of the [Claude integration stage spec](claude-integration.md#level-suggestion). It does not call the `suggestLevel` callable.
- It reserves through the guard with the `interactive` budget and the `level` task class, as the button does.
- A refused reservation skips it. The guard writes its `modelCallRejected` line.
- It writes `levelSuggestion` and never `level`.

## Sync view

The rows of the [Parity table](../legacy-app.md#parity) name the features. The mockups of [Design](#design) set the layout.

- The app keeps one listener on the learner's `sources` collection, per [Delta loading](data.md#delta-loading). A finished run changes `sync.lastRunAt` of its source, and the app then runs a delta read of lessons.
- The Data section of Profile holds one Linked Docs row when a source exists or the Picker config exists. Its sub line holds the count of sources with a `docId` and the latest `sync.lastRunAt` of the sources. It adds a failure mark when any source has `result` `failed` or is paused. It opens `/sync` and lists no Doc title.
- `/sync` is the one place that lists the linked Docs, as the Linked Docs view. It shows the title of each source that has a `docId` as a link that opens the Doc in a new tab. A source without a `docId` shows its title as text.
- Each source shows its Doc title, the link time from `linkedAt`, the last run time, the result line, the sections with a lesson of the sections in the Doc, the section chips and its own "Refresh". A source with no run shows "Not run yet". A source with no `linkedAt` shows no link time.
- The link button ends the view, per [Link button](../../DESIGN.md#sync-view). It starts the Doc link of [Doc link](claude-integration.md#doc-link).
- A section chip shows one state: has a lesson, not imported, waiting in a batch, short, held, failed, missing from the Doc or in another Doc.
- "Refresh" calls `refreshSync` with the `sourceId` of its source. While a run of that source is in progress, as in [Refresh](#refresh), the button is disabled and the source shows "Sync in progress".
- `unavailable` shows the maintenance notice. `already-exists` shows the in-progress state.
- A paused source shows the cause and says that "Refresh" returns it to the schedule.
- `readError` asks the learner to link the Doc again.
- Offline, "Refresh" is disabled and the view says why, per [Offline](../architecture.md#offline).
- Every text comes from the `en` and `pl` catalogs, per [UI languages](../architecture.md#ui-languages).

## Logs

Functions write structured JSON lines through `firebase-functions/logger`, per [Observability](../architecture.md#observability).

| Event | Severity | Fields |
|---|---|---|
| `syncScheduled` | INFO | the count of enqueued tasks, of failed enqueues and of accounts the inactive learner pause skipped |
| `syncSkipped` | INFO | uid, sourceId, trigger, the reason: `noLearner`, `noSource`, `serviceState`, `leased`, `paused` or `deferred` |
| `syncRun` | INFO | uid, sourceId, runId, trigger, result, cause, first import flag, the counts of the run report, the sent section ids, the batch state, duration in ms |
| `syncDocFailed` | WARNING | uid, sourceId, runId, trigger, case, HTTP status of a `readError` |
| `syncPaused` | WARNING | uid, sourceId, `failedRuns` |
| `refreshMarkNotRemoved` | WARNING | uid, sourceId, the error name |
| `syncError` | ERROR | uid and sourceId when the payload parsed, runId, trigger, the error name and the stack frames. The error message is removed, as in [Client errors and performance](app-mvp.md#client-errors-and-performance) |
| `modelCall` | INFO | the fields of [Call logs](claude-integration.md#call-logs) with the task class `lesson`, one line per single call or collected batch result |

- A line holds ids, counts, classes and times. It never holds the Doc title, section text, lesson text or profile values, per the [logging rule](../adr/0011-privacy-and-data-rights.md#other-rules).
- The operator reads the sent section ids of a run in its `syncRun` line, as step 6 of [Cutover day](cutover.md#cutover-day) needs.
- `syncError` is the only ERROR line of sync. Error Reporting groups it. Other functions keep their own error lines.
- The event names live in one code constant. The alert files of [Alerts](#alerts) use the same names.

## Alerts

Each alert sends an email to the operator. The policies live as files in `tools/alerts/`.

| Policy | Kind | Matches | Fires |
|---|---|---|---|
| Function errors | log match | entries at ERROR or above from the functions, except the client errors of `clientError` | at most once per [function error notification period](../parameters.md#project-limits) |
| Silent sync failure | log match | `syncDocFailed` | per entry, at most once per 5 minutes |
| Sync paused | log match | `syncPaused` | per entry, at most once per 5 minutes |
| Sync failures | log metric and threshold | `syncRun` with `result` `failed` | at the [sync failures alert threshold](../parameters.md#project-limits) |
| Model call failures | log metric and threshold | `modelCall` with a result other than `ok`, labelled by failure class | at the [model failures alert threshold](../parameters.md#project-limits) |

- Model call failures cover schema failures, API errors and rate limits of [Observability](../architecture.md#observability). Rejected calls over a limit are expected and raise no alert.
- `clientError` logs each client error at ERROR with the service `app`. The filter leaves those entries out, so a browser error sends no email. Error Reporting still groups them.
- The budget alerts exist since Stage 0. The uptime check is Stage 9.
- `tools/alerts/apply.ts --project <id> --channel <id> --host <domain>` creates or updates each log metric with `gcloud logging metrics` and each policy with `gcloud monitoring policies`. It finds a policy by its display name.
- The channel id is a flag. No tracked file holds it or the operator's email.
- Operator steps: create the email notification channel once in Cloud Monitoring, then run the script.
- A log match policy sends at most one notification in 5 minutes, per the [log match notification limits](../parameters.md#vendor-limits).
- Cost: the [alerting price](../parameters.md#prices) applies no sooner than 2027-09-01. Two log metrics stay within its free log metric volume.

## Backups

Operator steps on production:

1. `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=<days>d`. The days are the backup retention of [Project limits](../parameters.md#project-limits).
2. `gcloud firestore backups schedules list --database='(default)'` shows the schedule.
3. The next day, `gcloud firestore backups list` shows a backup.

- A backup stays in the database location, per [Backups and export](../adr/0011-privacy-and-data-rights.md#backups-and-export).
- PITR stays with step 11 of [Before cutover](../migration.md#before-cutover). Its command is `gcloud firestore databases update --database='(default)' --enable-pitr`.
- Backup storage costs the backup data price of [Prices](../parameters.md#prices).

## Restore tool

The tool restores one live account from a restored database. It follows the restore rules of [Backup and restore](data.md#backup-and-restore).

1. `gcloud firestore backups list` names the backup.
2. `gcloud firestore databases restore --source-backup=<backup> --destination-database=<restore id>` creates the restored database in the backup location.
3. `node tools/restore-learner/cli.ts --project <id> --from <restore id> --uid <uid> --dry-run` prints the merge balance per collection and writes nothing.
4. The same command without `--dry-run` writes.
5. `gcloud firestore databases delete --database=<restore id>` deletes the restored database. A restored database is billed and holds personal data, so this step is never skipped.
6. The learner signs out and in once. Sign-out clears the cache, so the next start reads the older stats months too, as after the legacy import.

| Data | Rule |
|---|---|
| progress, review log, stats months | `mergeProgress`, through the merge code of `tools/import-legacy/merge.ts` |
| removal marks | a mark missing from the live document is added |
| own word pages | a word missing from the live page is added with its review state and explanation. A missing page is copied |
| lessons | a missing lesson is copied. An existing lesson gets only its missing `explanations` entries |
| source | section states missing from the live source are added. A missing live source is not created, because its `docLinks` entry lives outside the learner tree. The lease, the batch and `sync` are never copied. A state whose id another live source holds is skipped, per [ADR 0023](../adr/0023-several-sources-per-account.md) |

- The tool refuses `--from '(default)'`. It refuses a uid whose live `learners/{uid}` is absent, so it never brings back a deleted account, per [What deletion keeps](../adr/0011-privacy-and-data-rights.md#what-deletion-keeps).
- It never restores reports, the profile, account settings, consents or usage.
- A missing document is created whole, except a source, per the table. An existing document gets field-path updates. Each write sets the server `updatedAt` where the document has one, so delta loading sees it.
- An item the learner deleted after the backup comes back, such as an own word or a removal mark.

## Test account

Production checks that need a second account run on a test learner, per the owner's decision on #438. The [Exit checks](#exit-checks) of this stage need no steps on it.

1. The operator's second Google account of the [Doc link proof](claude-integration.md#doc-link-proof) is the test learner.
2. The operator opens registration in the Controls tab of the admin panel. The test learner signs up and onboards. The operator closes registration there within minutes.
3. That account owns a synthetic Doc with 2 to 4 sections under `# Lesson N` and `# HOMEWORK N` headings. The text holds no personal content. Each section holds at least the [short section threshold](../parameters.md#project-limits) of text. The account links it from `/sync`, which the Linked Docs row of Profile opens.

- While registration is open, any Google account can sign up. The daily account cap of [Registration guards](platform.md#registration-guards) still applies.
- The first import and one changed section cost about 0.20 to 0.33 USD, at the section cost of [Measured sizes](../parameters.md#measured-sizes).
- The test data stays until the [Exit checks](public-launch.md#exit-checks) of the Public launch stage delete the test account.

## Doc grant proof

The operator runs the proof on the review site, after the release that carries [#839](https://github.com/pstysz/repentitor/issues/839). It uses the two Google accounts of the [Doc link proof](claude-integration.md#doc-link-proof).
It verifies the Picker carry-over assumption of [ADR 0024](../adr/0024-learner-grant-for-doc-reads.md#context).

| Case | Expected |
|---|---|
| A first link | `grants/{uid}` exists and holds ciphertext and `createdAt`. |
| A link more than one hour later | The link passes, and the read uses a refreshed access token. |
| A Picker opened with the exchanged token | The Picker lists and picks the Doc. |
| A link after the learner removes the app's access in the Google account settings | The link stores a new grant, and the read of the picked Doc works. |

- A stored grant reads a picked Doc through `readDoc`. No share with `doc-sync` exists.
- All cases pass: ADR 0024 records the date and the result per case as an amendment.
- A case fails: the result goes into ADR 0024, and the matching row of [Open checks](#open-checks) names the fallback.

## Tests

Unit tests prove the mechanisms of the stage:
- Each case of [Doc read](#doc-read) gives its cause. The three silent cases write one `syncDocFailed` line each. `duplicateHeadings` writes none.
- A changed section under the short section threshold is skipped and keeps its hash. A new short section is sent.
- Each outcome of [Run failures](#run-failures) counts as its table says. A returned error writes one `syncError` line and keeps the count, the pause and the mirror. The limit pauses the source. A run that does not fail clears the count and the pause.
- No single call starts after the deadline. Batch polling stops at it.
- A thrown error records `failed` with the cause `error`, removes the lease and writes one `syncError` line without the error message.
- A lesson write keeps the explanations of kept entry ids and drops the others.
- A section whose id another source holds gets `inOtherSource` and no request.
- A section whose id another source has as `missing` copies the state. The same text sends nothing. Changed text sends the stored lesson as the previous JSON. It takes the hash of the stored lesson.
- A new section with a stored lesson sends that lesson as the previous JSON. After the admin unlink of the source that holds an id, the waiting section keeps the entry ids of the stored lesson.
- A source removes its own `missing` state once another source holds the id.
- Two sources with the same heading keep one holder across runs.
- A failed probe frees ids for `emptyBody`, `noSections` and a `readError` of 401, 403 or 404, and for no other cause. Another source copies a freed state, per the copy rule.
- A log line holds no field outside its row of [Logs](#logs).
- Each alert file parses. Each log filter names an event of the code constant. No file holds a channel id.
- Each rule of [Restore tool](#restore-tool) holds on in-memory copies.

Emulator tests with a stubbed Docs client and model client prove the functions:
- `syncSchedule` enqueues one task per `docLinks` entry and none in `maintenance`.
- A second run exits while the lease is held. A lease older than the timeout is taken.
- A run that exits on a held lease has read no stored lesson.
- A run exits without `learners/{uid}`, outside `normal` and for a paused source on the schedule, unless the probe is due.
- A failed Doc read and the paused exit settle an ended open batch at its cost and keep the batch record. A later run that reads the Doc writes the lessons and books no further cost.
- A paused source whose moved section another source then takes.
- A probe that fails with a 503 frees nothing and restarts the hold.
- The final transaction writes nothing when the source is gone, or when the lease is absent or holds another `runId`.
- 3 failed runs write the mirror and pause the source. The next `schedule` task of that source exits at step 4. A `refresh` run that succeeds removes the mirror and the pause.
- `refreshSync` returns `unavailable`, `failed-precondition`, `already-exists` and `resource-exhausted` in their cases, and enqueues otherwise.
- `refreshSync` returns `failed-precondition` for a `sourceId` without a source.
- A Doc link enqueues one `link` task, and none while a run of its source is requested or leased. A failed queue call leaves no `sync.requestedAt`, and the next "Refresh" starts a run.
- The final transaction marks a section that another source took meanwhile with `inOtherSource`.
- Two failing sources share one mirror document. The last removal deletes it.
- A first import writes the lessons and `levelSuggestion`, and leaves `level` unchanged. A refused reservation skips the suggestion.
- A section absent from the Doc keeps its lesson and gets `missing`.
- A section moved twice with edits gets a lesson for the text of the last Doc.
- The restore tool merges a second emulator database into `(default)` and refuses an absent `learners/{uid}`.

Component tests prove the views:
- The sync view shows each state of [Sync view](#sync-view) from a source document fixture.
- The sync view lists two sources.
- The Profile row shows the failure mark for a failed and a paused source.

## Exit checks

Each [exit criterion](../roadmap.md#stage-8-automation) has one check. The table holds the evidence of 2026-12-23. Tests and production logs replace the manual steps on the [Test account](#test-account), per the owner's decision on #777.

| Criterion | Check |
|---|---|
| A source edit reaches the app after the next scheduled run | The `syncRun` lines of the operator's own Doc on production. The first import ran on 2026-12-16. The scheduled run of 2026-12-20T18:03Z wrote 3 changed sections. The scheduled run of 2026-12-22T18:06Z wrote 2. A batch that outlasts its run lands at the following check, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#consequences). |
| A test raises the silent failure alert for each case | The unit tests of [Tests](#tests) pass. Each case writes one `syncDocFailed` line, and one alert policy matches that line for every case. Production wrote the line for `readError` on 2026-12-11 and for `noSections` on 2026-12-15. Their alert emails are not confirmed. `emptyBody` had no live trial. |
| The revoked grant response is recorded and raises the alert | The unit tests of the grant and the Doc read pass. Google answers a refresh with a revoked grant with HTTP 400 `invalid_grant`. The Doc read then returns a `readError` with status 401 and makes no Docs API call. There was no live trial. |
| A source at the failure limit enters the dead-letter list and leaves the schedule | The emulator test of the 3 failed runs passes and covers the mirror. On production, 3 sources of the test learner were paused on 2026-12-12 after their third failed scheduled run. Every later scheduled check skipped them, up to 2026-12-23. |
| A scheduled backup restores with the learner's progress, and a restore test rebuilds progress | On 2026-12-23 the backup with the snapshot time 2026-12-22T00:20:46Z was restored into a separate database. The dry run of [Restore tool](#restore-tool) compared it with production for the operator's account. All review log entries matched. Progress entries differed only where production had later data. Nothing was missing from production, so the tool had nothing to add and wrote nothing. The write path had no live trial. `tools/restore-learner/restore.emulator.test.ts` covers it. The restored database was deleted the same day. |
| An injected function error sends an alert email | `gcloud tasks create-http-task --queue=syncSource --location=europe-west1 --url=<FUNCTION_URL> --header="Content-Type: application/json" --body-content='{"data":{}}' --oidc-service-account-email=<SERVICE_ACCOUNT_EMAIL>` puts one task with an invalid payload on the queue. `<FUNCTION_URL>` is the `url` field of `gcloud functions describe syncSource`. `<SERVICE_ACCOUNT_EMAIL>` is the email of `doc-sync`. On 2026-12-22 the function wrote a `syncError` line at 09:24 UTC, and the Function errors email arrived. |
| Logs follow the logging rule | The log field unit test passes. The production `sync` lines read for the rows above hold ids, counts and causes, and no title or text. |

## Open checks

Each fact below is unconfirmed unless its row holds a result. The PR or check that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| `onTaskDispatched` accepts a timeout of 1,800 s. The `TaskQueueOptions` reference says 0 to 540 in one place and 1,800 in another | The first deploy of `syncSource` | 540 s. A batch then lands at the next check more often |
| `gcloud functions call` reaches a task queue function as the operator | The injected error row of [Exit checks](#exit-checks). Result on 2026-12-21: the call returned HTTP 401 and wrote no `syncError` line. The injected error row uses a Cloud Tasks task instead. | An owner question |
| The grants of [Sync queue](#sync-queue) let the runtime account and `doc-sync` enqueue and invoke `syncSource`. The firebase-admin source signs a task with the enqueuing account, in `updateTaskPayload` of `functions-api-client-internal.js` | The first deploy of Sync queue | An owner question if a grant on `doc-sync` for the runtime account is needed, because it would break [Service accounts](../adr/0024-learner-grant-for-doc-reads.md#service-accounts) |
| Scheduled backups run on the Standard edition in `europe-west4` | Step 3 of [Backups](#backups). Result on 2026-12-21: scheduled backups run on the Standard edition (`databaseEdition` `STANDARD`) in `europe-west4`. The READY backup of #906 has the snapshot time 2026-12-10T22:51:35Z. The latest READY backup has the snapshot time 2026-12-21T00:16:19Z. | An owner question |
| A Picker built with the access token of the code exchange lists and picks Docs as it does with a token client token | The [Doc grant proof](#doc-grant-proof) | The link click runs the code client and `storeGrant`. A second button "Choose Doc" then gives the gesture for the existing token client and the Picker |
| The `redirect_uri` of the popup code exchange is the page origin | The [Doc grant proof](#doc-grant-proof) | The exchange sends `redirect_uri=postmessage`, a one-line change in `functions/src/grant/oauth.ts` |
| A repeated consent returns no refresh token | The re-link case of the [Doc grant proof](#doc-grant-proof) | A stored grant stays and `storeGrant` returns the access token. Without a stored grant it revokes the token and refuses with `NO_GRANT`, and the learner presses the link button again |

## Handoffs

- Stage 9 adds the admin retry of a paused source, Health with the failed syncs of the mirror and the first import pool with its deferred queue. Until then a first import reserves with no pool check, and the month limit and the learner share still apply. Registration is closed in Release A.
- Stage 9 pauses `syncSchedule` in `hardStop` with the other jobs, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).
- Stage 9 adds the inactive learner pause of the [Pipeline spike](pipeline-spike.md#inactive-learners), per the owner's decision on #438.
- Stage 10 records the link day. The operator's Doc was linked on 2026-12-16, ahead of steps 5 and 6 of [Cutover](../migration.md#cutover). #899 recorded both steps.

## Sources

- https://firebase.google.com/docs/functions/manage-functions (timeouts: 1,800 s for scheduled and task queue functions, 3,600 s for callables)
- https://firebase.google.com/docs/reference/functions/2nd-gen/node/firebase-functions.tasks.taskqueueoptions (`timeoutSeconds` of a task queue function)
- https://firebase.google.com/docs/reference/functions/2nd-gen/node/firebase-functions.tasks.retryconfig (`maxAttempts` defaults to 3)
- https://firebase.google.com/docs/functions/task-functions (enqueue with the Admin SDK, `roles/cloudtasks.enqueuer`)
- https://docs.cloud.google.com/tasks/docs/creating-http-target-tasks (dispatch deadline: default 10 minutes, at most 30)
- https://cloud.google.com/tasks/pricing (first 1,000,000 billable operations a month free)
- https://firebase.google.com/docs/reference/js/functions.httpscallableoptions (client timeout default 70 s)
- https://docs.cloud.google.com/sdk/gcloud/reference/firestore/backups/schedules/create (daily schedule and retention)
- https://docs.cloud.google.com/firestore/native/docs/backups (at most 14 weeks, one daily schedule per database)
- https://docs.cloud.google.com/sdk/gcloud/reference/firestore/databases/restore (restore into a new database in the backup location)
- https://docs.cloud.google.com/sdk/gcloud/reference/firestore/databases/update (`--enable-pitr`)
- https://docs.cloud.google.com/logging/docs/alerting/log-based-alerts (`conditionMatchedLog`, `notificationRateLimit`, `autoClose`)
- https://docs.cloud.google.com/monitoring/quotas (5 minutes between notifications, 20 a day per log-based policy)
- https://docs.cloud.google.com/sdk/gcloud/reference/monitoring/policies/create (`--policy-from-file` with JSON or YAML)
- https://docs.cloud.google.com/sdk/gcloud/reference/logging/metrics/create (`--config-from-file`)
- https://cloud.google.com/stackdriver/pricing (alerting charges from 2027-09-01, log metric volume)
- https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get (no error codes listed)
