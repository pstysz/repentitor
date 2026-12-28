# Stage spec: Cutover

Status: Approved by the owner on 2026-12-15. It holds the mechanisms of stage "Cutover" in [roadmap.md](../roadmap.md#stage-10-cutover). The link day seed change was approved by the owner on 2026-12-16. The owner decided the resync of the imported lessons on 2026-12-23, recorded on #899.

[migration.md](../migration.md) holds the steps of [Cutover](../migration.md#cutover) and [Rollback](../migration.md#rollback) and their reasons.
This file holds the code, the operator commands and the tests behind those steps. It links each step by its number.
[ADR 0009](../adr/0009-google-doc-access.md) holds the Doc link rules, and [ADR 0014](../adr/0014-repetition-algorithm.md#review-log) the replay of the Forward fix.
The import of the [Data stage spec](data.md#legacy-import) is the base of this stage.

Placeholders: `<project>` is the Google Cloud project id, `<uid>` the operator's uid, `<export.json>` the final legacy export.
No real value enters git.

## Order of work

Each section below that has repository files ships in one PR.

1. At the stage start, the main session runs step 9 of [Before cutover](../migration.md#before-cutover) on the real legacy export. No issue.
2. Due count.
3. Import day, after Due count. It waits for no stage.
4. Link day, after Import day and after the milestone of the "Automation" stage closes.
5. Legacy retirement and Reference removal, after Import day. These two have no order between them.

- The Order of work names no issue of another milestone.
- Import day and Link day hold operator steps only. Import day closes at the step 7 decision on steps 3 and 4. Link day closes on step 6. Rollback runs inside Import day.
- A rollback within the window after the Import day decision reopens the Import day issue and is recorded there. A retry runs in the same issue.
- #7 is the Legacy retirement issue. #6 is the Reference removal issue. `/create-issues 10` edits their bodies to the scope of their sections and adds their blockers.
- Handoffs, Tests, Exit checks and Open checks hold no issue of their own. Each test ships with the section that holds its mechanism. Each open check goes to the issue of its day.

## Source seed

Step 8 of [Before cutover](../migration.md#before-cutover) and step 5 of [Cutover](../migration.md#cutover) hold the rules.

- The planned seed of an unlinked source never ran, because the Doc was linked first, on 2026-12-16.
- The first sync marked the older sections `notImported`. A later sync skips such a section.
- On 2026-12-28 a one-time tool gave each `notImported` section with a stored lesson the state `{hash: "legacy"}`. A hash of `hashSection` is hex, so it never matches.
- A section under the [short section threshold](automation.md#short-sections) keeps that hash until it grows. None of these sections was short.
- A `notImported` section without a stored lesson stays as it is.
- The tools of the seed and of the resync are removed.

## Due count

Step 4 of [Cutover](../migration.md#cutover) runs outside the import code.
`tools/cutover/due-count.ts --file <export.json> --at <RFC 3339 time>` imports nothing from `tools/import-legacy/`.

It reads only the export and prints four numbers:

| Number | Rule |
|---|---|
| legacy due | lesson items and own words with an English text, keyed `{lessonId}:{itemId}` and `own:{id}`, with no `srs` record or `srs.due` at or before `--at`. This is the rule of the legacy `dueItems`. |
| due own words | the `own:` part of legacy due |
| new ahead | lesson items whose `srs` record is new per the [legacy mapping](core-logic.md#legacy-mapping), box 0 and `seen` 0, with `srs.due` after `--at` |
| expected | legacy due minus due own words plus new ahead |

- Legacy due equals the due badge beside Review in the legacy side panel.
- Expected equals due plus new in the new app. The Training view shows both as "N due" and "N new".
- Exercises count in neither app.
- The operator reads both apps and passes the time of reading as `--at`, within the same minute.
- The account keeps the own words added in the new app, per [Clear the account](#clear-the-account). When the new app counts own words in due or new, the operator subtracts its own words due and new first.

## Cutover day

The cutover runs on an import day and a link day, per [Cutover](../migration.md#cutover).

### Import day

Before the day:
- The [Open checks](#open-checks) of the import day are done.
- The operator runs `gcloud auth application-default login --impersonate-service-account=<admin-tools email>`, per the [App MVP stage spec](app-mvp.md#admin-claim-script).
- The operator runs `firebase login` with the account that holds the Owner role of the project.
- The Import day issue gets native "blocked by" links to #412 and #413 at its creation.

Step 0:
1. `gcloud firestore databases describe --database='(default)' --project <project> --format='value(pointInTimeRecoveryEnablement)'` prints `POINT_IN_TIME_RECOVERY_ENABLED`.
2. `gcloud firestore backups list --project <project> --format='table(name,database,state,snapshotTime)'` lists at least one backup in state `READY`.
3. The operator runs [Clear the account](#clear-the-account). On an empty account it deletes nothing.
   The dry run alone cannot prove an empty account, because it reads only the documents the export maps to.
4. `node tools/import-legacy/cli.ts --project <project> --uid <uid> --file <latest export> --dry-run` confirms the empty account.
   It passes when every balance is `added` and no refusal is printed.

Step 1:
1. The operator saves the JSON backup from the legacy Export view as `<export.json>`. One copy goes to the local private folder, one to the operator's cloud drive, per [Final export](../migration.md#final-export).

Step 2:
1. The dry run of step 0 runs again with `<export.json>`. It passes as in step 0.
2. The same command without `--dry-run` imports the export.
3. The operator signs out of the new app once on each device, per [Legacy import](data.md#legacy-import).

Step 3: the same command with `--verify` instead of `--dry-run` prints `differences: 0`.

Step 4: the operator reads both apps and runs [Due count](#due-count). Legacy due matches the badge, and expected matches the new app.

Step 7:
- When steps 3 and 4 hold, the import day stands. The Import day issue records the output of steps 0 to 4 and closes.
- The pause of the legacy jobs follows in [Legacy retirement](#legacy-retirement), on the same day. The retirement of the legacy app follows there after the rollback window.
- When a step fails, [Rollback](#rollback) runs.

### Link day

The operator's Doc was linked on 2026-12-16, ahead of the link day. Scheduled runs have written its changed sections since, per [Exit checks](automation.md#exit-checks). The planned seed could not run on a linked source. So the resync of [Source seed](#source-seed) replaced it. #899 is the Link day issue and holds the outputs.

Before the day:
- The "Automation" stage is deployed.
- The [Open checks](#open-checks) of the link day are done.
- The Link day issue gets native "blocked by" links to the Import day issue and #777.

Step 5: the Doc link came first, on 2026-12-16. The resync wrote the states of 19 sections on 2026-12-28 at 11:01 UTC.

Step 6:
- The scheduled sync of 2026-12-28 collected the batch at 12:04 UTC.
- It sent 19 sections. None was short and all 19 were written.
- The model cost was 1.10 USD.
- The count of progress entries without an item or exercise went from 0 to 7.

Step 7: step 6 held, so the cutover stands. #899 records the output of steps 5 and 6.

### Clear the account

The operator signs out of the new app on each device first, because a queued write could recreate a deleted document.

```
firebase firestore:delete learners/<uid>/lessons -r --project <project>
firebase firestore:delete learners/<uid>/removed -r --project <project>
firebase firestore:delete learners/<uid>/progress -r --project <project>
firebase firestore:delete learners/<uid>/stats -r --project <project>
firebase firestore:delete learners/<uid>/reviewLog -r --project <project>
firebase firestore:delete learners/<uid>/sources -r --project <project>
firebase firestore:delete docLinks/<key> --project <project>
```

- `<key>` is the lowercase hex SHA-256 of the Doc id: `printf '%s' '<GOOGLE_DOC_ID>' | shasum -a 256`.
- Own words, reports, `learners/{uid}`, `accounts/{uid}` and `usage/{uid}` stay.
- The delete of the `docLinks` entry writes no audit entry. The admin unlink of [ADR 0009](../adr/0009-google-doc-access.md#link-invariants) comes with the "Platform" stage.
- The delete releases no cost reservation. So it waits until the source has no open batch, and the batch's reservation has settled, per [Cost guard port](lesson-pipeline.md#cost-guard-port).

## Rollback

[Rollback](../migration.md#rollback) holds the window and the reasons.

1. In the legacy Export view, the operator imports `<export.json>` with "also load lessons" checked.
   The backup import writes the lessons, the student document, the entries, the hard flags and the days of the export.
2. The main session resumes both triggers with `enabled: true`, after the owner's approval in the session, and reads them back.
3. The operator answers in the legacy app again.
4. Before the link day, the source has no Doc link, so it has no sync and no batch, per [Sync queue](automation.md#sync-queue). The operator runs [Clear the account](#clear-the-account) at once.
   After the link day, right after a sync run of the new app ends, the operator reads the source. When it holds no batch, the operator runs [Clear the account](#clear-the-account) before the next sync check. The sync of the new app stops with the source.
   A run that collects a batch submits no new one, per [Request paths](lesson-pipeline.md#request-paths). Sync checks run at the interval of [parameters.md](../parameters.md). So the delete meets no new batch.

- After the link day and until step 4, the new app keeps its sync. A tutor edit then sends one batch request per changed section and restarts the wait. Step 4 deletes the lessons it writes.
- Each failed check becomes an issue before a retry, per [Stage rules](../roadmap.md#stage-rules).
- A retry starts from step 0.

## Legacy retirement

Step 7 of [Cutover](../migration.md#cutover) and [Legacy app retirement](../migration.md#legacy-app-retirement) hold the rules. This section holds operator steps only.

1. On the import day, once steps 3 and 4 hold, the main session pauses the legacy sync and reports triggers with the remote-trigger API `update` and `enabled: false`, after the owner's approval in the session.
   A `get` of each trigger then shows `enabled: false`.
2. When the API call fails, the operator pauses them by hand, per [Open checks](#open-checks).
3. After the rollback window of one day, the main session reads the legacy `reports` collection with the artifact data tool.
   It saves the collection as a private file beside the final export.
4. The operator deletes the artifact with its database on claude.ai.

- A failed read stops the deletion and becomes an owner question.
- The final export and the reports file then hold all legacy data, outside the service.

## Reference removal

The window of [Rollback](../migration.md#rollback) ends one day after the import day closes. Then the issue removes:
- `legacy/index.html` and `sync/*.md`, and the text of `docs/legacy-app.md` that points at them.
- The `test/legacy/` handling that the comments of #6 describe.
- The one-time tools: `tools/cutover/`.

- The mapping, the import and the verify mode stay for the [Forward fix](../migration.md#forward-fix).
- The same PR first adds the pipeline test of [Tests](#tests) to `packages/pipeline/src/run.test.ts`.

## Handoffs

- #412 and the approval of #414 create the source at `sources/{sha256(docId)}` or reuse it.
  An existing source without a Doc link keeps its `sections`, per the [link invariants](../adr/0009-google-doc-access.md#link-invariants).
  An emulator test links a Doc to an unlinked source with section states and finds them unchanged.
- #413 case 4 can leave a link to the real notes Doc in the operator's account. The empty account gate of step 0 clears it.
- Stage 8 shows the operator the sent section ids of each sync run in its sync report.
- Stage 8 shows the operator when a sync run ended and whether the source holds a batch. Rollback step 4 reads both.
- Stage 8 sends an imported lesson as the previous JSON of a changed section. An imported lesson carries no `promptVersion`.
- The main session posts the #412, #413 and Stage 8 items as comments on their issues after this spec is approved.

## Tests

- A unit test in `packages/pipeline/src/run.test.ts` builds a state of `{hash}` per section of the synthetic fixture with `flattenDoc`, `splitSections` and `hashSection`, and no seed code. `planRun` on the fixture and that state sends no section. It outlives [Reference removal](#reference-removal).
- A unit test of Due count covers a due item, a new item ahead, an item with no record and a due own word.

## Exit checks

Each [exit criterion](../roadmap.md#stage-10-cutover) has one check. `close-stage` runs them.

| Criterion | Check |
|---|---|
| Every step of Cutover is done | The Import day issue records the output of steps 0 to 4. #899 records the resync of step 5 and the sync of step 6. Legacy retirement records the paused triggers. |
| Each day closed on its condition of step 7 | The Import day issue records zero differences in step 3 and matching counts in step 4. #899 records the sent list of the sync after the resync. |
| The cleanup issues are closed | #6 and #7 are closed. #899 removes the link day tools and is closed. |

## Open checks

- Before the import day, the operator confirms that the legacy reminder does not run, or turns it off with the switch on the legacy page.
  `docs/legacy-app.md` names a daily reminder. The remote-trigger list of 2026-11-30 holds no reminder trigger.
- Before the import day, the owner names the claude.ai click path that pauses and resumes a trigger. It is the fallback of step 7 and of Rollback.
- The production legacy app differs from `legacy/index.html`, per [Notes](../legacy-app.md#notes). Step 1 and Rollback rely on its Export view and backup import.
- Where the operator reads the sent sections of a sync run comes from the Stage 8 spec, per [Handoffs](#handoffs). Step 6 names that place before the link day.

## Sources

- https://cloud.google.com/sdk/gcloud/reference/firestore/backups/list (`gcloud firestore backups list`)
- https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases (`pointInTimeRecoveryEnablement`)
- https://firebase.google.com/docs/cli (`firebase firestore:delete`)
