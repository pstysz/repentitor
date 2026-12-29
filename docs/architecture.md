# Architecture

## Context

What RepENtitor does is in the [README](../README.md).
One operator runs the platform and pays for the model.
The app is a PWA on a managed backend.
Only server functions call the model.
This file describes the current shape. The work plan is in [roadmap.md](roadmap.md).
[ADR 0001](adr/0001-record-architecture-decisions.md#decision) sets which decisions get an ADR in `docs/adr/` and which stay in this file.
The legacy app is described in [legacy-app.md](legacy-app.md), and its retirement in [migration.md](migration.md).

## Roles

| Role | Who | How the role is granted |
|---|---|---|
| Learner | anyone who signs up | self sign-up, see ADR 0006 |
| Admin | the operator | the `admin` custom claim of ADR 0006 |

The operator also trains as a learner on the same account.
There is one admin account.
Admin access has one recovery path: the claim script of [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision).
The script never uses a key file.

## Non-goals

- Tutor accounts, tutor views and shared classes.
- Payments, plans and subscriptions.
- A 1:1 copy of the legacy app. Its features are a reference for similar behaviour, not a specification.
  The new app may change legacy behaviour to fix or improve it. The visual design is new.
  The import of legacy progress is required, per [migration.md](migration.md).

## Non-functional requirements

The count columns use the learner counts of [Cost at scale](parameters.md#cost-at-scale).
"Same" means the requirement does not depend on scale.
The app has no load time target. A 2 s target on 4G and its Lighthouse CI check are on hold since 2026-12-02 until a slow start shows as a real problem, see #471.

| Requirement | 20 learners | 75 learners | 100 learners | Verified by |
|---|---|---|---|---|
| Phone first: layouts work from 375 px wide. | same | same | same | Playwright path at phone width, [Stage 4](roadmap.md#stage-4-app-mvp) |
| A training card reacts in under 100 ms. | same | same | same | Playwright with CPU throttling, [Stage 4](roadmap.md#stage-4-app-mvp) |
| Training works offline. Progress writes queue and sync on reconnect. | same | same | same | offline queue test, [Stage 4](roadmap.md#stage-4-app-mvp) |
| Model features need a connection. | same | same | same | none yet |
| Accessibility basics: keyboard use, labels and contrast. | same | same | same | axe in the Playwright paths, [Stage 13](roadmap.md#stage-13-quality-gates) |
| Availability is best effort. There is no on-call. | same | same | same | none yet. The uptime check is in the [Stage 9](roadmap.md#stage-9-platform) scope |
| Server data loss is at most one day of progress within the backup retention. The recovery points are in [ADR 0007](adr/0007-data-model.md#bounds). | same | same | same | restore test, [Stage 8](roadmap.md#stage-8-automation) |
| Answers queued on a device have no loss bound until they sync. The risks are in [ADR 0004](adr/0004-react-vite-pwa.md#consequences). | same | same | same | none yet |
| Where each kind of data is stored and processed is set out in [ADR 0011](adr/0011-privacy-and-data-rights.md#data-locations-and-processors). | same | same | same | log sink check for logs only, [Stage 5](roadmap.md#stage-5-delivery) |
| Model spend stays within the budgets of [ADR 0008](adr/0008-claude-api-cost-guards.md). | within, below the design [capacity](adr/0008-claude-api-cost-guards.md#capacity) | learner calls stop at the [learner share](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits), below the [uncapped demand](parameters.md#cost-at-scale) | learner calls stop at the [learner share](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits), below the [uncapped demand](parameters.md#cost-at-scale) | limit rejection test, [Stage 7](roadmap.md#stage-7-claude-integration) |
| The Google Cloud bill stays below the Google Cloud budget. The estimate covers Firestore, reCAPTCHA and Scheduler. | [estimated below](adr/0008-claude-api-cost-guards.md#google-cloud-bill-at-scale) | [estimated below](adr/0008-claude-api-cost-guards.md#google-cloud-bill-at-scale) | [estimated below](adr/0008-claude-api-cost-guards.md#google-cloud-bill-at-scale) | none yet |

## System context

```mermaid
C4Context
    title System context of RepENtitor
    Person(learner, "Learner", "Signs up, links a lesson source, trains")
    Person(admin, "Admin", "The operator. Manages accounts, costs, models and reports")
    System(rep, "RepENtitor", "PWA and backend that turn lesson notes into exercises")
    System_Ext(docs, "Google Docs", "Lesson notes kept by a tutor")
    System_Ext(anthropic, "Anthropic API", "Claude models for analysis, generation and grading")
    System_Ext(fcm, "Firebase Cloud Messaging", "Push delivery")
    System_Ext(github, "GitHub", "Issues from error reports that need code")
    Rel(learner, rep, "Trains, edits the profile, reports errors", "HTTPS")
    Rel(admin, rep, "Uses the admin panel", "HTTPS")
    Rel(rep, docs, "Reads shared Docs", "Docs API")
    Rel(rep, anthropic, "Model calls behind limits", "HTTPS")
    Rel(rep, fcm, "Sends reminders")
    Rel(fcm, learner, "Delivers push")
    Rel(rep, github, "Files sanitized issues for reports that need code", "HTTPS")
```

## Containers

```mermaid
C4Container
    title Containers of RepENtitor
    Person(learner, "Learner")
    Person(admin, "Admin")
    System_Ext(docs, "Google Docs")
    System_Ext(anthropic, "Anthropic API")
    System_Ext(github, "GitHub")
    System_Ext(fcm, "Firebase Cloud Messaging")
    System_Boundary(rep, "RepENtitor") {
        Container(pwa, "PWA", "React, Vite, vite-plugin-pwa, packages/core, on Firebase Hosting", "Training, profile, progress and admin views. Performance Monitoring")
        Container(auth, "Firebase Auth", "Identity Platform", "Google sign-in, admin claim")
        Container(appcheck, "App Check", "Firebase", "Attests requests from the app. ADR 0010")
        ContainerDb(db, "Firestore", "Document database", "Profiles, progress, content, usage, platform config, counters. Daily backups and PITR")
        Container(fn, "Cloud Functions", "TypeScript, packages/core", "Callable, scheduled, trigger and blocking functions")
        Container(budget, "Budget Pub/Sub topic", "Google Cloud Billing", "Budget threshold messages")
        Container(sched, "Cloud Scheduler", "Google Cloud", "Jobs of the scheduled functions")
        Container(tasks, "Cloud Tasks", "Google Cloud", "Sync runs and the delayed second pass of an account deletion")
        Container(secrets, "Secret Manager", "Google Cloud", "Model API key, OAuth client, GitHub App key")
        Container(kms, "Cloud KMS", "Google Cloud", "Key that encrypts the Doc grants. ADR 0024")
        Container(ops, "Cloud Logging, Error Reporting, Cloud Monitoring", "Google Cloud", "Logs, error groups, alerts, uptime check")
    }
    Rel(learner, pwa, "Uses", "HTTPS")
    Rel(admin, pwa, "Uses the admin views", "HTTPS")
    Rel(fn, github, "Files sanitized issues for reports that need code", "HTTPS")
    Rel(pwa, auth, "Signs in")
    Rel(pwa, appcheck, "Gets tokens")
    Rel(pwa, db, "Reads content, writes own settings, profile, progress and stats, creates reports", "SDK with local cache")
    Rel(pwa, fn, "Model features, Doc link, Refresh, data export, account deletion, consent, admin actions, client errors", "Callable")
    Rel(auth, fn, "beforeUserCreated", "Blocking function")
    Rel(fn, auth, "Blocks and deletes users, sets claims", "Admin SDK")
    Rel(budget, fn, "Triggers maintenance mode and the hard stop", "Pub/Sub")
    Rel(sched, fn, "Runs sync, reminders, the daily sum and report retries")
    Rel(fn, sched, "Pauses and resumes jobs")
    Rel(fn, tasks, "Enqueues sync runs and the second deletion pass")
    Rel(tasks, fn, "Dispatches sync runs and the second deletion pass")
    Rel(fn, db, "Writes content, usage, platform aggregates, admin mirrors, audit log", "Admin SDK")
    Rel(fn, secrets, "Reads the model key, the OAuth client and the GitHub App key")
    Rel(fn, kms, "Encrypts and decrypts Doc grants")
    Rel(fn, anthropic, "Messages API with structured outputs")
    Rel(fn, docs, "Fetches linked Docs with the learner's grant", "Docs API")
    Rel(fn, fcm, "Sends reminders")
    Rel(fn, ops, "Structured logs and errors")
```

## Functions

Every function is 2nd gen in the region of [ADR 0002](adr/0002-firestore-location.md#decision).
A task queue function runs in the region of [ADR 0026](adr/0026-task-queue-region.md#decision).
The [source document](specs/data.md#fields-per-document) holds section hashes and no section text, so the load reads the Doc.
Every function that calls the model imports the model client, the cost guard and the response check from the pipeline library of the [Lesson pipeline stage spec](specs/lesson-pipeline.md#layout). It reads the model key itself.
No function calls another function to reach the model. A model function would have to proxy the Batch API of sync, and a server caller of a callable needs an App Check token.
App Check guards every function a client calls.
The service state rules by class are in [ADR 0008](adr/0008-claude-api-cost-guards.md#service-state).
Every server-side producer exits when `learners/{uid}` is absent, per [ADR 0011](adr/0011-privacy-and-data-rights.md#deletion).
The stage that builds a function sets its timeout and `maxInstances`. The values then go to [parameters.md](parameters.md).

| Function | Trigger | Service account | Secrets | App Check | Service state | Limits | Stage |
|---|---|---|---|---|---|---|---|
| `beforeUserCreated` | blocking Auth, per [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision) | runtime | none | no client call | refuses new accounts in `maintenance` | set in [Stage 4](roadmap.md#stage-4-app-mvp) | [Stage 4](roadmap.md#stage-4-app-mvp), caps in [Stage 9](roadmap.md#stage-9-platform) |
| `syncSchedule` | the [sync check schedule](parameters.md#project-limits). It enqueues one sync run per linked source, per the [Automation stage spec](specs/automation.md#sync-queue). It skips the accounts of the [inactive learner pause](parameters.md#project-limits) | runtime | none | no client call | enqueues nothing in `maintenance`, paused in `hardStop`, and exits at its start in `hardStop` | [Project limits](parameters.md#project-limits) | [Stage 8](roadmap.md#stage-8-automation) |
| `syncSource` | Cloud Tasks, one task per sync run of the schedule, "Refresh" or a Doc link | `doc-sync` | model key, OAuth client | no client call | exits outside `normal` | [Project limits](parameters.md#project-limits) | [Stage 8](roadmap.md#stage-8-automation) |
| `refreshSync` | callable "Refresh". It enqueues one sync run, per the [Automation stage spec](specs/automation.md#refresh) | runtime | none | yes | refused in `maintenance` | [Project limits](parameters.md#project-limits) | [Stage 8](roadmap.md#stage-8-automation) |
| Model calls | six callables, per [Task classes](specs/claude-integration.md#task-classes) | runtime | model key | yes | refused in `maintenance` | set in [Stage 7](roadmap.md#stage-7-claude-integration) | [Stage 7](roadmap.md#stage-7-claude-integration) |
| Doc link | the callables `storeGrant` and `linkDoc`, per [ADR 0009](adr/0009-google-doc-access.md#link-check) and [Doc grant](specs/claude-integration.md#doc-grant). From Stage 8 `linkDoc` enqueues the first sync run | `doc-sync` | OAuth client, for `storeGrant` only | yes | refused in `hardStop` | set in [Stage 7](roadmap.md#stage-7-claude-integration) | [Stage 7](roadmap.md#stage-7-claude-integration) |
| Reminders | scheduled at the [Reminder check](parameters.md#project-limits), per [ADR 0019](adr/0019-reminder-schedule.md) | runtime | none | no client call | no push in `maintenance`, paused in `hardStop` | set in [Stage 6](roadmap.md#stage-6-app-complete) | [Stage 6](roadmap.md#stage-6-app-complete) |
| `dailySum`, the daily platform sum, with the release of [stale reservations](specs/platform.md#stale-reservations) | scheduled daily, per [Day boundary](specs/data.md#day-boundary) | runtime | none | no client call | paused in `hardStop` | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform) |
| Retry of `limited` reports, of `open` reports left by a service state or a failure, of `needs-code` reports that wait for an issue and of `issued` reports | scheduled daily, per [ADR 0008](adr/0008-claude-api-cost-guards.md#error-reports), and run by the [production deploy](specs/delivery.md#production-deploy). It hands each due report to the report trigger, per the [Error reports stage spec](specs/error-reports.md#daily-retry). A `needs-code` report goes to the [Automatic issue](specs/platform.md#automatic-issue) step, an `issued` report to [Shipped fix](specs/error-reports.md#shipped-fix) | runtime | none | no client call | writes nothing outside `normal`, paused in `hardStop` | set in [Stage 15](roadmap.md#stage-15-error-reports) | [Stage 15](roadmap.md#stage-15-error-reports) |
| Report trigger | Firestore trigger on every write in `learners/{uid}/reports`, per [Error reports](#error-reports) and the [Error reports stage spec](specs/error-reports.md#report-lifecycle) | runtime | model key, GitHub App key | no client call | no model call in `maintenance`. `hardStop` leaves new reports open. The issue step makes no model call and runs in every state. [Shipped fix](specs/error-reports.md#shipped-fix) makes no model call | set in [Stage 15](roadmap.md#stage-15-error-reports) | [Stage 15](roadmap.md#stage-15-error-reports) |
| Budget handler | Pub/Sub budget topic, per the [Platform stage spec](specs/platform.md#budget-handler) | runtime | none | no client call | raises the state | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform) |
| Admin functions: `setServiceState`, which sets the state and pauses or resumes the jobs of `SCHEDULED_FUNCTIONS`, `blockAccount`, `unblockAccount`, `setLimitOverride`, `regenerateLessons`, which marks older lessons for the next sync run, `setModelFeatures`, which sets the global switch for model features, `setTaskModel`, which sets the model of a task class, registration switch, `unlinkSource`, `listAccounts`, `recordIssue`, `rejectReport`, per [Error reports](#error-reports), `retrySync`, the sync retry that returns a source to the schedule, per [Sync runs](#sync-runs) | callable, `admin` claim of [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision) | runtime | none. Only the report trigger holds a GitHub credential, per [Automatic issue](specs/platform.md#automatic-issue) | yes | allowed in `hardStop` | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform) |
| Account deletion, `deleteAccount` | callable, per [ADR 0011](adr/0011-privacy-and-data-rights.md#deletion) | runtime | none | yes | allowed in `hardStop` | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform) |
| Second deletion pass, `deletionPass` | Cloud Tasks, delayed, per the [Platform stage spec](specs/platform.md#second-pass) | runtime | none | no client call | runs in every state. Cloud Tasks is not paused in `hardStop` | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform) |
| `onUserDeleted` safety net, `deletionSafetyNet` | Auth trigger, Preview release, per [ADR 0011](adr/0011-privacy-and-data-rights.md#deletion-outside-the-function) | runtime | none | no client call | runs in every state | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform). Mechanism in the [Platform stage spec](specs/platform.md#safety-net-trigger) |
| Consent | callable, per [ADR 0011](adr/0011-privacy-and-data-rights.md#consent-record) | runtime | none | yes | works in `maintenance`, refused in `hardStop` | set in the [Consent record](specs/public-launch.md#consent-callable) PR of [Stage 11](roadmap.md#stage-11-public-launch) | [Stage 11](roadmap.md#stage-11-public-launch). Mechanism in the [Public launch stage spec](specs/public-launch.md#consent-record) and the [Data stage spec](specs/data.md#onboarding-and-consent). [Stage 3](roadmap.md#stage-3-data) builds the onboarding batch of that section, and the callable runs after it |
| Data export | callable `exportData`, per the [service state of ADR 0008](adr/0008-claude-api-cost-guards.md#service-state) | runtime | none | yes | allowed in `hardStop` | set in [Stage 6](roadmap.md#stage-6-app-complete) | [Stage 6](roadmap.md#stage-6-app-complete) |
| Client error sink | callable with a rate limit, per [Observability](#observability) | runtime | none | yes | refused in `hardStop` | set in [Stage 4](roadmap.md#stage-4-app-mvp) | [Stage 4](roadmap.md#stage-4-app-mvp) |
| Deferred first import | `syncSchedule` enqueues one `deferred` task per check for the oldest `sync.deferredAt`, per [First import pool](specs/platform.md#first-import-pool) | `doc-sync`. It reads the learner's Doc with the learner's grant as a sync run, per [ADR 0024](adr/0024-learner-grant-for-doc-reads.md#sync-access) | model key | no client call | exits outside `normal`. Waits while Cloud Scheduler is paused in `hardStop`, per the [service state of ADR 0008](adr/0008-claude-api-cost-guards.md#service-state). The limits are in [Project limits](parameters.md#project-limits) | set in [Stage 9](roadmap.md#stage-9-platform) | [Stage 9](roadmap.md#stage-9-platform) |
| Load of older sections | a learner request within the [per-learner limits](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits), per [ADR 0008](adr/0008-claude-api-cost-guards.md#registration-and-imports). For its form, see [Risks and open questions](#risks-and-open-questions) | open, see [Risks and open questions](#risks-and-open-questions) | model key | yes, if it is a client call, per the [intro](#functions) | no model call in `maintenance` or `hardStop`. Refused in `hardStop` if it is a callable. Both per the [service state of ADR 0008](adr/0008-claude-api-cost-guards.md#service-state). For the Doc read, see [Risks and open questions](#risks-and-open-questions) | timeout and `maxInstances` not assigned | see [Risks and open questions](#risks-and-open-questions) |
| Lesson regeneration | the admin callable `regenerateLessons` sets the marks. `syncSource` sends them on the Batch path, per [Lesson regeneration](specs/platform.md#lesson-regeneration) and [Prompt versions](#prompt-versions) | runtime | none | yes | allowed in every state. Model calls run only in sync runs in `normal` | [Project limits](parameters.md#project-limits) | [Stage 9](roadmap.md#stage-9-platform) |
| `schemaVersion` migration | not assigned, per [Schema versions](specs/data.md#schema-versions) | runtime | none | not assigned | not assigned | not assigned | not assigned |

## Stack

This is the only list of product technologies in the repo. Add nothing outside it.
Agent and local tools are in [Tooling](../AGENTS.md#tooling) of `AGENTS.md`.
Each library is installed in the stage that first uses it.
The versions of Node, TypeScript and the core libraries are in [parameters.md](parameters.md#models-and-versions).

- App: TypeScript, React with Vite and `vite-plugin-pwa` with `workbox-window`, `workbox-precaching` and `workbox-routing`, wouter, vanilla-extract, Base UI, Archivo through `@fontsource/archivo`, ICU MessageFormat through `intl-messageformat`, zod.
- Core: `ts-fsrs` for scheduling, per [ADR 0014](adr/0014-repetition-algorithm.md). zod for the lesson schema. Node at the version that `ts-fsrs` requires.
- Firebase: Firestore, Auth with Identity Platform, App Check with reCAPTCHA Enterprise (per [ADR 0010](adr/0010-app-check-and-consent.md)), Hosting, Cloud Functions, FCM, Performance Monitoring.
- Google Cloud: Cloud Logging, Error Reporting, Cloud Monitoring, Secret Manager, Cloud KMS, Cloud Scheduler, Cloud Tasks, Pub/Sub budget notifications.
- APIs: the Claude API through `@anthropic-ai/sdk`, the Docs API through `@googleapis/docs`, the Drive API, Google Picker, the GitHub REST API through `fetch`.
- Build: npm workspaces, TypeScript strict with a shared `tsconfig.base.json`, Biome, knip.
- Tests: Vitest with `@vitest/coverage-v8`, Testing Library with `user-event` and `jsdom`, `@firebase/rules-unit-testing`, Playwright, axe through `@axe-core/playwright`, Lighthouse CI with Lighthouse, Firebase emulators.
- Delivery: GitHub Actions with Workload Identity Federation, gitleaks, commitlint, Dependabot, release-please.
- Not added: date library, Turborepo, MSW. [ADR 0004](adr/0004-react-vite-pwa.md#decision) leaves out the state and chart libraries.

## Data flow

- Sync: a schedule, the "Refresh" button or a Doc link starts it per source, per [Stage 8](roadmap.md#stage-8-automation).
  Core code splits and hashes the source. Only new or changed sections reach the model, see [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md).
- Training: the client checks answers with core code and writes its own progress.
- Reports: the learner creates a report document. A trigger applies a model patch to the content and files the issue of a report that needs code, see [Error reports](#error-reports).
- Reminders: a scheduled function sends push at the learner's time and days.
- Admin actions take the path of [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision) and write the audit log.

### Lesson sources
A source port turns every input into a common `SourceDocument`.
Pull adapters fetch on a schedule. Push adapters receive a file or text.
Only the Google Docs adapter ships in the first version.
Word upload and pasted text become new adapters with no pipeline change.
Splitting is a strategy per source. The first one uses the headings `# Lesson N` and `# HOMEWORK N`.
An account links several sources, up to the [sources per account](parameters.md#project-limits) limit, per [ADR 0023](adr/0023-several-sources-per-account.md).
A Doc without those headings fails sync, as [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md#decision) sets out.

### Sync runs
A run takes a lease on the source document in a transaction.
A second run exits while the lease is held, so two runs never write the same lessons.
A lease older than the function timeout counts as free, so a crashed run does not block sync.
A failed run records the error in the source and in the sync failure mirror of the [Data stage spec](specs/data.md#admin-mirrors).
After 3 failed runs in a row, the source leaves the schedule. [Run failures](specs/automation.md#run-failures) lists what counts as a failed run.
A source paused for the [paused source hold](parameters.md#project-limits) gets one scheduled run while it holds lesson ids, per [Lesson write](specs/automation.md#lesson-write).
That mirror is the dead-letter list. The admin panel shows it.
The learner's "Refresh" or an admin retry returns the source to the schedule.

### Prompt versions
Prompts are versioned files. Each lesson records the prompt version that produced it.
A prompt change applies to new and changed sections only.
Existing lessons are regenerated only when the admin triggers it, within the cost guards.

### Sync of a changed section

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant Q as Cloud Tasks
    participant F as Sync function
    participant D as Google Docs
    participant C as packages/core
    participant G as Model client, packages/pipeline
    participant A as Anthropic API
    participant DB as Firestore
    S->>Q: syncSchedule enqueues one run per linked source of an active account
    Q->>F: Run sync for one learner
    F->>DB: Take the lease on the source
    F->>DB: Read source, stored hashes and profile
    F->>D: Fetch the document
    D-->>F: Document
    F->>C: Split into sections and hash each one
    C-->>F: Sections with hashes
    loop Each new or changed section
        F->>G: Section, profile and previous JSON
        G->>DB: Check limits
        G->>A: Messages call with a JSON schema
        A-->>G: Lesson JSON
        G->>DB: Record cost
        G-->>F: Lesson JSON
        F->>C: Validate against the lesson schema
        alt Valid
            F->>DB: Write the lesson and the new hash
        else Invalid
            F->>DB: Record a sync failure
        end
    end
    F->>DB: Release the lease
```

The loop shows single calls, as "Refresh" sends them. The sync check schedule, the first import and a Doc link send the sections as one batch and collect the results in a later run, per [ADR 0015](adr/0015-batch-api-for-unattended-syncs.md).

### One answered card

```mermaid
sequenceDiagram
    participant U as Learner
    participant P as PWA
    participant C as packages/core
    participant L as Local cache
    participant DB as Firestore
    U->>P: Submit an answer
    P->>C: Check the answer and update the review state
    C-->>P: Verdict and next due date
    P->>L: Write the entry state and queue the day counters
    L-->>P: Local write accepted
    P-->>U: Show the verdict
    Note over L,DB: Writes queue while offline
    L->>DB: Sync the writes
```

## Data model

[ADR 0007](adr/0007-data-model.md) holds the rationale, the layout and its writers, the invariants, the budgets and the backup schedule.
The [Data stage spec](specs/data.md) holds the fields per document and the mechanisms.
Among them are [onboarding](specs/data.md#onboarding-and-consent), [delta loading](specs/data.md#delta-loading) and the [day counters](specs/data.md#day-counters-and-summary).

## Offline

Training works offline, as the [non-functional requirements](#non-functional-requirements) set out.
The local cache is set out in the [Data stage spec](specs/data.md#offline-cache).
These features need a connection: level 2 hints, "ask Claude", sentence grading, sync, level suggestion, own-word explanations, word suggestions, "Explain differently" and new sentences with hard entries.
The UI says when a feature is unavailable offline.

## Backup and export

Lesson content can be rebuilt from the source document only at model cost.
Progress cannot be rebuilt.
Backups are in [ADR 0007](adr/0007-data-model.md#bounds).
The JSON export is in [Backups and export](adr/0011-privacy-and-data-rights.md#backups-and-export) of ADR 0011.

## Cost guards

The operator's model key is the only key. It lives in a secret store.
Every model call passes the cost guard of [Cost recording](adr/0008-claude-api-cost-guards.md#cost-recording).
While model features are off, exercises that need the model check, such as `translate`, leave the session mix.
Every limit, budget, threshold, service state and model rule is in [ADR 0008](adr/0008-claude-api-cost-guards.md).

## Error reports

A learner reports a wrong exercise or a bug as a document in `learners/{uid}/reports`.
A Firestore trigger applies a model patch to the learner's content.
The patch, its cost guard and the report cap are in [ADR 0008](adr/0008-claude-api-cost-guards.md#error-reports).
A function files the GitHub issue of a report that needs code, per [Automatic issue](specs/platform.md#automatic-issue).
The issue carries only lesson and item ids, the category and the item kind or exercise type, per the [logging rule](adr/0011-privacy-and-data-rights.md#other-rules) of ADR 0011.
Reason: an admin queue does not scale to 100 learners with up to the [open report cap](parameters.md#project-limits) each, per the owner decision of 2026-12-21.
The repository is public, so id-only text, repeat links and a daily cap bound spam and learner exposure, per the trust rule of [Automatic issue](specs/platform.md#automatic-issue).

A report the step cannot handle stays in the admin queue. The admin creates its issue by hand or rejects it.

### Failed patch

A failed patch names no code bug, so its report gets no automatic issue.
At the [report failure limit](parameters.md#project-limits) the report becomes `rejected`, with no admin step.

Reason: one admin action per failed report does not scale, and the report holds a place under the open report cap until then.
A second paid run would raise the cost a learner can queue, per [Report cap](adr/0008-claude-api-cost-guards.md#report-cap).

Cost: the content stays unpatched. The learner sees that the report could not be handled and can send it again.

### Match across learners

Reports of one bug from several learners get separate issues.
The issue step does not match them, because no stored field identifies a bug across accounts:

- One Doc links to one account, per the [link invariants](adr/0009-google-doc-access.md#link-invariants) of ADR 0009. So the same entry key can name other content in another account.
- The reason and the item kind or exercise type fit many different bugs.
- The diagnosis of the model is free text. A model that compares diagnoses can hide a new bug behind the issue of another one.

The daily cap of [Automatic issue](specs/platform.md#automatic-issue) bounds the extra issues per day.
The choice opens again when a day at that cap holds several issues of one bug.

### Lost issue number

A report can get a second issue when GitHub creates the first one and the step loses its number.
The limit is in [Automatic issue](specs/platform.md#automatic-issue).
The step does not search for the first issue:

- GitHub documents no idempotency key for a new issue.
- The issue text holds only ids and fixed words. So the same title can belong to the report of another learner, or to an older issue that the link rule refuses.
- An exact search needs a marker of the report in the public issue text and one more GitHub call. The rules of the issue text allow no such marker.

The cost is one extra issue per lost number.
The choice opens again when a report gets a second issue this way.

### Shipped fix

The report trigger marks an `issued` report `fixed` once the live version holds the fix, per [Shipped fix](specs/error-reports.md#shipped-fix).

## UI languages

Every text shown in the UI lives in one catalog file per language in the repository.
The first catalogs are `en` and `pl`.
They cover labels, buttons, tooltips, accessibility labels, error messages and push texts.
Components reference keys only.
The build discovers the catalogs, so a new language is one catalog file in a pull request.
Messages use ICU MessageFormat, which handles plural forms such as the four Polish categories.
A missing key falls back to the `en` text.
CI fails when a catalog lacks a key of `en` or a message does not parse.
Dates and numbers use the browser's `Intl` formatting.
The UI language follows the browser, and the account settings override it.
Catalogs are not uploaded at runtime, because translations must pass review and CI.

### Content languages

Explanations use the profile's native language, which can be any language the model supports.
Lesson fields with text in the learner's native language are named `native`, never after one language.
The target language is English only.

## Observability

Functions write structured JSON logs.
Error Reporting groups the errors of functions and of the client.
A global client handler sends errors to a function behind App Check and a rate limit.
Every model call writes one log line with the model, tokens, duration, cost and schema result.
Cloud Monitoring sends email alerts on function errors and on sync failures for many learners. The policies are in [Alerts](specs/automation.md#alerts).
Alerts also fire on schema validation failures, model API errors and rate limits.
A failed uptime check of `<APP_DOMAIN>` and the budget thresholds alert too.
The admin panel has a Health tab with own aggregated telemetry counters.
There are no per-person event logs.
Performance Monitoring measures load time and network calls.
Its opt-in, the cookies and the analytics rule are in [ADR 0010](adr/0010-app-check-and-consent.md).
Log content, location and retention are in [ADR 0011](adr/0011-privacy-and-data-rights.md).

## Privacy

[ADR 0011](adr/0011-privacy-and-data-rights.md) holds the controller, the data locations, the processors and the retention.
It also holds export, deletion, the minimum age, the logging rule and the other data rights.
The deletion steps are in the [Platform stage spec](specs/platform.md#account-deletion).

## Threats

Each row names a threat, the control that limits it and the risk that remains.

| Threat | Control | Residual risk |
|---|---|---|
| Sign-up abuse | Google sign-in and the blocking `beforeUserCreated` registration switch of [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision). The registration close, the daily account cap and the first import pool of [ADR 0008](adr/0008-claude-api-cost-guards.md#registration-and-imports). The [week-one cap](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits). | Honest learners may hit a limit, and a sign-up burst delays first imports, per [ADR 0008](adr/0008-claude-api-cost-guards.md#consequences). |
| Scripted calls with a valid ID token | App Check of [ADR 0010](adr/0010-app-check-and-consent.md#decision). The per-learner and burst limits of [ADR 0008](adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits). | A leaked App Check token stays valid for the [token TTL](parameters.md#project-limits). |
| Firestore write flood | Rules let a learner write only learner fields, per the [invariants of ADR 0007](adr/0007-data-model.md#invariants). App Check covers Firestore, per [ADR 0010](adr/0010-app-check-and-consent.md#context). | No per-learner write rate limit. A learner can inflate own stats, per [ADR 0007](adr/0007-data-model.md#consequences). Firestore stays billed in `hardStop`, per [ADR 0008](adr/0008-claude-api-cost-guards.md#consequences). |
| Hosting egress | The budget thresholds alert, per [Observability](#observability), if the budget scope covers Hosting. Email budget alerts only notify, per [ADR 0008](adr/0008-claude-api-cost-guards.md#consequences). | No guard, see [Risks and open questions](#risks-and-open-questions). If the budget scope covers Hosting, an egress flood can raise the service state for every learner, per [ADR 0008](adr/0008-claude-api-cost-guards.md#budget-handler). |
| Function runaway cost | The Google Cloud budget and the [service state](adr/0008-claude-api-cost-guards.md#service-state) of ADR 0008. The handler steps in the [Platform stage spec](specs/platform.md#budget-handler). Function limits per [Functions](#functions). | Billing data lags by hours, so the caps are approximate, per [ADR 0008](adr/0008-claude-api-cost-guards.md#consequences). |
| Prompt injection through a learner's Doc | Output is schema-validated before any write, per [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md#decision). The client never sends a model id, per [ADR 0008](adr/0008-claude-api-cost-guards.md#models). The prompt drops personal content, per [ADR 0011](adr/0011-privacy-and-data-rights.md#people-named-in-the-notes). | Text in a Doc can still shape the learner's own content within the schema. |
| Doc hijack or a wrong Doc | The Picker check and the [link invariants](adr/0009-google-doc-access.md#link-invariants) of ADR 0009. The steps in the [Claude integration stage spec](specs/claude-integration.md#doc-link). | The link fails when the Google account email differs from the email the tutor added, per [ADR 0009](adr/0009-google-doc-access.md#consequences). A link holder who adds their own email as an editor passes the check. [ADR 0009](adr/0009-google-doc-access.md#consequences) accepts this. |
| Admin account compromise | 2-step verification on the operator's Google account. Admin actions go only through functions that check the `admin` claim, per [ADR 0006](adr/0006-auth-open-signup-and-admin.md#decision). They write the audit log, per [Data flow](#data-flow). Recovery by the claim script of [Roles](#roles). | One admin account, per [Roles](#roles). The claim script impersonates the service account `admin-tools` through the operator's Google account, per the [App MVP stage spec](specs/app-mvp.md#admin-claim-script). Losing that account is recovered by Google account recovery. |
| Secret leak | The model key and the GitHub App key in Secret Manager, per [Containers](#containers). CI deploys with no JSON key, and gitleaks runs in git hooks and CI, per [Repository and delivery](#repository-and-delivery). Secret scanning and push protection in [Stage 12](roadmap.md#stage-12-publish-the-repository). | No written response steps after a leak, see [Risks and open questions](#risks-and-open-questions). |
| Personal data in logs | The [logging rule](adr/0011-privacy-and-data-rights.md#other-rules) and the EU log bucket of [ADR 0011](adr/0011-privacy-and-data-rights.md#retention). | Operator audit data stays in the `_Required` bucket in `global` for 400 days, per [ADR 0016](adr/0016-required-log-bucket-location.md#bounds). |
| Public PR preview URLs | Previews run on the production project under its security rules, per [Environments](#environments). | See [Risks and open questions](#risks-and-open-questions). |
| Script from another origin and framing by another site | The content policy of each page and the response headers of each Hosting target, per the [Delivery stage spec](specs/delivery.md#placeholder-shell). | Inline styles stay allowed. Neither the policy nor the response headers cover the `/__/` paths of Hosting. |

## Repository and delivery

npm workspaces hold `packages/core`, `packages/pipeline`, `app`, `functions` and `tools`, because npm needs no extra tool.
Biome lints and formats.
CI deploys through Workload Identity Federation with no JSON key, so no long-lived secret exists.
Pull requests squash-merge with Conventional Commit titles, which commitlint checks.
release-please writes the changelog and tags one version for the whole repository.
release-please opens its PRs with a GitHub App token, because PRs created with `GITHUB_TOKEN` trigger no CI run.
gitleaks and commitlint run locally and in CI. Dependabot groups updates monthly, one group per ecosystem.
The coding standard for `packages/**`, `functions/**`, `tools/**` and `test/**` is in [.claude/rules/code.md](../.claude/rules/code.md).
The development workflow and its rules live in [AGENTS.md](../AGENTS.md) and the workflow skills in `.claude/skills/`.
Code is under the MIT license.

### Tests
Most tests live in `packages/core`, because pure logic gives fast and stable feedback.
Rules tests run on the emulator. A few component tests and a few Playwright smoke paths cover the UI.
UI coverage is thin by design.

### Environments

| Environment | Backend | Data | Used by |
|---|---|---|---|
| Firebase emulators | local emulators | synthetic data from `seed/`. The trial import uses a local, untracked copy | local runs, CI, the Playwright smoke paths and the trial import of [migration.md step 1](migration.md#before-cutover) |
| PR previews | Hosting preview channels for a PR with the `preview` label, and the review site built from `main`, on the production project, from [Stage 5](roadmap.md#stage-5-delivery) | production data under its security rules | review of a PR, and of merged code with sign-in |
| Production | the Firebase project on Blaze of [ADR 0013](adr/0013-platform-firebase-on-blaze.md), at `<APP_DOMAIN>` | production data | learners. CI deploys it on the merge of the release PR, per [Stage 5](roadmap.md#stage-5-delivery) |
| Scratch project | a separate project | test data only | the scratch project test of the [Stage 9 exit criteria](roadmap.md#stage-9-platform). The spend cap check of [ADR 0008](adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec). If it shares the billing account, its Scheduler jobs count there, per the Cloud Scheduler jobs row of [Prices](parameters.md#prices) |

The Playwright smoke paths run against the emulator, not a preview, because sign-in is Google-only.
A preview URL is public. Anyone who knows it can open it.
An app at a preview URL works with the real resources of the project.
A preview channel expires, and its expiry is set per channel.

Sources: https://firebase.google.com/docs/hosting/test-preview-deploy (preview URLs are public and use real project resources), https://firebase.google.com/docs/hosting/manage-hosting-resources (preview channel expiry).

### Deploy order

| Step | What | Reason | Rollback |
|---|---|---|---|
| 1 | The EU log bucket of [ADR 0011](adr/0011-privacy-and-data-rights.md#retention) and the default sink of [Stage 5](roadmap.md#stage-5-delivery), before the first function deploy | Application and function logs reach the EU log bucket through the default sink, per [ADR 0016](adr/0016-required-log-bucket-location.md#invariants). The `_Required` bucket stays in `global`, per [ADR 0016](adr/0016-required-log-bucket-location.md#decision). | not part of a version. It stays in place |
| 2 | Firestore indexes from `firestore.indexes.json` | Indexes go first, so their builds start as early as possible. A build takes at least a few minutes, and the deploy does not wait for it, per the Sources. A query with no ready index returns an error, see [Risks and open questions](#risks-and-open-questions). | Redeploy the previous file. The CLI deletes an index missing from the file only after a confirmation or with `--force` |
| 3 | Security rules | The client's writes at the new `schemaVersion` need the new rules, per the [invariants of ADR 0007](adr/0007-data-model.md#invariants). Functions of step 4 can write such documents too. | Redeploy the previous rules file from CI. Safe only before documents at a newer `schemaVersion` exist, per the [invariants of ADR 0007](adr/0007-data-model.md#invariants). See [Risks and open questions](#risks-and-open-questions). The CLI cannot roll back a rules release. The Google Cloud console does not manage rules of the `(default)` database of [ADR 0002](adr/0002-firestore-location.md#decision) |
| 4 | Functions | The new client calls functions that must already exist. | Redeploy the previous version from CI |
| 5 | Hosting | The client goes last, for the reason of step 4. | Roll back to an earlier release in the Firebase console |

Rules accept the current and the previous `schemaVersion`, per the [invariants of ADR 0007](adr/0007-data-model.md#invariants).
An old build's merge write into a newer document is rejected and lost, per the [consequences of ADR 0007](adr/0007-data-model.md#consequences).
The data rollback of the cutover is a separate path in [Rollback](migration.md#rollback) of migration.md.

Sources: https://firebase.google.com/docs/hosting/manage-hosting-resources (Hosting rollback in the console), https://firebase.google.com/docs/cli (no rollback of rules releases), https://firebase.google.com/docs/firestore/security/get-started (the Google Cloud console does not manage rules of the `(default)` database), https://github.com/firebase/firebase-tools/blob/master/src/firestore/api.ts (CLI source as of 2026-11-18: deletion of indexes missing from the file, index create requests with no wait for the build), https://github.com/firebase/firebase-tools/blob/master/src/deploy/firestore/deploy.ts (CLI source as of 2026-11-18: the index deploy step), https://firebase.google.com/docs/firestore/query-data/indexing (index build time), https://firebase.google.com/docs/firestore/query-data/index-overview (error for a query with no supporting index).

## Risks and open questions

| Item | Kind | Home | Resolved by |
|---|---|---|---|
| Auth triggers and `onUserDeleted` | Preview release | [ADR 0011](adr/0011-privacy-and-data-rights.md#context) | none yet |
| Google Cloud spend cap enforcement. Answered: a candidate backstop for Cloud Run functions only. A budget with a cap is created through the API and needs no console. Enforcement, pause scope and lift stay unproven, because they need a real overrun | Preview release | [ADR 0008](adr/0008-claude-api-cost-guards.md#amendments) | Answered by the 2026-12-15 amendment. Use in production needs a superseding ADR |
| The cost accounting items open for the Platform stage spec. Answered: each counter item has an emulator test that passes, per [Cost accounting items](specs/platform.md#cost-accounting-items). The spend cap item is in the 2026-12-15 amendment of ADR 0008 | open question | [ADR 0008](adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec) | Answered by the Platform exit checks of 2026-12-22 |
| Offline UX follow-ups | risk | [ADR 0004](adr/0004-react-vite-pwa.md#consequences) | [Stage 4](roadmap.md#stage-4-app-mvp) |
| Hosting egress has no guard | risk | [Threats](#threats) | none yet |
| Text in a Doc can still shape the learner's own content within the schema | risk | [Threats](#threats) | none yet |
| PR previews are public and run on production data | risk | [Environments](#environments) | none yet |
| No written response steps after a secret leak | risk | [Threats](#threats) | none yet |
| No stage for the `schemaVersion` migration | open question | [Functions](#functions) | none yet |
| No stage exit criterion checks the 2-step verification of the operator account | risk | [Threats](#threats) | none yet |
| Function timeouts and instance limits | open question | [Functions](#functions) | the stage that builds each function |
| The recovery after a rules rollback when documents at a newer `schemaVersion` already exist is not stated | open question | [Deploy order](#deploy-order) | none yet |
| No step waits for index builds | risk | [Deploy order](#deploy-order) | none yet |
| Whether the scope of the Google Cloud budget covers Hosting egress | open question | [Threats](#threats) | none yet |
| Whether the load of older sections reads the Doc with the learner's grant, which [ADR 0024](adr/0024-learner-grant-for-doc-reads.md#service-accounts) gives only to `doc-sync`, the account of the sync functions and the link function | open question | [Functions](#functions) | none yet |
| The load of older sections of [ADR 0008](adr/0008-claude-api-cost-guards.md#registration-and-imports) has no stage and no trigger form | open question | [Functions](#functions) | none yet |
| The Google Cloud bill estimate leaves out Functions, Cloud Tasks, Secret Manager, logging and Hosting egress | risk | [Non-functional requirements](#non-functional-requirements) | none yet |

Sources: https://firebase.google.com/docs/app-check/cloud-functions (enforcement rejects requests without a valid App Check token), https://firebase.google.com/docs/reference/admin/node/firebase-admin.app-check.appcheck (the Admin SDK creates App Check tokens).

## Decisions

| ADR | Status | Decision |
|---|---|---|
| [0001. Record architecture decisions](adr/0001-record-architecture-decisions.md) | Accepted | an ADR only for a decision that is hard to reverse, and the lifecycle of an ADR |
| [0002. Database and functions location](adr/0002-firestore-location.md) | Accepted | the `(default)` Firestore database, Standard edition, and Functions 2nd gen in `europe-west4`. ADR 0026 moves the task queue functions to `europe-west1` |
| [0003. Firebase Hosting and Functions on Blaze](adr/0003-firebase-hosting-and-functions-on-blaze.md) | Superseded by 0013 | hosting, database, auth and functions on the pay-as-you-go plan |
| [0004. React and Vite PWA](adr/0004-react-vite-pwa.md) | Accepted | one PWA for browser, Android and iOS, views rewritten, core logic ported |
| [0005. Lesson pipeline as code plus the Claude API](adr/0005-lesson-pipeline-code-and-claude-api.md) | Accepted | split and hash in code, one structured model call per changed section, scheduled checks |
| [0006. Auth: open sign-up and an admin claim](adr/0006-auth-open-signup-and-admin.md) | Accepted | sign-up and sign-in with Google accounts only, an `admin` claim, a blocking registration switch |
| [0007. Data model](adr/0007-data-model.md) | Accepted | collection layout, field-path progress writes, delta loading, own stats counters, read budget, backups, learner profile |
| [0008. Claude API and cost guards](adr/0008-claude-api-cost-guards.md) | Accepted | every model limit and budget, service state, budget handler, model per task class |
| [0009. Google Doc access](adr/0009-google-doc-access.md) | Accepted | a one-time Picker check of a named permission. ADR 0024 replaces its Sync access |
| [0010. App Check provider and consent](adr/0010-app-check-and-consent.md) | Accepted | reCAPTCHA Enterprise, a strictly necessary cookie, Performance Monitoring after opt-in |
| [0011. Privacy and data rights](adr/0011-privacy-and-data-rights.md) | Accepted | data locations, retention, export, one deletion function, named processors |
| [0012. Repetition algorithm](adr/0012-repetition-algorithm.md) | Superseded by 0014 | FSRS through `ts-fsrs`, the rating rule, the legacy mapping, the review log |
| [0013. Platform: Firebase on Blaze](adr/0013-platform-firebase-on-blaze.md) | Accepted | Hosting, Firestore, Auth with Identity Platform and Functions 2nd gen on the Blaze plan |
| [0014. Repetition algorithm](adr/0014-repetition-algorithm.md) | Accepted | FSRS through `ts-fsrs`, the rating rule, the legacy mapping, the review log |
| [0015. Batch API for unattended syncs](adr/0015-batch-api-for-unattended-syncs.md) | Accepted | the Batch API for the sync check schedule and the first import, single calls for "Refresh", one reservation per batch. ADR 0027 books the reserved cost of a batch at an account deletion |
| [0016. Location of the _Required log bucket](adr/0016-required-log-bucket-location.md) | Accepted | the `_Required` bucket stays in `global` within measured bounds, with operator audit data only |
| [0017. Removal marks](adr/0017-removal-marks.md) | Accepted | removal marks in their own learner collection, outside progress documents |
| [0018. Task flow runner, state and questions](adr/0018-task-flow-runner-state-and-questions.md) | Proposed | interactive worker tabs without Remote Control, state from `claude agents --json`, owner questions as picks relayed by the orchestrator, the CLI under `tools/` with skills and hooks under `.claude/skills/` |
| [0019. Reminder schedule](adr/0019-reminder-schedule.md) | Proposed | a next reminder time in the account, advanced by a scheduled check |
| [0020. Error report writers](adr/0020-error-report-writers.md) | Proposed | the report patch fixes a reported own word, functions count report answers, an admin script updates queued reports until the admin panel |
| [0021. Task flow config layers](adr/0021-flow-config-layers.md) | Proposed | layered flow config modelled on git config, one schema with project and user scope, no Claude Code `userConfig` |
| [0022. Listener on the learner document](adr/0022-learner-document-listener.md) | Accepted | the app listens to the learner document as well as the account document |
| [0023. Several sources per account](adr/0023-several-sources-per-account.md) | Proposed | several Docs per account up to a limit, lesson ids per account held by one source |
| [0024. Learner grant for Doc reads](adr/0024-learner-grant-for-doc-reads.md) | Proposed | sync reads the Doc with the learner's own drive.file grant, a refresh token encrypted with a Cloud KMS key that only doc-sync uses, no share with a service account |
| [0025. Consent to the Firebase heartbeat database](adr/0025-heartbeat-database-consent.md) | Accepted | a banner before Firebase starts, a refusal starts nothing, a withdrawal deletes the database. It supersedes two sentences of ADR 0010 |
| [0026. Task queue function region](adr/0026-task-queue-region.md) | Accepted | every task queue function and its Cloud Tasks queue run in `europe-west1`. It supersedes two parts of ADR 0002 for them |
| [0027. Batch cost at account deletion](adr/0027-batch-cost-at-account-deletion.md) | Accepted | an account deletion settles the reservation of each batch of the account at its reserved maximum. It supersedes three parts of ADR 0015 for it |

## Work plan

The stages, their scope and their exit criteria are in [roadmap.md](roadmap.md).
