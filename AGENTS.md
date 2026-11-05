# RepENtitor

## Project
RepENtitor is a public English practice service. Anyone signs up, fills a profile and links a lesson source.
The app turns the lesson notes into vocabulary, corrections, grammar and exercises with spaced repetition.
An admin manages accounts, costs and reports. The first lesson source is a Google Doc kept by a tutor.
The app is migrating from a single-file claude.ai artifact (`app/index.html`) to a standalone app.
Read before working:
- `docs/status.md`: current progress. Read it first.
- `docs/architecture.md`: target architecture, decisions and work plan. It is the source of truth.
- `docs/legacy-app.md`: features and data model of the current app. It is the port target.
- `docs/migration.md`: cutover plan.

## Stack
This is the only list of technologies in the repo. Each library is installed in the stage that first uses it.
- App: TypeScript, React with Vite and `vite-plugin-pwa`, ICU MessageFormat, zod.
- Firebase: Firestore, Auth with Identity Platform, App Check with reCAPTCHA Enterprise, Hosting, Cloud Functions, FCM, Performance Monitoring.
- Google Cloud: Cloud Logging, Error Reporting, Cloud Monitoring, Secret Manager, Cloud Scheduler, Cloud Tasks, Pub/Sub budget notifications.
- APIs: the Claude API through `@anthropic-ai/sdk`, the Docs API through `@googleapis/docs`, the Drive API, Google Picker.
- Build: npm workspaces, TypeScript strict with a shared `tsconfig.base.json`, Biome, knip.
- Tests: Vitest with `@vitest/coverage-v8`, Testing Library with `user-event` and `jsdom`, `@firebase/rules-unit-testing`, Playwright, axe, Lighthouse CI, Firebase emulators.
- Delivery: GitHub Actions with Workload Identity Federation, gitleaks, commitlint, Dependabot, release-please.
- Agent tooling: superpowers, code-review, security-guidance, Impeccable.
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
- Check `git diff --cached` before every commit.
- Write code, comments, docs, tests, fixtures, commits and PRs in English. Only UI locale catalogs hold other languages.
- Add a code comment only where the code cannot say it, such as a hack or workaround.
- UI text lives in message catalogs from the first view. The catalogs are `en` and `pl`.
- A new UI language is a new catalog file. Components never hard-code a UI string.
- Generated explanations for the learner follow the `nativeLanguage` field of the learner profile.
- Docs and comments describe the system factually. Use no promotional or author-referential language.
- Never add AI attribution anywhere: commits, PRs, issues, docs, code or comments.
- Write an ADR in `docs/adr/` only for a decision that is hard to reverse and has real alternatives. Other decisions go into `docs/architecture.md`.
- Keep this file short.
- Work in stages from `docs/architecture.md`. Use one branch and one PR per stage. Plan first, then code.
- A docs-only PR between stages is allowed. It needs its own issue.
- Every change passes lint, typecheck and tests. Show the evidence before calling work done.
- Firestore rules changes need emulator tests.
- Functions write content, except error reports, which the learner creates. Otherwise a learner writes only own profile, settings, progress, words and stats.
- Learning data lives under `students/{uid}`. Account settings live under `users/{uid}`.

## Main session
- At session start, read `docs/status.md` and `.claude/lessons.md`.
- Subagents never commit. An implementer brief drops the "Commit your work" step and asks for the changed files.
  The main session commits after showing the diff.
- Never give implementation work to a fork subagent.
- Branches: `<type>/<issue>-<slug>` or `stage-<N>-<slug>`.
  `finishing-a-development-branch` takes the PR option, then removes the worktree and the local branch.
- Before `gh pr create`: the `code-review` skill with its findings fixed, a commitlint title, a body that passes `gitleaks stdin`.
  A breaking change has `!` in the title, because release-please reads only squash titles.
- The PR body follows the template and has `Closes #N`. Verification evidence and the review record go into one PR comment.
- Every PR updates `docs/status.md`. Between stages a docs-only PR carries it and any new lesson.
- A milestone starts with its stage or its first issue. A one-time artifact gets a cleanup issue in the milestone that triggers its removal.
- A finding outside the stage's spec does not change the stage. It becomes an issue only when it is actionable and no document covers it.
