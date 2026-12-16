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
A stage spec can be written at any time.
A stage gets its issues when every issue that the Order of work of its spec names from another milestone is closed. The native blockers of each issue then gate its start.
The exit checks of a stage wait for the closed milestones of its dependencies.
So stages without a dependency between them run in parallel.

- Release A, the operator's cutover from the legacy app: stages 2, 3, 4, 5, 6, 7, 8, 13, 14 and 15, and stage 10 on two days.
  The import day of stage 10 depends on no stage. Its link day follows stage 8.
  Registration stays closed to all but the operator.
- Release B, other learners: stages 9 and 11.
  Registration opens to everyone when it ships, with the protections of [ADR 0006](adr/0006-auth-open-signup-and-admin.md) and [ADR 0008](adr/0008-claude-api-cost-guards.md).
- Stage 12 belongs to neither and depends on no stage.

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
- Recorded results: the algorithm in [ADR 0014](adr/0014-repetition-algorithm.md), the mechanisms in the [Core logic stage spec](specs/core-logic.md).
  The exit criteria review is in [PR #86](https://github.com/pstysz/repentitor/pull/86). The PRs of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/2?closed=1).

## Stage 2: Pipeline spike

- Done: `flattenDoc` in `packages/core` turns the real Doc export into the text that the lesson split reads.
  The spike CLI in `tools/spike/` ran the real notes through the lesson prompt, with the Batch API and prompt caching.
  It ran a sample of the sections on three models and three effort settings.
  [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md) is Accepted.
- Recorded results: the measured values in the [stage spec Results](specs/pipeline-spike.md#results) and in [parameters.md](parameters.md).
  The findings are #248 for the lesson schema, #249 for the cost guards and #250 for the lesson prompt.
  The PRs of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/24?closed=1).

## Stage 3: Data

- Done: `packages/core/src/store/` holds the path builders for every document of [ADR 0007](adr/0007-data-model.md).
  It holds the schemas of the documents a learner writes and of lessons.
  `firestore.rules` holds the rules for many learners, the onboarding batch and the `admin` claim.
  The CI job `check` runs their rule tests on the Firestore emulator.
  `tools/import-legacy/` imports the legacy export.
  Two trial runs on the real legacy export gave the same documents apart from `updatedAt`.
  The lesson schema holds the schema changes of the "Pipeline spike" stage.
- Recorded results: the mechanisms and tests in the [Data stage spec](specs/data.md).
  The trial import on the real legacy export is in #132.
  The PRs of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/23?closed=1).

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

- Done: CI deploys through Workload Identity Federation. A PR with the `preview` label gets a preview channel. Merged app changes reach the review site, where sign-in works.
  release-please in manifest mode opens the release PR with a GitHub App token.
  Merging it tagged `v0.1.0`, wrote the changelog and deployed production.
  Production serves the app at `<APP_DOMAIN>` over HTTPS.
  The default log sink routes to the EU log bucket of [ADR 0011](adr/0011-privacy-and-data-rights.md#retention).
- Recorded results: the mechanisms and exit checks in the [Delivery stage spec](specs/delivery.md).
  The preview, federation and review site checks are in #194 and the release check in #196. The domain check is in #197 and the log sink check in #188.
  The PRs of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/21?closed=1).

## Stage 6: App complete

- Goal: the remaining learner tools of the legacy app.
- Scope:
  - My words, hard entries, progress charts, export, the Anki export, settings and the report form.
    The [stage spec](specs/app-complete.md) holds their mechanisms.
  - Push reminders in the learner's timezone, per [ADR 0019](adr/0019-reminder-schedule.md).
  - A design step with mockups of the new views for owner review, before any view code of the stage.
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
  The buttons of three features also wait for the hard entries view and the own word form of the "App complete" stage, per the [Claude integration stage spec](specs/claude-integration.md#order-of-work).

## Stage 8: Automation

- Goal: sync and backups run without the operator.
- Scope:
  - Sync per source, on a schedule, on "Refresh" and after a Doc link, with the lease and the dead-letter path of [Sync runs](architecture.md#sync-runs).
    The [stage spec](specs/automation.md) holds the mechanisms of the stage.
  - The level suggestion after a first import, per the [Claude integration stage spec](specs/claude-integration.md#handoffs).
  - The Firestore backup schedule of [ADR 0007](adr/0007-data-model.md#bounds).
  - Structured logs and email alerts.
  - A silent failure alert. It fires when a sync's Doc read returns an error, an empty body or no sections.
  - A check of what the Doc read returns after the learner removes the app's access.
  - The sync view and the sync status in the Data section of Profile.
  - A design step with mockups of the sync view and the sync status for owner review, before any view code of the stage.
- Exit criteria: a source edit reaches the app after the next scheduled run.
  A test raises the silent failure alert for each of its three cases.
  The response to a revoked grant is recorded, and that response raises the alert.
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
    The Statistics tab also shows the cost per day on the day boundary of the Anthropic console and the month cost, per the [Public launch stage spec](specs/public-launch.md#handoffs).
  - Health shows recent errors, failed syncs, model failures and the status of Anthropic, Docs API and FCM calls.
  - A list of open reports, and per account its reports with their outcome.
  - Block an account, account deletion, per-learner limit override, a global switch for model features, model per task class.
  - Lesson regeneration after a prompt change, per [Prompt versions](architecture.md#prompt-versions).
  - The sync pause for inactive learners of [Inactive learners](specs/pipeline-spike.md#inactive-learners), with its resume on app start.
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
  - Every step of [Cutover](migration.md#cutover) in [migration.md](migration.md), on its import day and its link day.
    The [stage spec](specs/cutover.md) holds its mechanisms.
  - The [Rollback](migration.md#rollback) path.
- Exit criteria: every step of [Cutover](migration.md#cutover) is done.
  Each day closed on its condition of step 7.
  The milestone's cleanup issues are closed.
- Cleanup issues: one for step 7 of [Cutover](migration.md#cutover).
  One that removes `legacy/index.html`, `sync/*.md` and the one-time tools of the stage spec when the [Rollback](migration.md#rollback) window ends.
  One that removes the link day source seed after the link day closes.
- Dependencies: the import day depends on no stage. The link day depends on the "Automation" stage.

## Stage 11: Public launch

- Goal: anyone can sign up at `<APP_DOMAIN>` and train.
- Scope:
  - The privacy policy and the terms.
    The [stage spec](specs/public-launch.md) holds its mechanisms.
  - The consent record of [ADR 0011](adr/0011-privacy-and-data-rights.md#consent-record): the callable, the text versions, the onboarding checkbox and the consent dialog.
  - The auth domain on `<APP_DOMAIN>` with brand verification.
  - The legal check of the reCAPTCHA cookie and the Firebase heartbeat database, issue #15.
  - The storage consent banner for the Firebase heartbeat database, issue #697.
  - The data processing terms of [ADR 0011](adr/0011-privacy-and-data-rights.md#processor-agreements).
  - Open registration, which removes the closed notice of the sign-in view.
  - Cost monitoring, with a monthly cost check.
  - A design step with mockups of the sign-in view, the onboarding checkbox, the consent dialog and the storage consent banner for owner review, before any view code of the stage.
  - The Google OAuth consent screen moves to production status, per the test user cap in [ADR 0009](adr/0009-google-doc-access.md#context).
    The same consent screen serves Google sign-in and the Picker.
- Exit criteria: a fresh test account signs up at `<APP_DOMAIN>`, links a synthetic Doc and finishes a session.
  The Google OAuth consent screen is in production status.
  The operator has reviewed the privacy policy and the terms.
  The operator has accepted the Google and Anthropic data processing terms.
  A test model call shows the same cost in the admin panel and in the Anthropic console.
- Dependencies: the "Platform" and "Cutover" stages.

## Stage 12: Publish the repository

- Done: the repository is public since 2026-12-07. The keys and the GitHub token used during development are rotated.
  A ruleset with required checks protects `main`.
  Secret scanning, push protection, CodeQL default setup and private vulnerability reporting are on.
  A workflow run of a fork PR waits for the owner's approval. The project board is public.
  The GitHub text scan is removed.
- Recorded results: the mechanisms and exit checks in the [Publish the repository stage spec](specs/publish-repository.md).
  The key rotation is in #4 and #748, the switch in #174, the ruleset in #2 and secret scanning in #3.
  The issues of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/12?closed=1).

## Stage 13: Quality gates

- Goal: CI blocks a change that breaks a main path, accessibility or installability.
- Scope:
  - Playwright smoke paths against the Firebase emulators, per [Environments](architecture.md#environments).
    The [stage spec](specs/quality-gates.md) holds its mechanisms.
  - axe checks in the Playwright paths.
  - An installability check in the Playwright paths: a valid web app manifest and an active service worker.
  - Lighthouse CI is on hold, per [Non-functional requirements](architecture.md#non-functional-requirements).
- Exit criteria: smoke paths, axe checks and the installability check pass in CI, and a PR that breaks one fails its checks.
- Dependencies: the "App MVP" and "Delivery" stages.

## Stage 14: Lesson pipeline

- Done: `packages/pipeline` turns a source into lessons that pass the response check, with structured outputs.
  `tools/pipeline/cli.ts` runs it on a Doc export. The versioned lesson prompt reads the learner profile, and a first import takes at most the first import size.
  The sync check schedule and the first import run on the Batch API, per [ADR 0015](adr/0015-batch-api-for-unattended-syncs.md).
  Golden tests replay recorded responses of each allowlisted model. One of them shows that personal content is dropped, per [ADR 0011](adr/0011-privacy-and-data-rights.md#people-named-in-the-notes).
  A CLI run on a synthetic source sent only the changed section the second time.
- Recorded results: the mechanisms, the Batch cost on the real notes and the exit checks in the [Lesson pipeline stage spec](specs/lesson-pipeline.md).
  The cost measurement is in #295 and the exit checks are in #296.
  The issues of the stage are in its [milestone](https://github.com/pstysz/repentitor/milestone/26?closed=1).

## Stage 15: Error reports

- Goal: a learner's report gets a content fix or reaches the admin.
- Scope:
  - The reports trigger and the approval queue for reports that need a code fix, per [Error reports](architecture.md#error-reports).
  - The daily retry of `limited` reports, per [ADR 0008](adr/0008-claude-api-cost-guards.md#error-reports), and of `open` reports left by a service state or a failure, per the [Error reports stage spec](specs/error-reports.md#daily-retry).
  - Thinking tokens and an effort setting for the report patch, measured as in the [Pipeline spike stage spec](specs/pipeline-spike.md#model-calls).
  - The admin approves or rejects a queued report. The admin panel of the "Platform" stage holds the actions, per [Queue actions](specs/platform.md#queue-actions).
  - The report answers indicator and the learner's report list with outcomes.
  - The [stage spec](specs/error-reports.md) holds its mechanisms.
- Exit criteria: a content report gets a patch, and a code-fix report lands in the approval queue.
  The admin approves and rejects a queued report.
  A report over a limit stays open as `limited`, and the daily retry patches it once the limit allows.
- Dependencies: the "App complete" and "Claude integration" stages.
