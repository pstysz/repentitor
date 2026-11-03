# Architecture (decided 2026-11-02)

The current app (claude.ai artifact + artifact database, see `legacy-app.md`) keeps running until cutover. The new app is independent of claude.ai.

## Decisions

### 1. Database: Firestore
Considered: artifact DB, Supabase, Cloudflare D1/Turso, CouchDB+PouchDB, MongoDB Atlas, DuckDB (analytics on exports only).
Why: the document model already exists (artifact DB API ≈ Firestore); realtime, offline, auth and FCM in one place; no servers.
Costs: Google lock-in, no SQL/joins, Cloud Functions need the Blaze plan.

### 2. Hosting and Claude features: Firebase Hosting (PWA) + Cloud Functions as Claude API proxy
Rejected: artifact as a Firestore frontend (external connections likely blocked), hybrid with two databases.
Consequence: Claude API billed separately (est. a few USD/month); key server-side only.
Open: Blaze vs Spark + Cloudflare Workers for the server part (recommendation: Blaze).

### 3. Frontend: TypeScript + React (Vite)
Rejected: plain TS, Svelte, Scala.js + Laminar.
Logic (answer checking, SRS, stats) is ported almost 1:1 from `app/index.html` into pure modules in `packages/core`.

### 4. Background jobs: split by nature
- Google Doc sync and error-report handling stay as scheduled Claude jobs (prompts in `sync/`). They write to Firestore through a narrow content API in a Cloud Function (content-only token, stored in the job's environment).
- Study reminders: scheduled Cloud Function + FCM push.
- Code fixes from reports: a Pull Request (CI deploys after merge). Content fixes go straight to the DB.
Rejected: everything in Cloud Functions (cost, loses agentic behaviour); everything as Claude jobs.

### 5. Auth: Firebase Auth with Google account, allowlist
One student now, structure ready for many:
- `students/{studentId}` – content (lessons, reports, meta)
- `users/{uid}` – private progress
- uid → studentId mapping in profile / custom claims; rules check membership
- a second student is added manually (script/console); no roles or invitations
Rejected: email link, anonymous auth; hardcoded single user; full roles with tutor view.

### 6. Repo and delivery
- GitHub, monorepo with npm workspaces: `packages/core`, `app`, `functions`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `seed/`, `tools/`, `docs/`.
- Tests in 4 layers: Vitest for core; rules on the Firestore emulator; components with Testing Library; 2–3 Playwright e2e on emulators.
- GitHub Actions: PR → lint, typecheck, tests, deploy to a Hosting preview channel. Merge to `main` → production deploy (hosting, functions, rules).
Rejected: GitLab, Jenkins, separate repos, minimal tests, manual deploy.

### 7. Migration: run in parallel, then cut over
See `migration.md`.

### 8. Claude API cost guards
1. Proxy only for signed-in allowlisted users.
2. Daily per-user request limit (e.g. 200, counter in Firestore).
3. Spend limit in Anthropic Console + budget alert in Google Cloud.
Models chosen per task (cheaper for hints/explanations, stronger for grading translations and generating sentences). Explanations cached in the DB.

## Work plan
Code written by Claude, reviewed by Paweł.

0. Paweł (~1 h): GitHub repo, Firebase project with budget alert, Claude API key with spend limit.
1. Monorepo skeleton, `packages/core` (logic port with types) + Vitest, basic CI – ~1 day.
2. Firestore model, rules + emulator tests, seed import – ~1 day.
3. React app: sign-in, port of views, PWA – ~3 days.
4. Cloud Functions: Claude proxy with limits, content API for Claude jobs, reminders + FCM – ~1.5 days.
5. CI/CD: PR previews, production deploy, e2e – ~0.5–1 day.
6. Migration and cutover – ~0.5–1 day.

Total ~8–9 days.
