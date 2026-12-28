# Stage spec: Error reports

Status: Approved. It holds the mechanisms of stage "Error reports" in [roadmap.md](../roadmap.md#stage-15-error-reports).

[Error reports](../architecture.md#error-reports) in the architecture, [ADR 0008](../adr/0008-claude-api-cost-guards.md#error-reports), [ADR 0011](../adr/0011-privacy-and-data-rights.md) and [ADR 0020](../adr/0020-error-report-writers.md) hold the decisions, the invariants and the bounds.
The roadmap holds the scope and the exit criteria.
The [Data stage spec](data.md#report-counters) holds the report document, its counters, its targets and its statuses.
This file holds the mechanisms of the stage and the tests that prove them.
Limits are in [parameters.md](../parameters.md).

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Report lifecycle.
2. Report patch, after Report lifecycle and #415. Admin script and Report list, after Report lifecycle. These three have no order between them.
3. Daily retry, after Report patch.
4. Measurements, after Report patch and #255.
5. Exit checks, after Daily retry, Admin script, Report list and Measurements.

- No section needs the report form of the "App complete" stage. Emulator and component tests write reports directly.
- Each bullet of [Tests](#tests) ships with the section that holds its mechanism.
- The main session runs Measurements on the real API. The run has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.
- Task class `report` gets no golden tests in this stage. The roadmap scope names none.

## Report lifecycle

One function, the report trigger, fires on every write of `learners/{uid}/reports/{reportId}`. It is a 2nd gen `onDocumentWritten` trigger.
Firestore delivers an event at least once and in no fixed order, and the trigger writes the report it fires on. So every step is idempotent.
Steps 3 and 4 read the current report in their transaction, never the event snapshot. So a late event cannot bring back a removed mirror.

1. A deleted report ends the run. Account deletion removes its mirror.
2. When `learners/{uid}` is absent, the run ends with no write, per [Producers and devices](platform.md#producers-and-devices).
3. In one transaction, a report that is not final gets its mirror at `platform/admin/reports/{uid}_{reportId}`. A final report loses it.
4. One transaction applies the finalisation below.
5. A new report with status `open`, or an `open` or `limited` report whose `handling.retryAt` changed, runs [Report patch](#report-patch). A report that turns `needs-code`, or a `needs-code` report whose `handling.retryAt` changed, runs the [Automatic issue](platform.md#automatic-issue) step. An `issued` report that gets a new `handling.retryAt` runs [Shipped fix](#shipped-fix).

Finalisation, in one transaction on the report and `learners/{uid}`:

- A report in a final status without `handling.releasedAt` lowers `openReports` by 1 and sets `handling.releasedAt`.
- A report whose `resolution.at` differs from `handling.answeredAt` raises `answeredReports` by 1 and sets `handling.answeredAt`.

- The trigger is the only writer that lowers `openReports`, per [Report cap](../adr/0008-claude-api-cost-guards.md#report-cap). The patch, the daily retry and the admin actions never write `openReports`.
- `answeredReports` in `learners/{uid}` only grows. A function writes it and the learner never does, per [ADR 0020](../adr/0020-error-report-writers.md). An absent value counts as 0.
- The PR adds `answeredReports` to the learner schema of core as a function field, and the generated rules follow.
- The legacy import brings no reports, so every report starts `open` from the learner.
- The mirror holds the report fields, `claudeVerdict`, `handling` and the `uid`.
- Each new `resolution.at` counts as one answer. A `needs-code` note counts. The automatic issue step, or the admin's `recordIssue` or `rejectReport`, replaces the resolution and counts again.

### Function fields

| Field | Holds |
|---|---|
| `handling` | `claimedAt`, `retryAt`, `failures`, `limitedBy`, `releasedAt`, `answeredAt`. Only the trigger and the daily retry write it |
| `claudeVerdict` | `outcome`: `fix`, `no-change` or `needs-code`. `diagnosis`: a short English text for the admin |
| `resolution` | `at`, `by`: `model`, `code` or `admin`, `note` in the learner's native language when a model or the admin wrote one, `code` for a note the app renders, the changed entry ids and `issue`, the GitHub issue number |

- `resolution.code` is `missing` for a target that no longer exists, `failed` after the report failure limit, `issued`, `rejected` and `shipped` for a [shipped fix](#shipped-fix). The app renders each from its locale catalogs.
- `reportSchema` in core replaces `z.unknown()` of `claudeVerdict` and `resolution` with these shapes and adds `handling`.

## Report patch

The patch and its cost guard are in [Error reports](../adr/0008-claude-api-cost-guards.md#error-reports) of ADR 0008.

1. A transaction claims the report. A report in another status than `open` or `limited`, or with a `handling.claimedAt` younger than the [model call timeout](../parameters.md#project-limits), ends the run.
2. In `maintenance` or `hardStop` the run clears the claim and ends. The report stays `open`, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).
3. The run reads the target. A lesson that is absent or has `deletedAt`, or a target id outside it, gives `rejected` with `resolution.code` `missing`. An own word reads `words/{pageId}` and its `words.{id}` the same way. No model call runs.
4. The model call runs steps 4 to 9 of [Model calls](claude-integration.md#model-calls) with task class `report`. The [Call logs](claude-integration.md#call-logs) lines apply.
5. A limit refusal sets status `limited` and `handling.limitedBy` to the name of the limit. The limits are the daily requests, the burst limit, the learner's month cost and the learner share, per [Error reports](../adr/0008-claude-api-cost-guards.md#error-reports). The week-one cap covers interactive calls only.
6. A call that fails without a response costs nothing. The report stays `open` for the daily retry.
7. A paid failure raises `handling.failures`: a failed response check, a call that failed after its response started, or a changed target at step 8. At the [report failure limit](../parameters.md#project-limits) the report becomes `rejected` with `resolution.code` `failed` and the failure class as the diagnosis, per [Failed patch](../architecture.md#failed-patch).
8. A valid answer is applied as below, in one transaction with the report update. The transaction reads the target again. When an entry the answer replaces, or the own word, differs from its step 3 copy, the answer is dropped. Writes to other entries, such as review state or an explanation, do not drop it.

| Outcome | Status | Writes |
|---|---|---|
| `fix` | `fixed` | the changed entries, `updatedAt`, the note and the changed entry ids |
| `no-change` | `rejected` | the note, which says why the content is right |
| `needs-code` | `needs-code` | the note and the diagnosis. The mirror and `openReports` stay until the [Automatic issue](platform.md#automatic-issue) step files the issue |

- The run clears the claim when it ends without a final status.
- So a report takes at most one paid failed run, and the queue bound of [Report cap](../adr/0008-claude-api-cost-guards.md#report-cap) holds.
- The trigger sets `retry: true`. A failure of the mirror or counter steps runs again for the same event. The report has no mirror for the [Daily retry](#daily-retry) until the first run writes it.
- A failed patch run is logged and not redelivered. The report waits for the [Daily retry](#daily-retry).
- The PR splits the call path of #415, so the trigger runs its steps 4 to 9 without the callable steps.
- The PR sets the timeout and `maxInstances` of the trigger and adds them to [parameters.md](../parameters.md). The timeout exceeds the model call timeout.
- The PR adds task class `report` to the `platform/config` schema of core. Operator step: before the merge, run the `tools/` script of [Cost guard](claude-integration.md#cost-guard) from the PR branch in production. The schema requires every task class, so a deploy without `report` in `platform/config` fails every model call.

### Request

- The request holds the report fields `reason`, `comment`, `userAnswer`, `verdict` and `snapshot`, the lesson content or the own word, and the profile fields of [Text sent to the model](../adr/0011-privacy-and-data-rights.md#text-sent-to-the-model).
- A `snapshot` whose JSON exceeds the [snapshot cap](../parameters.md#project-limits) is sent as `null`.
- Task class `report` holds the [lesson pipeline model](../parameters.md#models-and-versions) and the [measured effort and `max_tokens` cap](../parameters.md#project-limits) of [Measurements](#measurements). The `tools/` script of [Cost guard](claude-integration.md#cost-guard) writes them to `platform/config`.
- The prompt lives in `packages/pipeline/prompts/`, as in [Prompts](lesson-pipeline.md#prompts). The legacy reports prompt is a reference, not a copy target.

### Output and apply

- The answer holds `outcome`, `note`, `diagnosis`, the changed `items` and `exercises`, and `word` for an own word. Every property is required, as in [Output schemas](lesson-pipeline.md#output-schemas).
- A patch replaces whole entries of the reported lesson, up to the [patch entry cap](../parameters.md#project-limits). Code keeps the `id`, `kind` or `type` and `itemId` of each replaced entry.
- A patch never adds or removes an entry. The learner removes a task with [Removal marks](../adr/0017-removal-marks.md).
- The patched lesson must pass `lessonDocSchema`. A failure counts as a failed response check.
- An own word patch writes `en`, `example`, `note` and `accept` of `words.{id}` by field path and sets `updatedAt`. A later learner edit of the word wins.
- The patched word must pass the word shape of `wordPageSchema`. A failure counts as a failed response check.
- A `fix` without a changed entry counts as a failed response check.

### Patch and sync

- A sync run builds its request from the stored lesson and later writes the model's whole lesson. So a lesson patch never commits while such a request may exist.
- It may exist while any source of the account holds a lease of any age, or while the batch record of any source holds the lesson id as a section id. A run of another source can copy the lesson's section state, per [Lesson write](automation.md#lesson-write).
- Step 3 reads every source of the account. Such a lease or batch clears the claim and ends the run with no model call. The report stays `open` for the [Daily retry](#daily-retry).
- The step 8 transaction reads every source of the account again. Such a lease or batch drops the answer. It counts as a changed target at step 7.
- From the sync read to the sync write, the lease or the batch record stays in place. So a patch commits before the read or after the write.
- A lease goes when its run ends. A lease of a stopped run goes when the next run takes it at step 3 of [Sync run](automation.md#sync-run).
- A run that reaches the batch step collects or drops the batch record, per [Batch](lesson-pipeline.md#batch). A failed [Doc read](automation.md#doc-read) ends a run before that step. A failed Doc read also drops a batch past the result retention and a pending batch past its lifetime, per [Run failures](automation.md#run-failures).
- The collect of the cost of [Run failures](automation.md#run-failures) keeps the batch record. It runs on a failed Doc read, on an unhandled error and at the exit of step 4 of [Sync run](automation.md#sync-run). The unhandled error exit and the step 4 exit never drop a batch record.
- So a deferral on a batch record has no time limit. It ends when a run that reads the Doc collects or drops the batch, when a failed Doc read drops a record past its limit, or when the source is deleted. For a paused source, step 4 of [Sync run](automation.md#sync-run) ends a `schedule` run before the batch step, unless the probe of [Lesson write](automation.md#lesson-write) is due. A run of another trigger, such as "Refresh", reaches it.
- Until then the report stays `open` and counts in `openReports`, per [Report cap](../adr/0008-claude-api-cost-guards.md#report-cap). Each daily retry defers it again with no model call.
- The patch keeps the section hash, so sync skips the lesson until its section changes in the Doc.
- A changed section sends the patched lesson as the previous JSON, per [Requests](lesson-pipeline.md#requests). `keepEntryIds` matches by the patched content.

## Daily retry

- A scheduled function runs once a day at the [report retry time](../parameters.md#project-limits).
- It queries the mirrors in `platform/admin/reports` for status `open`, `limited` or `needs-code`. Each learner has at most the [open report cap](../parameters.md#project-limits), per [Report cap](../adr/0008-claude-api-cost-guards.md#report-cap).
- It reads the mirrors in pages of 100, ordered by document id. It ends one page before it reads the next.
- It skips a report with a live claim, an `open` report younger than the model call timeout and a mirror whose `learners/{uid}` is absent.
- It sets `handling.retryAt` on each other report. The report trigger then runs [Report patch](#report-patch) for an `open` or `limited` report and the [Automatic issue](platform.md#automatic-issue) step for a `needs-code` report.
- In `maintenance` it writes nothing. In `hardStop` Cloud Scheduler is paused, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).
- So a report left `open` by a service state, a crash or a failed call gets a patch on the first retry after the cause ends.
- A `needs-code` report left by the daily cap or a GitHub failure gets its issue on the first retry after the cause ends.
- The PR sets the timeout and `maxInstances` of the function and adds them to [parameters.md](../parameters.md).

The run also hands the `issued` reports to [Shipped fix](#shipped-fix):
- After the mirrors it reads `commitAt` from the live `version.json`, per [Placeholder shell](delivery.md#placeholder-shell).
- It queries the `reports` collection group for `resolution.code` `issued`. It keeps the paths under `learners/`, because `platform/admin/reports` has the same collection id.
- It reads that query in pages of 100, ordered by document path. It ends one page before it reads the next.
- It leaves out, without a count, a report with `handling.retryAt` at or after `commitAt` and after `resolution.at`. An older `retryAt` was set before the report turned `issued`, so it is no check.
- In one transaction per report it sets `handling.retryAt`. A report without its learner, or no longer due, counts as `skipped` in the `reportRetry` line.
- A failed handover logs `reportShippedFailed` with the uid, the report id and the error name.
- A failed query or `commitAt` read logs `reportShippedQueryFailed`. The mirrors are still retried.
- The [production deploy](delivery.md#production-deploy) also runs the job. That run writes nothing outside `normal`, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).

## Shipped fix

An `issued` report becomes `fixed` once the live version holds the fix of its issue. The report trigger runs these steps.

1. A report that is not `issued`, or has no `resolution.issue`, ends the run.
2. The step reads the GitHub issue. A missing, open or not-`completed` issue ends the run before the `commitAt` read. `handling.retryAt` stays, so the next check waits for a later commit to be live.
3. The step reads `commitAt` from the live `version.json`.
4. An issue closed after `commitAt` deletes `handling.retryAt`. So the next run checks again, which covers a stale CDN answer.
5. Otherwise one transaction reads the report and `learners/{uid}` again. When the learner exists and the report is still `issued` with the same issue, it sets status `fixed` and `resolution {at, by: 'code', code: 'shipped', issue}`.

- An error logs `reportShippedFailed` with the uid, the report id and the error name. It deletes `handling.retryAt`, so the next run checks again.
- The new `resolution.at` raises `answeredReports`. `openReports` stays, because `handling.releasedAt` is set.
- The step makes no model call.

## Admin script

The admin panel of the "Platform" stage handles the queue, per [Queue actions](platform.md#queue-actions). The [Automatic issue](platform.md#automatic-issue) step files its issue.
These rules of the issue text hold for both.

- The issue title and body follow `.github/ISSUE_TEMPLATE/bug.md`. They hold only the lesson id, the entry id, the item kind or exercise type and the `reason`, per [Error reports](../architecture.md#error-reports).
- A report on an own word gives "own word" and the `reason`, with no id.
- `REPORT_REASONS` in `packages/core/src/store/report.ts` holds the reasons of the [Report form](app-complete.md#report-form). The PR adds it when the Report form has not.
- The rules accept any `reason` string, so a value outside `REPORT_REASONS` goes into the issue as `other`.
- The issue builder reads the item kind or exercise type from the lesson entry. The report's `kind` and `snapshot` are learner text and never reach the issue. When the entry is gone, the issue names no kind or type.
- It never holds the comment, the answer, the snapshot, the diagnosis, the uid or the report id, per the logging rule of [ADR 0011](../adr/0011-privacy-and-data-rights.md#other-rules).

## Report list

- The Data section of Profile gets a "Reports" row. Its sub line holds the open count from `openReports` and the new answer count.
- The new answer count is `answeredReports` minus the seen count.
- The app already holds `learners/{uid}`, so `openReports` and `answeredReports` add no read.
- The seen count and the seen time live per account and device in local storage, as the legacy `repentitor:repSeen` did.
- A device without a seen state stores the current `answeredReports` and the current time first. It shows no dot for older answers, as legacy did.
- The Profile tab shows the dot of [DESIGN.md](../../DESIGN.md) while the new answer count is above 0.
- The row opens the reports view. It reads the [report list length](../parameters.md#project-limits) of reports from the server, newest first, per [Delta loading](data.md#delta-loading).
- Each row shows the target, a status chip, the note and the filing and answer dates. A row answered after the seen time is marked new.
- Opening the view sets the seen count and the seen time.
- The view follows the Removed tasks view of `DESIGN.md`. The PR adds its lines there and its strings to both locale catalogs.

## Measurements

The main session runs these on synthetic cases in `seed/cases/`, with the `measure` command of #255.

- The cases cover each outcome, each item kind and exercise type, and an own word.
- Every case runs on the lesson pipeline model at effort `low` and `medium`, with adaptive thinking.
- The judge scores each answer with a rubric: the right outcome, a correct change and a note in the native language.
- Task class `report` takes the lower effort with no schema failure and a mean score of at least 4 per criterion.
- The `max_tokens` cap is twice the largest output, thinking included, rounded up to 1,000 tokens.
- The effort, the cap and the measured cost of a patch go to [parameters.md](../parameters.md). Operator step: run the `tools/` script of [Cost guard](claude-integration.md#cost-guard) in production to write them to `platform/config`.

## Tests

Unit tests prove the mechanisms of the stage:
- The apply step keeps the `id`, `kind` or `type` and `itemId`, refuses an unknown id, a patch over the patch entry cap and a lesson that fails `lessonDocSchema`.
- An own word patch changes only `en`, `example`, `note` and `accept`, and refuses a word that fails the word shape of `wordPageSchema`.
- A `snapshot` over the cap is sent as `null`.
- The issue title and body hold no field outside the allowed list. A `reason` outside `REPORT_REASONS` becomes `other`. An own word gives no id.
- A fix counts as shipped only when its issue closed as `completed` at or before `commitAt`.
- The build writes `commitAt` into `version.json`. The live read refuses an HTTP error and a missing value.
- `deploy.yml` runs the job of `reportRetry` after the live version check and does not fail on it.

Emulator tests prove Report lifecycle:
- A final status written straight to a report lowers `openReports` once, raises `answeredReports` once and removes the mirror.
- A report that is not final gets its mirror. A later status change updates it.
- The same event delivered twice, and an old event delivered after a newer one, release the report once and leave no mirror of a final report.

Emulator tests with a stubbed model client prove the patch and the retry:
- A content report becomes `fixed`. The lesson holds the change and a new `updatedAt`, `openReports` drops by 1, `answeredReports` grows by 1 and the mirror is gone.
- A `needs-code` answer keeps the mirror and `openReports`. A `no-change` answer gives `rejected`.
- A missing target gives `rejected` with `missing` and starts no model call.
- A report over a limit becomes `limited` with `limitedBy` and starts no model call.
- The same event delivered twice makes one model call and lowers `openReports` once.
- `maintenance` and `hardStop` leave a new report `open` with no model call.
- With `learners/{uid}` absent, the trigger writes nothing.
- A call that fails without a response leaves the report `open`. A paid failure turns it into `rejected` with `failed`.
- A replaced entry rewritten during the model call keeps the rewrite. The answer is dropped as a paid failure. A review state write during the call does not drop it.
- A lease on any source, or a batch record of any source that holds the lesson id, leaves the report `open` with no model call. Either one that appears during the model call drops the answer as a paid failure. No case changes the lesson.
- The daily retry patches a `limited` report once the limit allows, and an `open` report left by `maintenance`.
- The daily retry hands a `needs-code` report to the [Automatic issue](platform.md#automatic-issue) step, which files its issue.
- A report with one failed run is `rejected` at once, frees its place and files no issue.

Emulator tests with a fake GitHub client prove the shipped fix:
- Only the report of a shipped issue becomes `fixed`. `answeredReports` grows by 1 and `openReports` stays.
- A later closed issue, a failed GitHub call and a failed `commitAt` read leave the report `issued` with no `handling.retryAt`.
- A report that changed during the call, and a deleted learner, get no write. The same call twice writes once.
- The daily retry checks an open issue once per `commitAt`. It also finds an issue closed long before `commitAt`.
- The daily retry reads the `issued` reports in pages. A page with nothing due does not end the run. A failed later page keeps the earlier counts.
- A `handling.retryAt` set at or before the time a report turned `issued` does not count as a check.
- `maintenance` and `hardStop` write nothing. A failed group query or `commitAt` read still retries the mirrors.

Component tests prove the report list: the dot, the counts, the new marks, the seen state and the code notes.

## Exit checks

Each [exit criterion](../roadmap.md#stage-15-error-reports) has one check.

| Criterion | Check |
|---|---|
| A content report gets a patch, and a code-fix report gets its GitHub issue, or lands in the queue when the automatic step cannot handle it | The `fixed` and `needs-code` emulator tests of [Tests](#tests) and the [Automatic issue](platform.md#automatic-issue) emulator tests pass. The operator files one content report on the review site and sees the fix. |
| The admin approves and rejects a report the automatic step could not handle | The `recordIssue` and `rejectReport` emulator tests of `functions/src/admin/reports.emulator.test.ts` pass. Only a report the issue step cannot handle stays queued. No production step runs. |
| A report over a limit stays `limited`, and the daily retry patches it | The `limited` and daily retry emulator tests pass. |

## Sources

- https://firebase.google.com/docs/functions/firestore-events (at-least-once delivery, no ordering, writes to the triggering document, before and after snapshots)
- https://firebase.google.com/docs/functions/retries (no retry by default)
