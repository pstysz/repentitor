# RepENtitor (en-tutor)

English review app for a Polish learner. Lesson notes come from a tutor's Google Doc; the app turns them into vocabulary, corrections, grammar and exercises with spaced repetition.

Status: migrating from a single-file claude.ai artifact (`app/index.html`, legacy) to a standalone app. Read before working:
- `docs/architecture.md` – target architecture, decisions, work plan (source of truth)
- `docs/legacy-app.md` – features and data model of the current app (port target)
- `docs/migration.md` – cutover plan
- `docs/status.md` – current progress; read first, update at the end of every stage

## Stack (target)
TypeScript, React + Vite (PWA), Firebase (Firestore, Auth, Hosting, Cloud Functions, FCM), npm workspaces monorepo, Vitest, Testing Library, Playwright, GitHub Actions.

## Layout (target)
- `packages/core` – pure logic and types (answer checking, SRS, stats)
- `app` – PWA
- `functions` – Cloud Functions (Claude API proxy, content API, reminders)
- `firestore.rules`, `firestore.indexes.json`, `firebase.json`
- `seed/` – lesson JSON (schemaVersion 1), `tools/` – admin scripts, `sync/` – prompts of the Claude jobs
- `app/index.html` – legacy artifact, reference only; do not extend

## Rules
- Never commit secrets or private links: Google Doc IDs (`<GOOGLE_DOC_ID>`), artifact URLs (`<ARTIFACT_URL>`), API keys, service accounts, `.env*`. Check `git diff --cached` before every commit.
- Code comments only where code is not self-explanatory (hacks, workarounds). English only in code and comments.
- UI text and explanations for the learner are in Polish.
- Work in stages from `docs/architecture.md`; one branch + PR per stage; plan first, then code.
- Every change: lint, typecheck, tests pass. Firestore rules changes need emulator tests.
- Data model must stay multi-student ready (`students/{studentId}` content, `users/{uid}` progress).
- Keep this file short; decisions go to `docs/`.
