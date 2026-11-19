# Roadmap

## Stage rules

- A stage holds its goal, scope as a list of deliverables, exit criteria and dependencies.
- Mechanism and tool detail lives in the stage spec or in the file the stage links to.
- A stage spec links to the stage's exit criteria and does not copy them.
- Scope and exit criteria live only in this file.
- Each stage has one spec, `docs/specs/<subject>.md`, approved before any code. It stays as the design record of the stage.
- A task plan lives in its GitHub issue or in the gitignored `.superpowers/` folder. It is never committed.
- Each stage has one GitHub milestone `Stage N: <name>` from the start of the plan. Its work ships in as many PRs as it needs.
- A stage number is a stable id, not a position. A split keeps the number on one part, and the other part takes the next free number.
- Harness work has no stage milestone.
- Progress lives in the GitHub milestones, not here. This file changes only when the plan changes.
- A closed stage shrinks to its outcome and links to where its results are recorded.
- A check that fails becomes an issue or a superseding ADR before its stage continues.

## Releases

A release here is a set of stages that ends in a change for its learners. A version that release-please tags is not a release in this sense.
A stage starts when its dependencies are done, so stages without a dependency between them run in parallel.

- Release A, the operator's cutover from the legacy app: stages 2, 3, 4, 5, 6, 7, 8, 13, 14 and 15, then stage 10.
  Registration stays closed to all but the operator.
- Release B, other learners: stages 9 and 11.
  Registration opens to everyone when it ships, with the protections of [ADR 0006](adr/0006-auth-open-signup-and-admin.md) and [ADR 0008](adr/0008-claude-api-cost-guards.md).
- Stage 12 follows Release A and belongs to neither.

The "Pipeline spike" stage tests the prompts on real notes before the lesson pipeline is built upon.
The "Delivery" stage needs only a shell, so PR previews serve the views of the "App MVP" stage.

## Stage 0: Setup

- Done: the Firebase project runs on Blaze, the Docs API is enabled and the `doc-sync` service account exists.
  An email budget alert watches the budget of [ADR 0008](adr/0008-claude-api-cost-guards.md#budget-handler).
- Recorded facts: the database in [ADR 0002](adr/0002-firestore-location.md#decision), Doc access in [ADR 0009](adr/0009-google-doc-access.md#context), the sign-in free tier in [ADR 0006](adr/0006-auth-open-signup-and-admin.md#consequences).

## Stage 1: Core logic

- Done: `packages/core` holds tested answer checking, the FSRS scheduler, the legacy mapping, stats, the session mix and `mergeProgress`.
  It also holds the lesson split, hash and schema.
  `npm run check`, CI, Dependabot and hook tests guard the repository.
- Recorded results: the algorithm in [ADR 0012](adr/0012-repetition-algorithm.md), the mechanisms in the [Core logic stage spec](specs/core-logic.md).
  The exit criteria review is in [PR #86](https://github.com/pstysz/repentitor/pull/86). The PRs of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/2?closed=1).

## Stage 2: Pipeline spike

- Goal: the prompts and the lesson schema are proven on real notes before the lesson pipeline is built on them.
- Scope:
  - A CLI that runs real notes through the prompts and reports the output and the cost.
    The [stage spec](specs/pipeline-spike.md) holds its mechanisms.
  - The Doc flatten, built and tested against one real Doc export.
  - Private fixtures in the gitignored `private/` folder. They never enter git.
  - The Anthropic API key and its console spend limit of [ADR 0008](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits).
  - Thinking tokens and an effort setting for the lesson pipeline, measured on the same notes.
  - The Batch API and prompt caching, tested on the same notes.
  - A refusal stop reason, handled as a sync failure class.
  - The sync cost of a learner who stops training, and a proposed number of inactive days after which sync pauses.
- Exit criteria: the CLI processes the real export end to end.
  Each section's output passes the zod lesson schema, or its failure is recorded with the cause.
  The report gives tokens, thinking tokens and cost per section, per lesson and homework section, per model and per effort setting, compared with the estimate of [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md#context).
  The report gives the cost of the same run through the Batch API and with prompt caching.
  A response with a refusal stop reason is reported as a sync failure, not as a lesson.
  The report proposes the number of inactive days after which sync pauses, with the cost the pause saves.
  Findings that change the lesson schema or a prompt are recorded.
- Dependencies: the "Setup" and "Core logic" stages.

## Stage 3: Data

- Goal: the database model and rules for many learners, proven on the emulator.
- Scope:
  - The data model with per-lesson progress, per [ADR 0007](adr/0007-data-model.md).
    The [stage spec](specs/data.md) holds its mechanisms.
  - Rules for many learners and the `admin` claim, with emulator tests.
  - The trial import into the emulator, step 1 of [Before cutover](migration.md#before-cutover).
    The import script lives in `tools/import-legacy/`, because `.gitignore` ignores `tools/import/`.
  - The onboarding batch of the [Data stage spec](specs/data.md#onboarding-and-consent).
  - A CI job on the Firestore emulator with Java and the emulator cache.
- Exit criteria: emulator rule tests pass for learner writes, function-only content, uid-keyed content reads and the `admin` claim.
  The trial import runs twice with the same result. The import accepts the live legacy export, per step 5 of [Before cutover](migration.md#before-cutover).
  The lesson schema holds every schema change the "Pipeline spike" stage recorded.
- Dependencies: the "Core logic" stage. It runs in parallel with the "Pipeline spike" stage and closes after it.

## Stage 4: App MVP

- Goal: a learner signs up, onboards and trains on seeded content in the PWA.
- Scope:
  - Sign-up, onboarding, profile, `en` and `pl` UI, lessons, training and progress.
    The [stage spec](specs/app-mvp.md) holds its mechanisms.
  - Lesson search and the level 1 hint.
  - Identity Platform with Google sign-in.
  - The blocking sign-up function of [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision), with registration closed.
  - The `tools/` script of ADR 0006 that sets the `admin` claim on the operator's account.
  - App Check with reCAPTCHA Enterprise in monitor mode, per the [ADR 0010 follow-up](adr/0010-app-check-and-consent.md#consequences).
    Enforcement follows in the "Platform" stage as "Full App Check".
  - The minimum age confirmation of [ADR 0011](adr/0011-privacy-and-data-rights.md#other-rules) at onboarding.
  - A design step with mockups for owner review, before any view code.
  - `DESIGN.md` with palette, type scale, spacing and named anti-patterns.
  - Styling, router, accessible primitives and message catalog libraries, see [Stack](architecture.md#stack).
  - PWA shell, offline cache, client error handler and performance monitoring.
  - The offline follow-ups of [ADR 0004](adr/0004-react-vite-pwa.md#consequences): the count of unsynced answers, a sign-out warning with pending writes, a persistent storage request and the iOS instruction to add the app to the Home Screen.
  - Telemetry counters: the onboarding funnel, sessions by training mode, answers by exercise type and outcome.
    They also count hint use, "ask Claude" use and reports.
  - Seeded content with a sync stub until the "Automation" stage.
  - README screenshots and CI badge.
  - The cookie and storage inventory of [ADR 0010](adr/0010-app-check-and-consent.md#consequences), with App Check and Performance Monitoring loaded.
- Exit criteria: the owner approved the mockups, and `DESIGN.md` exists.
  The cookie inventory is recorded, and it feeds issue #15.
  It settles the [ADR 0010 follow-up](adr/0010-app-check-and-consent.md#consequences) before App Check and Performance Monitoring ship.
  On the emulator, a Playwright path takes a fresh account that registration admits to a first exercise at phone width.
  With registration closed, a new sign-up is rejected, and the operator's account signs in.
  Offline training queues writes that sync on reconnect.
  Sign-out with a queued write shows the warning before any data is cleared.
  The operator's account holds the `admin` claim.
  A Playwright test with CPU throttling shows a card meeting the reaction time of [Non-functional requirements](architecture.md#non-functional-requirements).
  The final `/impeccable audit` leaves no open P0 or P1 finding.
- Dependencies: the "Data" and "Delivery" stages.

## Stage 5: Delivery

- Goal: every version reaches production at `<APP_DOMAIN>` through CI, with a preview per PR.
- Scope:
  - Production deploy from CI, PR previews and release-please.
    The [stage spec](specs/delivery.md) holds its mechanisms.
  - The CI deploy through Workload Identity Federation, see [Repository and delivery](architecture.md#repository-and-delivery).
  - release-please in manifest mode with one root package.
  - release-please PRs with a GitHub App token, see [Repository and delivery](architecture.md#repository-and-delivery).
  - The domain `<APP_DOMAIN>` on Firebase Hosting, so the PWA, its storage and push subscriptions start on their final origin.
  - The EU log bucket of [ADR 0011](adr/0011-privacy-and-data-rights.md#retention), before the first function deploys.
- Exit criteria: a PR gets a preview deploy.
  Merging the release PR tags a version, writes the changelog and deploys production.
  Production serves the app at `<APP_DOMAIN>` over HTTPS.
  The default log sink routes to the EU log bucket.
- Dependencies: the "Setup" stage. A placeholder shell is enough.

## Stage 6: App complete

- Goal: the remaining learner tools of the legacy app.
- Scope:
  - My words, hard entries, progress charts, export, the Anki export, settings and the report form.
  - Push reminders in the learner's timezone.
- Exit criteria: component tests check each tool against its row of the [Parity table](legacy-app.md#parity).
  The export holds every collection of the account.
  A reminder arrives at the set time on Android and on an iOS Home Screen app.
- Dependencies: the "App MVP" and "Delivery" stages.

## Stage 7: Claude integration

- Goal: the Doc link and the interactive model features run in the app within the cost guards.
- Scope:
  - The Doc link flow of ADR 0009, with the steps in the [Claude integration stage spec](specs/claude-integration.md#doc-link).
  - The Doc link proof of the [ADR 0009 follow-up](adr/0009-google-doc-access.md#consequences), also on a Doc whose editors cannot share.
  - Interactive features: level 2 hints, "ask Claude", sentence grading, word suggestions, "Explain differently" and new sentences with hard entries.
    Each has a zod schema and golden tests, as in the "Lesson pipeline" stage.
  - Thinking tokens and an effort setting per interactive feature, measured as in the [Pipeline spike stage spec](specs/pipeline-spike.md#model-calls).
  - The level suggestion.
  - Per-learner and global cost guards, the burst limit and model call logs, per the [Claude integration stage spec](specs/claude-integration.md#cost-guard).
- Exit criteria: golden tests pass for each allowlisted model.
  The Doc link proof passes, or the [fallback of ADR 0009](adr/0009-google-doc-access.md#fallback) passes an emulator test.
  Each interactive feature returns a schema-valid answer in an emulator test.
  The level suggestion never overwrites the learner's level.
  A request over a limit is rejected and logged.
- Dependencies: the "Lesson pipeline" and "App MVP" stages.

## Stage 8: Automation

- Goal: sync and backups run without the operator.
- Scope:
  - Sync per learner, on a schedule, on "Refresh" and after a Doc link, with the lease and the dead-letter path of [Sync runs](architecture.md#sync-runs).
  - The Firestore backup schedule of [ADR 0007](adr/0007-data-model.md#bounds).
  - Structured logs and email alerts.
  - A silent failure alert. It fires when a sync's Doc read returns an error, an empty body or no sections.
  - A check of what the Docs API returns after the share with `doc-sync` is revoked.
  - The sync view and the sync status in the side menu.
- Exit criteria: a source edit reaches the app after the next scheduled run.
  A test raises the silent failure alert for each of its three cases.
  The Docs API response to a revoked share is recorded, and that response raises the alert.
  A source that reaches the failure limit of [Sync runs](architecture.md#sync-runs) appears in the dead-letter list and leaves the schedule.
  A restore test rebuilds progress from one scheduled backup.
  An injected function error sends an alert email. Logs follow the [logging rule](adr/0011-privacy-and-data-rights.md#other-rules) of ADR 0011.
- Dependencies: the "Claude integration" stage.

## Stage 9: Platform

- Goal: the operator controls accounts, costs and health from the admin panel.
- Scope:
  - Admin panel with Health and Telemetry, audit log, registration switch.
    The [stage spec](specs/platform.md) holds its mechanisms.
  - A Statistics tab: daily and weekly active learners, new accounts, model requests, and cost in total and per learner.
  - Health shows recent errors, failed syncs, model failures and the status of Anthropic, Docs API and FCM calls.
  - A list of all reports with their outcome.
  - Block an account, account deletion, per-learner limit override, a global switch for model features, model per task class.
  - Lesson regeneration after a prompt change, per [Prompt versions](architecture.md#prompt-versions).
  - Full App Check, uptime check, maintenance mode, budget hard stop.
  - The Pub/Sub topic for Google Cloud budget notifications.
  - The design of the items [Open until the Platform stage spec](adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec) of ADR 0008.
  - The sign-up guards of [Registration and imports](adr/0008-claude-api-cost-guards.md#registration-and-imports): the registration close, the daily account cap and the shared pool of first imports.
- Exit criteria: every admin action writes an audit entry.
  An emulator test rejects a sign-up over the daily account cap.
  An emulator test defers a first import when the shared pool is drained.
  Emulator tests cover each open cost accounting item of ADR 0008.
  A blocked account loses sessions but keeps data.
  After the second pass, a deleted account leaves no document with its uid.
  A limit override and a model change apply. A closed switch rejects a sign-up.
  App Check rejects unattested calls to Firestore and every function.
  The admin creates a sanitized issue from the queue.
  On a scratch project, a budget message triggers maintenance mode, the hard stop and a restore.
  The `hardStop` emulator test of the [ADR 0008](adr/0008-claude-api-cost-guards.md#consequences) follow-ups passes.
- Dependencies: the "Automation", "App complete" and "Error reports" stages.

## Stage 10: Cutover

- Goal: the operator's legacy data becomes the first account, and the legacy app retires.
- Scope:
  - Every step of [Cutover](migration.md#cutover) in [migration.md](migration.md).
  - The [Rollback](migration.md#rollback) path.
- Exit criteria: every step of [Cutover](migration.md#cutover) is done, and the condition of its step 7 held.
  The milestone's cleanup issues are closed.
- Cleanup issues: one for step 7 of [Cutover](migration.md#cutover).
  One that removes `legacy/index.html` and `sync/*.md` when the [Rollback](migration.md#rollback) window ends.
- Dependencies: the "Automation", "App complete", "Quality gates" and "Error reports" stages.

## Stage 11: Public launch

- Goal: anyone can sign up at `<APP_DOMAIN>` and train.
- Scope:
  - The privacy policy and the terms.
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
- Dependencies: the "Platform" and "Cutover" stages.

## Stage 12: Publish the repository

- Goal: the repository becomes public with its protections switched on.
- Scope: the checklist that makes the repository public.
  - A scan of every issue, PR, comment, title and commit message finds nothing left to fix.
  - GitHub support purges the objects from before the history cleanup.
  - Rulesets and required checks protect `main`.
  - Secret scanning and push protection are on.
  - Keys are rotated.
  - `SECURITY.md` points at private vulnerability reporting, which works only in a public repository.
  - `CONTRIBUTING.md` points at `AGENTS.md`.
  - The owner switches the repository visibility to public.
- Exit criteria: every issue of the milestone is closed and the repository is public.
- Dependencies: the "Cutover" stage.

## Stage 13: Quality gates

- Goal: CI blocks a change that breaks a main path, accessibility, installability or load time.
- Scope:
  - Playwright smoke paths against the Firebase emulators, per [Environments](architecture.md#environments).
  - axe checks in the Playwright paths.
  - An installability check in the Playwright paths: a valid web app manifest and an active service worker.
  - Lighthouse CI with performance budgets.
- Exit criteria: smoke paths, axe checks and the installability check pass in CI, and a PR that breaks one fails its checks.
  On a 4G profile, Lighthouse CI asserts the returning load time of [Non-functional requirements](architecture.md#non-functional-requirements) on a run that keeps the storage of a previous run.
- Dependencies: the "App MVP" and "Delivery" stages.

## Stage 14: Lesson pipeline

- Goal: the lesson pipeline turns a source into schema-valid lessons, run from the CLI.
- Scope:
  - The pipeline library and CLI, built from the spike, with structured outputs.
  - Profile-aware prompts as versioned files and the import cap.
  - A zod schema per model output. Golden tests on recorded responses.
- Exit criteria: golden tests pass for each allowlisted model.
  The CLI imports a synthetic source end to end. Only changed sections reach the model.
  A golden test shows that the pipeline prompt drops personal content, per [ADR 0011](adr/0011-privacy-and-data-rights.md#people-named-in-the-notes).
- Dependencies: the "Pipeline spike" and "Data" stages.

## Stage 15: Error reports

- Goal: a learner's report gets a content fix or reaches the admin.
- Scope:
  - The reports trigger and the approval queue for reports that need a code fix, per [Error reports](architecture.md#error-reports).
  - The daily retry of reports held over a limit, per [ADR 0008](adr/0008-claude-api-cost-guards.md#error-reports).
  - Thinking tokens and an effort setting for the report patch, measured as in the [Pipeline spike stage spec](specs/pipeline-spike.md#model-calls).
  - Until the admin panel exists in the "Platform" stage, the admin approves or rejects a queued report with a `tools/` script.
  - The report answers indicator and the learner's report list with outcomes.
- Exit criteria: a content report gets a patch, and a code-fix report lands in the approval queue.
  The `tools/` script approves and rejects a queued report.
  A report over a limit stays open as `limited`, and the daily retry patches it once the limit allows.
- Dependencies: the "App complete" and "Claude integration" stages.
