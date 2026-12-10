# Migration and cutover

The new app runs next to the legacy app. The legacy app stays the source of truth until the Cutover stage.
The legacy app runs on its own database. Its data becomes the operator's account in the new app.

## Before cutover
1. Run a trial migration of a local, untracked copy of the real lessons into the Firestore emulator.
2. Test the app on the migrated data.
3. Write an import script in `tools/` that uses the Admin SDK.
4. Make the import idempotent and give it a dry-run mode. An idempotent import can run again after a fix.
   A rerun keeps the stored copy on a tie, so a mapping fix shows up as `keptDiffers` in the dry run.
   Then the rerun starts after the imported documents of the account are deleted or restored with point-in-time recovery.
5. The import accepts the live legacy export by `schemaVersion` and shape, not by its format id.
   It maps an item or grammar `source` outside the [lesson schema](specs/core-logic.md#lesson-schema) values to `tutor`.
   It renames the `pl` field of items and `translate` exercises to the `native` field of the [lesson schema](specs/core-logic.md#lesson-schema).
   It gives an item without an `alt` field an empty `alt` list, as the legacy app reads it.
   It drops an empty `accept` list of a `choice` exercise, as the legacy app checks a choice only against `answer`.
   It drops an empty `context` of an item, as the legacy app reads it.
6. The legacy data becomes the operator's account. Its content and progress move to `learners/{uid}` of that account.
   The import rebuilds the days before 2026-11-02 once from the per-entry answers and stores them with `approx`.
   It copies the stored legacy days from 2026-11-02 on into the stats months.
7. The import keeps the legacy lesson and item ids, so imported progress stays attached to its items.
8. The import reads the operator's Doc from a saved `documents.get` response, flattens it with `flattenDoc` and splits it with the core splitter.
   It reads the Doc's Drive `modifiedTime` from a saved `files.get` response. The operator saves both on the import day, per the [Cutover stage spec](specs/cutover.md#source-seed).
   Each section maps to its imported lesson by its heading text, not by its number.
   `# Lesson N` and `# HOMEWORK N` share numbers, so a number alone is ambiguous.
   The import seeds hashes only when the Doc's Drive `modifiedTime` lies at least 1 hour before `sync.lastSyncAt` of the legacy export and `sync.lastResult` is `ok` or `no-changes`.
   The legacy job reads the Doc minutes before it writes `sync.lastSyncAt`, so the margin covers an edit during that run.
   Then each mapped section gets the hash of its flattened text.
   The legacy hashes are not compared, because `documents.get` cannot rebuild their text.
   The legacy job hashed Markdown from the Drive connector of the legacy app. It escapes Markdown characters and numbers some lists.
   On 2026-11-19 a real `documents.get` export gave 68 lists an unspecified glyph type and start number 1, with no field that sets their kind.
   The connector showed 28 of them numbered and 40 as bullets, so at most 12 of 25 legacy hashes could match.
   Without seeded hashes, every section would be new to the first sync and lose its imported progress.
   So when the condition above fails, the import stops and writes nothing.
   The import writes a source document with a state for every section and no Doc link.
   A state holds the seeded hash. A section with no imported lesson gets a state with no hash.
9. At the start of each stage of [Release A](roadmap.md#releases), the main session maps the real legacy export per step 5, then runs it through `lessonSchema` and `importLegacyEntry`.
   The legacy data grows until cutover, so a new failure can appear in any stage.
   The run records only the counts and kinds of failures.
   Each new kind of failure becomes an issue.
10. The import drops a legacy entry whose item or exercise is not in its lesson.
    The legacy app never trains such an entry or counts it as due or hard.
    The dry run reports how many entries it dropped.
    The day rebuild of step 6 above still reads their answers, as the legacy stats do.
    The import also drops a hard flag on an entry with no answers, per the [legacy mapping](specs/core-logic.md#legacy-mapping).
    The dry run reports how many flags it dropped.
    The verify mode expects no flag on such an entry.
11. Point-in-time recovery and the daily backup schedule of [ADR 0007](adr/0007-data-model.md#bounds) are on early enough that a scheduled backup exists on the import day.
12. A replay function in core rebuilds the memory state from the review log, per [ADR 0014](adr/0014-repetition-algorithm.md#review-log).
    A test covers it.
13. The import has a verify mode. Step 3 of [Cutover](#cutover) runs it.

## Cutover
The cutover runs on two days.
The import day runs steps 0 to 4 and closes on steps 3 and 4. It needs no stage.
The link day runs steps 5 and 6 after the "Automation" stage deploys. It closes on step 6.
Until the link day, new tutor lessons do not reach the new app. Doc edits made meanwhile reach it at the first sync of step 6.

0. Check that point-in-time recovery is on and that at least one scheduled backup exists.
   Check that the operator's account holds no lesson, progress, stats, review log or source and that the Doc is not linked.
   A test link from an earlier stage can leave such data. Step 0 always deletes it, and an import dry run then confirms the empty account.
1. Take a final export of the legacy data. From then on the operator does not answer in the legacy app.
   The last legacy sync before the export starts at least 1 hour after the last Doc edit and ends `ok` or `no-changes`, so the import seeds hashes per step 8 of [Before cutover](#before-cutover).
   A section without a seeded hash is new to the first sync. It gets no previous JSON and new entry ids, so its imported progress detaches.
   When that sync timing fails, the import stops, per step 8 of [Before cutover](#before-cutover). The operator waits for the next legacy sync and takes a new export.
2. Import that export into production. The import also writes the seeded source document.
3. Right after the import, run the verify mode of the import on that same export.
   It compares every entry of the export with what the import stored, not with a second run of the mapping.
   It compares the due date, the hard flag, the day totals from 2026-11-02 on and the counts per collection.
   The days before 2026-11-02 are rebuilt, so it checks only that each of them carries `approx`.
   Own words and the entries that step 10 of [Before cutover](#before-cutover) drops count as expected drops, not as differences.
   The [data spec](specs/data.md#word-pages-hard-flags-and-level) states that the import brings no own words.
   The step ends when the verify mode reports zero differences.
4. Compare the due count both apps show on that same export. This check runs outside the import code.
   The legacy count includes entries never answered when their legacy due date has passed, entries with no record and due own words.
   Subtract the due own words.
   Compare the rest with due plus new of the new app.
   Take from the new count the imported new entries whose due date is still ahead.
5. Link the operator's Doc through the flow of [ADR 0009](adr/0009-google-doc-access.md).
   The link fills the seeded source document, which keeps its hashes per the [link invariants](adr/0009-google-doc-access.md#link-invariants).
   So the first sync skips every seeded section.
6. Run the first sync. Check that it sends only the sections without a seeded hash and the sections the tutor changed after the export.
   The list of sent sections is fixed before the first model call. So the check does not wait for the batch to end.
7. Close each day.
   The import day closes when step 3 reports zero differences and the due counts of step 4 match.
   Then disable the legacy scheduled jobs. The legacy app becomes read-only, as [Read-only legacy app](#read-only-legacy-app) describes.
   The link day closes when the sync of step 6 sent only the sections named there.

Steps 3 and 4 compare one snapshot. This one comparison replaces a dual run.
Both apps read the same data, so a mismatch points at the import or the port, not at later answers.
A dual run would need the operator to answer every card in two apps.

## Rollback
Rollback is possible only within the first day after the import day closes.
It restores the legacy data from the final export of step 1 and re-enables the legacy jobs. The operator answers in the legacy app again.
It also deletes the imported data of the operator's account in the new app, and its Doc link when the link day has run, as step 0 does. So the sync stops, and a retry starts from an empty account.
The legacy app comes back first. With a Doc link, the delete waits until the source holds no batch and runs right after a sync run, so no cost reservation stays open.
Answers given in the new app after the import are lost, so a later rollback costs more than it saves.
After the first day the new app is the only source of truth.

### Final export
The final legacy export of step 1 is kept for good, outside the repository.
It has two private copies: a local copy and one on the operator's cloud drive.
It is the base of the forward fix.
It is the operator's own file outside the service.
So the [retention table](adr/0011-privacy-and-data-rights.md#retention) of ADR 0011 does not cover it.

### Forward fix
After the first day, a mapping fault is fixed forward.
The corrected mapping runs again on the final export.
Then the review log records written after the import are replayed.
The fix rewrites only the memory state of each entry. Hard flags, own words and stats written after the import stay.
The limits of the replay are in [ADR 0014](adr/0014-repetition-algorithm.md#review-log).

### Read-only legacy app
The legacy app stays read-only for 30 days after the import day closes.
Its scheduled jobs are off.
The operator opens it only to compare schedules, never to answer.
Then it retires. Its error reports are saved beside the final export, which does not hold them.
Then the artifact is deleted with its database.
