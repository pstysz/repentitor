# Roadmap

## Stage rules

- A stage holds its goal, scope as a list of deliverables, exit criteria, dependencies and deferred items.
- Mechanism and tool detail lives in the stage spec or in the file the stage links to.
- A stage spec links to the stage's exit criteria and does not copy them.
- Scope and exit criteria live only in this file.
- "Deferred" lists work that is out of the stage and picked up by a later stage.
- Each stage has one spec, `docs/superpowers/specs/stage-N-<slug>.md`, approved before any code. It stays as the design record of the stage.
- A task plan in `docs/superpowers/plans/` is removed in the PR that finishes the task.
- Each stage has one GitHub milestone `Stage N: <name>` from the start of the plan. Its work ships in as many PRs as it needs.
- Progress lives in the GitHub milestones, not here. This file changes only when the plan changes.
- A closed stage shrinks to its outcome and links to where its results are recorded.
- A check that fails becomes an issue or a superseding ADR before its stage continues.

## Stage order

The work runs in thirteen stages, in the order below.
The "Pipeline spike" stage tests the prompts on real notes before the lesson schema gets built upon.
The "Delivery" stage follows the "App MVP" stage, so every later stage ships through CI.
The "Cutover" stage follows the "Automation" stage, so sync runs automatically from its first day.

## Stage 0: Setup

- Done: the Firebase project runs on Blaze, the Docs API is enabled and the `doc-sync` service account exists.
  An email budget alert watches the budget of [ADR 0008](adr/0008-claude-api-cost-guards.md#budget-handler).
- Recorded facts: the database in [ADR 0002](adr/0002-firestore-location.md#decision), Doc access in [ADR 0009](adr/0009-google-doc-access.md#context), the sign-in free tier in [ADR 0006](adr/0006-auth-open-signup-and-admin.md#consequences).

## Stage 1: Core logic

- Goal: pure, tested logic in `packages/core` and the repository tooling.
- Scope:
  - The repetition algorithm ADR, [ADR 0012](adr/0012-repetition-algorithm.md), as the first task.
  - The mapping of legacy review states to the new entry state, with its test.
  - Answer checking, the FSRS scheduler, the review log record, session mix and stats.
    The session mix follows the model-graded exercise rule of [Cost guards](architecture.md#cost-guards).
  - `mergeProgress` per ADR 0007, with the test of the [Data stage spec](superpowers/specs/stage-3-data.md#tests).
  - Split, hash, the zod lesson schema and the `crossword` builder.
  - Vitest, coverage, basic CI and `npm run check`.
  - CI checks of the PR title and the PR body.
  - Dependabot and an `npm audit` workflow.
  - Biome rules, strict `tsconfig.base.json` flags, knip, and the editor and Node version files.
  - A docs link check.
  - Hook tests and an agent format hook.
  - A branch review with a verdict per acceptance criterion.
  - The tool settings are in the [Core logic stage spec](superpowers/specs/stage-1-core-logic.md).
- Exit criteria: `npm run check` passes locally and in CI.
  Answer checking and the stats counters match the legacy app on the synthetic fixtures.
  The legacy review-state mapping test passes on the synthetic legacy review-state fixture.
  The same test shows that every mapped entry keeps its legacy due date.
  ADR 0012 is accepted.
- Dependencies: none.
- Deferred: none.

## Stage 2: Pipeline spike

- Goal: the prompts and the lesson schema are proven on real notes before other stages depend on them.
- Scope:
  - A CLI that runs real notes through the prompts and reports the output and the cost.
  - The Doc flatten, built and tested against one real Doc export.
  - Private fixtures in the gitignored `private/` folder. They never enter git.
  - The Anthropic API key and its console spend limit of [ADR 0008](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits).
- Exit criteria: the CLI processes the real export end to end.
  Each section's output passes the zod lesson schema, or the failure is recorded.
  The report gives tokens and cost per section and per model, compared with the estimate of [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md#context).
  Findings that change the lesson schema or a prompt are recorded before the "Data" stage.
- Dependencies: the "Setup" and "Core logic" stages.
- Deferred: none.

## Stage 3: Data

- Goal: the database model and rules for many learners, proven on the emulator.
- Scope:
  - The data model with per-lesson progress, per [ADR 0007](adr/0007-data-model.md).
    The [stage spec](superpowers/specs/stage-3-data.md) holds its mechanisms.
  - Rules for many learners and the `admin` claim, with emulator tests.
  - The trial import into the emulator, step 1 of [Before cutover](migration.md#before-cutover).
  - A JSON export script.
  - The onboarding batch of the [Data stage spec](superpowers/specs/stage-3-data.md#onboarding-and-consent).
  - A CI job on the Firestore emulator with Java and the emulator cache.
  - `.claude/rules/data.md` for `firestore.rules`, `functions/**` and `tools/**`. It links to the stage spec.
- Exit criteria: emulator rule tests pass for learner writes, function-only content, uid-keyed content reads and the `admin` claim.
  The trial import runs twice with the same result. The import accepts the export script's output.
- Dependencies: the "Core logic" and "Pipeline spike" stages.
- Deferred: none.

## Stage 4: App MVP

- Goal: a learner signs up, onboards and trains on seeded content in the PWA.
- Scope:
  - Sign-up, onboarding, profile, `en` and `pl` UI, lessons, training and progress.
  - Identity Platform with Google sign-in.
  - App Check with reCAPTCHA Enterprise in monitor mode, per the [ADR 0010 follow-up](adr/0010-app-check-and-consent.md#consequences).
    Enforcement follows in the "Platform" stage as "Full App Check".
  - The minimum age confirmation of [ADR 0011](adr/0011-privacy-and-data-rights.md#other-rules) at onboarding.
  - A design step with mockups for owner review, before any view code.
  - `DESIGN.md` with palette, type scale, spacing and named anti-patterns.
  - Styling, router, accessible primitives and message catalog libraries, see [Stack](architecture.md#stack).
  - PWA shell, offline cache, client error handler and performance monitoring.
  - Telemetry counters: the onboarding funnel, sessions by training mode, answers by exercise type and outcome.
    They also count hint use, "ask Claude" use and reports.
  - Seeded content with a sync stub until the "Claude integration" stage.
  - README screenshots and CI badge.
  - The cookie and storage inventory of [ADR 0010](adr/0010-app-check-and-consent.md#consequences), with App Check and Performance Monitoring loaded.
- Exit criteria: the owner approved the mockups, and `DESIGN.md` exists.
  The cookie inventory is recorded, and it feeds issue #15.
  It settles the [ADR 0010 follow-up](adr/0010-app-check-and-consent.md#consequences) before App Check and Performance Monitoring ship.
  A Playwright path takes a fresh account to a first exercise at phone width.
  Offline training queues writes that sync on reconnect.
  A component test shows a card meeting the reaction time of [Non-functional requirements](architecture.md#non-functional-requirements).
  `/impeccable audit` ran once at the end.
- Dependencies: the "Data" stage.
- Deferred: none.

## Stage 5: Delivery

- Goal: every release reaches production through CI, with a preview per PR.
- Scope:
  - Production deploy from CI, PR previews, Playwright smoke paths and release-please.
  - The CI deploy through Workload Identity Federation, see [Repository and delivery](architecture.md#repository-and-delivery).
  - release-please in manifest mode with one root package.
  - release-please PRs with a GitHub App token, see [Repository and delivery](architecture.md#repository-and-delivery).
  - axe checks in the Playwright paths.
  - Lighthouse CI with a PWA assertion.
  - `SECURITY.md`.
- Exit criteria: a PR gets a preview deploy. Smoke paths and axe checks pass in CI.
  Lighthouse CI asserts the PWA criteria and the returning load time of [Non-functional requirements](architecture.md#non-functional-requirements) on a 4G profile.
  Merging the release PR tags a version, writes the changelog and deploys production.
- Dependencies: the "Setup" and "App MVP" stages.
- Deferred: none.

## Stage 6: App complete

- Goal: the remaining learner tools of the legacy app.
- Scope:
  - My words, hard items, progress charts, export, settings and the report form.
  - Push reminders in the learner's timezone.
- Exit criteria: component tests check each tool against its behaviour in [legacy-app.md](legacy-app.md).
  The export holds every collection of the account.
  A reminder arrives at the set time on Android and on an iOS Home Screen app.
- Dependencies: the "App MVP" and "Delivery" stages.
- Deferred: none.

## Stage 7: Claude integration

- Goal: the lesson pipeline and the interactive model features run within the cost guards.
- Scope:
  - The pipeline library and CLI, built from the spike, with structured outputs.
    The [stage spec](superpowers/specs/stage-7-claude-integration.md) holds its mechanisms.
  - The EU log bucket of ADR 0011, before the first function writes logs.
  - Profile-aware prompts as versioned files, the model split fallback and the import cap.
  - A zod schema per model output. Golden tests on recorded responses.
  - The Doc link flow of ADR 0009, with the steps in the [Claude integration stage spec](superpowers/specs/stage-7-claude-integration.md#doc-link).
  - The Doc link proof of the [ADR 0009 follow-up](adr/0009-google-doc-access.md#consequences), also on a Doc whose editors cannot share.
  - Interactive features: level 2 hints, "ask Claude", sentence grading and word suggestions.
  - The level suggestion.
  - Per-learner and global cost guards, the burst limit and model call logs, per the [Claude integration stage spec](superpowers/specs/stage-7-claude-integration.md#cost-guard).
- Exit criteria: golden tests pass for each allowlisted model.
  The Doc link proof passes. If it fails, the [fallback of ADR 0009](adr/0009-google-doc-access.md#fallback) applies.
  The CLI imports a synthetic source end to end. Only changed sections reach the model.
  Each interactive feature returns a schema-valid answer in an emulator test.
  The level suggestion never overwrites the learner's level.
  A request over a limit is rejected and logged.
  A golden test shows that the pipeline prompt drops personal content, per [ADR 0011](adr/0011-privacy-and-data-rights.md#people-named-in-the-notes).
- Dependencies: the "Setup", "Pipeline spike", "Data" and "App MVP" stages.
- Deferred: none.

## Stage 8: Automation

- Goal: sync, reports and backups run without the operator.
- Scope:
  - Scheduled sync per learner with the lease and the dead-letter path of [Sync runs](architecture.md#sync-runs).
  - The reports trigger, with sanitized issues for reports that need a code fix, per [Error reports](architecture.md#error-reports).
  - The Firestore backup schedule of [ADR 0007](adr/0007-data-model.md#bounds).
  - Structured logs and email alerts.
  - A silent failure alert. It fires when a sync's Doc read returns an error, an empty body or no sections.
  - A check of what the Docs API returns after the share with `doc-sync` is revoked.
- Exit criteria: a source edit reaches the app after the next scheduled run.
  A test raises the silent failure alert for each of its three cases.
  The Docs API response to a revoked share is recorded, and that response raises the alert.
  A source that reaches the failure limit of [Sync runs](architecture.md#sync-runs) appears in the dead-letter list and leaves the schedule.
  A report gets a content patch, or a code-fix report lands in the approval queue.
  A restore test rebuilds progress from one scheduled backup.
  An injected function error sends an alert email. Logs follow the [logging rule](adr/0011-privacy-and-data-rights.md#other-rules) of ADR 0011.
- Dependencies: the "Claude integration" and "App complete" stages.
- Deferred: none.

## Stage 9: Platform

- Goal: the operator controls accounts, costs and health from the admin panel.
- Scope:
  - Admin panel with Health and Telemetry, audit log, registration switch.
    The [stage spec](superpowers/specs/stage-9-platform.md) holds its mechanisms.
  - A Statistics tab: daily and weekly active learners, new accounts, model requests, and cost in total and per learner.
  - Health shows recent errors, failed syncs, model failures and the status of Anthropic, Docs API and FCM calls.
  - A list of all reports with their outcome.
  - Block an account, account deletion, per-learner limit override, a global switch for model features, model per task class.
  - The admin recovery script of [Roles](architecture.md#roles).
  - Lesson regeneration after a prompt change, per [Prompt versions](architecture.md#prompt-versions).
  - Full App Check, uptime check, maintenance mode, budget hard stop.
  - The Pub/Sub topic for Google Cloud budget notifications.
  - The design of the items [Open until the Platform stage spec](adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec) of ADR 0008.
- Exit criteria: every admin action writes an audit entry.
  Emulator tests cover each open cost accounting item of ADR 0008.
  A blocked account loses sessions but keeps data.
  After the second pass, a deleted account leaves no document with its uid.
  A limit override and a model change apply. A closed switch rejects a sign-up.
  App Check rejects unattested calls to Firestore and every function.
  The admin creates a sanitized issue from the queue.
  On a scratch project, a budget message triggers maintenance mode, the hard stop and a restore.
  The `hardStop` emulator test of the [ADR 0008](adr/0008-claude-api-cost-guards.md#consequences) follow-ups passes.
- Dependencies: the "Automation" and "App complete" stages.
- Deferred: none.

## Stage 10: Cutover

- Goal: the operator's legacy data becomes the first account, and the legacy app retires.
- Scope:
  - Every step of [Cutover](migration.md#cutover) in [migration.md](migration.md).
  - The [Rollback](migration.md#rollback) path.
- Exit criteria: every step of [Cutover](migration.md#cutover) is done, and the condition of its step 7 held.
  The milestone's cleanup issues are closed.
- Cleanup issues: one for step 7 of [Cutover](migration.md#cutover).
  One that removes `app/index.html` and `sync/*.md` when the [Rollback](migration.md#rollback) window ends.
- Dependencies: the "Automation" and "Delivery" stages.
- Deferred: none.

## Stage 11: Public launch

- Goal: anyone can sign up at `<APP_DOMAIN>` and train.
- Scope:
  - The domain, the privacy policy and the terms.
  - The legal check of the reCAPTCHA cookie, issue #15.
  - The data processing terms of [ADR 0011](adr/0011-privacy-and-data-rights.md#processor-agreements).
  - Open registration and cost monitoring.
  - The Google OAuth consent screen moves to production status, per the test user cap in [ADR 0009](adr/0009-google-doc-access.md#context).
    The same consent screen serves Google sign-in and the Picker.
- Exit criteria: a fresh test account signs up at `<APP_DOMAIN>`, links a synthetic Doc and finishes a session.
  The Google OAuth consent screen is in production status.
  The operator has reviewed the privacy policy and the terms.
  The operator has accepted the Google and Anthropic data processing terms.
  A test model call shows the same cost in the admin panel and in the Anthropic console.
- Dependencies: the "Platform", "Cutover" and "Delivery" stages.
- Deferred: none.

## Stage 12: Publish the repository

- Goal: the repository becomes public with its protections switched on.
- Scope: the checklist that makes the repository public.
  - GitHub support purges the objects from before the history cleanup.
  - Rulesets and required checks protect `main`.
  - Secret scanning and push protection are on.
  - Keys are rotated.
  - `CONTRIBUTING.md` points at `AGENTS.md`.
  - The owner switches the repository visibility to public.
- Exit criteria: every issue of the milestone is closed and the repository is public.
- Dependencies: the "Public launch" stage.
- Deferred: none.
