# Migration and cutover

The new app runs next to the legacy app. The legacy app stays the source of truth until the Cutover stage.
The decision, the success criterion and the rollback live in [ADR 0011](adr/0011-migration-dual-run-rollback.md).

## Before cutover
1. Run a trial migration of a local, untracked copy of the real lessons into the Firestore emulator.
2. Test the app on the migrated data.
3. Write an import script in `tools/` that uses the Admin SDK.
4. Make the import idempotent and give it a dry-run mode.
5. The import accepts the live legacy export by `schemaVersion` and shape, not by its format id.
6. The legacy data becomes the operator's account. Its content and progress move to `students/{uid}` of that account.

## Cutover
1. Take a final export of the legacy data and import it into production.
2. Verify the counts and a few spaced repetition records.
3. Run both apps for two weeks.
4. Success: the three checks of the ADR hold.
5. Rollback: the old page stays read-only and the final export is kept.
6. After success, disable the legacy scheduled jobs and the legacy artifact.
