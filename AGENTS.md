# RepENtitor

## Project
RepENtitor is a public English practice service. Anyone signs up, fills a profile and links a lesson source.
The app turns the lesson notes into vocabulary, corrections, grammar and exercises with spaced repetition.
An admin manages accounts, costs and reports. The first lesson source is a Google Doc kept by a tutor.
The app is migrating from a single-file claude.ai artifact (`app/index.html`) to a standalone app.
Read before working:
- `docs/status.md`: current progress.
- `docs/architecture.md`: target architecture, decisions and work plan. It is the source of truth.
- `docs/legacy-app.md`: features and data model of the current app. It is the port target.
- `docs/migration.md`: cutover plan.
- `docs/glossary.md`: glossary of project terms and the synonyms to avoid.

## Stack
This is the only list of technologies in the repo. Each library is installed in the stage that first uses it.
- App: TypeScript, React with Vite and `vite-plugin-pwa`, ICU MessageFormat, zod.
- Firebase: Firestore, Auth with Identity Platform, App Check with reCAPTCHA Enterprise, Hosting, Cloud Functions, FCM, Performance Monitoring.
- Google Cloud: Cloud Logging, Error Reporting, Cloud Monitoring, Secret Manager, Cloud Scheduler, Cloud Tasks, Pub/Sub budget notifications.
- APIs: the Claude API through `@anthropic-ai/sdk`, the Docs API through `@googleapis/docs`, the Drive API, Google Picker.
- Build: npm workspaces, TypeScript strict with a shared `tsconfig.base.json`, Biome, knip.
- Tests: Vitest with `@vitest/coverage-v8`, Testing Library with `user-event` and `jsdom`, `@firebase/rules-unit-testing`, Playwright, axe, Lighthouse CI, Firebase emulators.
- Delivery: GitHub Actions with Workload Identity Federation, gitleaks, commitlint, Dependabot, release-please.
- Agent tooling: superpowers, code-review, context-mode, Impeccable.
- Not added: state library, date library, Turborepo, chart library, MSW.

## Layout
- `packages/core`: pure logic and types (answer checking, SRS, stats)
- `app`: PWA
- `functions`: Cloud Functions (Claude API proxy, reminders, admin actions)
- `firestore.rules`, `firestore.indexes.json`, `firebase.json`
- `seed/`: synthetic lesson JSON (schemaVersion 1) and a profile fixture. `tools/`: admin scripts. `sync/`: prompts of the Claude jobs.
- `app/index.html`: legacy artifact. It is reference only, keeps its Polish UI and goes in "Cutover". Do not extend it.
- `.claude/rules/`: path-scoped rules. They load only when matching files are touched.

## Rules
- Never commit secrets or private links. This covers Google Doc IDs (`<GOOGLE_DOC_ID>`), artifact URLs (`<ARTIFACT_URL>`), API keys, service accounts and `.env*`.
- Write code, comments, docs, tests, fixtures, commits and PRs in English. Only UI locale catalogs hold other languages.
- UI text lives in message catalogs, see [UI languages](docs/architecture.md#ui-languages). Components never hard-code a UI string.
- Generated explanations for the learner follow the `nativeLanguage` field of the learner profile.
- Docs and comments describe the system factually. Use no promotional or author-referential language.
- Never add AI attribution anywhere: commits, PRs, issues, docs, code or comments.
- ADRs follow [ADR 0001](docs/adr/0001-record-architecture-decisions.md) and `.claude/rules/docs.md`.
- Work in stages from `docs/architecture.md`. One branch and one PR per stage. Plan first, then code.
- Every change passes lint, typecheck and tests. Show the evidence before calling work done.
- A docs-only PR between stages is allowed. It needs its own issue.

## Main session
- Commits, PRs, reviewer briefs, plans and lessons follow the `commit-changes` skill in `.claude/skills/`.
- Never give implementation work to a fork subagent.
- Branches: `<type>/<issue>-<slug>` or `stage-<N>-<slug>`. `finishing-a-development-branch` takes the PR option, then removes the worktree and the local branch.
- A one-time artifact gets a cleanup issue in the milestone that triggers its removal.
- A finding outside the stage's spec does not change the stage. It becomes an issue only when it is actionable and no document covers it.
