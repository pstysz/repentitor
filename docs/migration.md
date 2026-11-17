# Migration and cutover

The new app runs next to the legacy app. The legacy app stays the source of truth until the Cutover stage.
The legacy app runs on its own database. Its data becomes the operator's account in the new app.

## Before cutover
1. Run a trial migration of a local, untracked copy of the real lessons into the Firestore emulator.
2. Test the app on the migrated data.
3. Write an import script in `tools/` that uses the Admin SDK.
4. Make the import idempotent and give it a dry-run mode. An idempotent import can run again after a fix.
5. The import accepts the live legacy export by `schemaVersion` and shape, not by its format id.
   It maps an item or grammar `source` outside the [lesson schema](specs/core-logic.md#lesson-schema) values to `tutor`.
   It renames the `pl` field of items and `translate` exercises to the `native` field of the [lesson schema](specs/core-logic.md#lesson-schema).
6. The legacy data becomes the operator's account. Its content and progress move to `learners/{uid}` of that account.
   The import rebuilds the days before 2026-11-02 once from the per-entry answers and stores them with `approx`.
   It copies the stored legacy days from 2026-11-02 on into the stats months.
7. The import keeps the legacy lesson and item ids, so imported progress stays attached to its items.
8. The import splits the operator's Doc with the core splitter and hashes each section.
   Each section maps to its imported lesson by its heading text, not by its number.
   `# Lesson N` and `# HOMEWORK N` share numbers, so a number alone is ambiguous.
   The import seeds a hash only for a section whose current Doc text matches the imported lesson's source text.
   Any other section is new to the first sync, which regenerates it at admin cost.
   This is a one-time operator event.
   The import writes a source document with the seeded hashes and no Doc link.

## Cutover
All steps run on one day.
1. Take a final export of the legacy data.
2. Import that export into production. The import also writes the seeded source document.
3. Right after the import, compare the due counts of both apps on that same export.
4. Verify a few spaced repetition records.
5. Link the operator's Doc through the flow of [ADR 0009](adr/0009-google-doc-access.md).
   The link fills the seeded source document, which keeps its hashes per the [link invariants](adr/0009-google-doc-access.md#link-invariants).
   So the first sync skips every seeded section.
6. Run the first sync. Check that it generates only the sections the tutor changed after the export.
7. If the due counts match and the sync generated only those sections, cut over the same day.
   Disable the legacy scheduled jobs and the legacy artifact.

The single comparison on one snapshot replaces a dual run.
Both apps read the same data, so a mismatch points at the import or the port, not at later answers.
A dual run would need the operator to answer every card in two apps.

## Rollback
Rollback is possible only within the first day after cutover.
It restores the legacy data from the final export of step 1 and re-enables the legacy jobs and artifact.
Answers given in the new app after cutover are lost, so a later rollback costs more than it saves.
After the first day the new app is the only source of truth.
