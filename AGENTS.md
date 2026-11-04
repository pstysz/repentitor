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
- Runtime: TypeScript, React with Vite and `vite-plugin-pwa`, Firebase (Firestore, Auth with Identity Platform, App Check, Hosting, Cloud Functions, FCM, Performance Monitoring), Cloud Logging, Error Reporting, Cloud Monitoring, Secret Manager, the Claude API through `@anthropic-ai/sdk`, `@googleapis/docs`, zod.
- Tooling: npm workspaces, TypeScript strict with a shared `tsconfig.base.json`, Biome, knip, Vitest with `@vitest/coverage-v8`, Testing Library with `user-event` and `jsdom`, `@firebase/rules-unit-testing`, Playwright, Firebase emulators, GitHub Actions, gitleaks, commitlint, Dependabot, release-please.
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
- Record every decision as an ADR in `docs/adr/`.
- Keep this file short.
- Work in stages from `docs/architecture.md`. Use one branch and one PR per stage. Plan first, then code.
- Every change passes lint, typecheck and tests. Show the evidence before calling work done.
- Firestore rules changes need emulator tests.
- Functions write content, except error reports, which the learner creates. Otherwise a learner writes only their own profile, settings and progress.
- Keep the data model multi-student ready. Content lives under `students/{studentId}`. Progress lives under `users/{uid}`.

## Main session
- At session start, read `docs/status.md` and `.claude/lessons.md`.
- The main session commits each task after showing the diff. Subagents never commit.
- When dispatching an implementer, drop the "Commit your work" step of the superpowers template. Ask for a list of changed files instead.
- Never give implementation work to a fork subagent, because a fork inherits the whole conversation.
- `finishing-a-development-branch` always takes the PR option. After the merge, remove the worktree and the local branch.
- Name branches `<type>/<issue>-<slug>` or `stage-<N>-<slug>`. An issue's PR body has `Closes #N`.
- A breaking change has `!` in the PR title, because release-please reads only squash titles.
- Update `docs/status.md` at the end of every session and in every PR.
- Before `gh pr create`, run the `code-review` skill on the branch and fix its findings. The title passes commitlint and the body passes `gitleaks stdin`.
- The PR body follows the template. Dry-run evidence and the review record go into one PR comment.
- Create a cleanup issue for every one-time artifact. Put it in the milestone whose end triggers the removal.
- A bug, idea or review finding outside the running stage's spec becomes an issue. It does not change the stage.
