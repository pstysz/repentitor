# Migration and cutover

New app is built next to the old one; old one stays the source of truth until cutover.

## Before cutover
1. Trial migration of lessons (`seed/`) into the Firestore emulator; app tested on it.
2. Export of the old DB is done from Cowork/claude.ai (only it can read the artifact DB): Claude reads it and writes JSON to `tools/import/` (gitignored – contains personal progress).
3. `tools/` import script (Admin SDK) maps old paths to the new model, idempotent, dry-run mode.

## Cutover day
1. Final export: lessons, reports, progress (srs, days, hard, words, meta/status).
2. Import into production Firestore; verify counts and a few SRS records.
3. Repoint the Claude sync and reports jobs to the new content API (update their prompts; token in the job environment, never in the repo).
4. Disable the Claude reminder job; Cloud Function + FCM takes over.
5. Old page: "moved" banner, read-only archive.

Rejected: big-bang switch, starting progress from zero.
