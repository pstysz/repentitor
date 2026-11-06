# Architecture

## Context

RepENtitor turns a learner's lesson notes into English practice with spaced repetition.
Anyone can sign up, link a lesson source and train.
One operator runs the platform and pays for the model.
The app is a PWA on a managed backend.
Only server functions call the model.
This file describes the current shape. The work plan is in [roadmap.md](roadmap.md).
ADRs in `docs/adr/` hold the decisions that are hard to reverse, with their rationale and numbers.
This file holds the other decisions, each with its reason.
The legacy app keeps running until the "Cutover" stage, see [legacy-app.md](legacy-app.md) and [migration.md](migration.md).

## Roles

| Role | Who | How the role is granted |
|---|---|---|
| Learner | anyone who signs up | self sign-up, see ADR 0006 |
| Admin | the operator | the `admin` custom claim of ADR 0006 |

The operator also trains as a learner on the same account.
Admin access has a recovery path: a second admin account, or a script in `tools/` that sets the claim.
The script never uses a key file.

## Non-functional requirements

- Phone first: layouts work from 375 px wide.
- A returning learner loads the app in under 2 s on 4G.
- A training card reacts in under 100 ms.
- Training works offline. Progress writes queue and sync on reconnect.
- Model features need a connection.
- Accessibility basics: keyboard use, labels and contrast. The "Delivery" stage checks them with axe.
- Availability is best effort. There is no on-call.
- Data loss tolerance is at most one day of progress.
- Where each kind of data is stored and processed is set out in ADR 0011.
- The design capacity and the budgets are in [ADR 0008](adr/0008-claude-api-cost-guards.md).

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
    System_Ext(github, "GitHub", "Issues from approved error reports")
    Rel(learner, rep, "Trains, edits the profile, reports errors", "HTTPS")
    Rel(admin, rep, "Uses the admin panel", "HTTPS")
    Rel(rep, docs, "Reads shared Docs", "Docs API")
    Rel(rep, anthropic, "Model calls behind limits", "HTTPS")
    Rel(rep, fcm, "Sends reminders")
    Rel(fcm, learner, "Delivers push")
    Rel(rep, github, "Creates sanitized issues")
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
        Container(appcheck, "App Check", "Firebase", "Attests requests from the app")
        ContainerDb(db, "Firestore", "Document database", "Profiles, progress, content, usage, platform config, counters. Daily backups and PITR")
        Container(fn, "Cloud Functions", "TypeScript, packages/core", "Callable, scheduled, trigger and blocking functions")
        Container(budget, "Budget Pub/Sub topic", "Google Cloud Billing", "Budget threshold messages")
        Container(sched, "Cloud Scheduler", "Google Cloud", "Jobs of the scheduled functions")
        Container(tasks, "Cloud Tasks", "Google Cloud", "Delayed second pass of an account deletion")
        Container(secrets, "Secret Manager", "Google Cloud", "Model API key")
        Container(ops, "Cloud Logging, Error Reporting, Cloud Monitoring", "Google Cloud", "Logs, error groups, alerts, uptime check")
    }
    Rel(learner, pwa, "Uses", "HTTPS")
    Rel(admin, pwa, "Uses the admin views", "HTTPS")
    Rel(pwa, auth, "Signs in")
    Rel(pwa, appcheck, "Gets tokens")
    Rel(pwa, db, "Reads content, writes own settings, profile, progress and stats, creates reports", "SDK with local cache")
    Rel(pwa, fn, "Model features, admin actions, client errors", "Callable")
    Rel(auth, fn, "beforeUserCreated", "Blocking function")
    Rel(fn, auth, "Blocks and deletes users, sets claims", "Admin SDK")
    Rel(budget, fn, "Triggers maintenance mode and the hard stop", "Pub/Sub")
    Rel(sched, fn, "Runs sync, reminders, the daily sum and report retries")
    Rel(fn, sched, "Pauses and resumes jobs")
    Rel(fn, tasks, "Enqueues the second deletion pass")
    Rel(tasks, fn, "Runs the second deletion pass")
    Rel(fn, db, "Writes content, usage, platform aggregates, admin mirrors, audit log", "Admin SDK")
    Rel(fn, secrets, "Reads the key")
    Rel(fn, anthropic, "Messages API with structured outputs")
    Rel(fn, docs, "Fetches shared Docs", "Docs API")
    Rel(fn, fcm, "Sends reminders")
    Rel(fn, github, "Creates approved issues")
    Rel(fn, ops, "Structured logs and errors")
```

## Stack

This is the only list of technologies in the repo. Add nothing outside it.
Each library is installed in the stage that first uses it.

- App: TypeScript, React with Vite and `vite-plugin-pwa`, ICU MessageFormat, zod.
- Firebase: Firestore, Auth with Identity Platform, App Check with reCAPTCHA Enterprise, Hosting, Cloud Functions, FCM, Performance Monitoring.
- Google Cloud: Cloud Logging, Error Reporting, Cloud Monitoring, Secret Manager, Cloud Scheduler, Cloud Tasks, Pub/Sub budget notifications.
- APIs: the Claude API through `@anthropic-ai/sdk`, the Docs API through `@googleapis/docs`, the Drive API, Google Picker.
- Build: npm workspaces, TypeScript strict with a shared `tsconfig.base.json`, Biome, knip.
- Tests: Vitest with `@vitest/coverage-v8`, Testing Library with `user-event` and `jsdom`, `@firebase/rules-unit-testing`, Playwright, axe, Lighthouse CI, Firebase emulators.
- Delivery: GitHub Actions with Workload Identity Federation, gitleaks, commitlint, Dependabot, release-please.
- Agent tooling: superpowers, code-review, context-mode, Impeccable.
- Not added: state library, date library, Turborepo, chart library, MSW.

## Data flow

- Sync: a schedule or the "Refresh" button starts it per learner.
  Core code splits and hashes the source. Only new or changed sections reach the model, see [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md).
- Training: the client checks answers with core code and writes its own progress.
- Reports: the learner creates a report document. A trigger applies a model patch to the content, see [Error reports](#error-reports).
- Reminders: a scheduled function sends push at the learner's time and days.
- Admin actions run through functions and write the audit log.

### Lesson sources
A source port turns every input into a common `SourceDocument`.
Pull adapters fetch on a schedule. Push adapters receive a file or text.
Only the Google Docs adapter ships in the first version.
Word upload and pasted text become new adapters with no pipeline change.
Splitting is a strategy per source. The first one uses the headings `# Lesson N` and `# HOMEWORK N`.
Without those headings, the model split of [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md#decision) applies.
A learner has one source in the first version. The data model allows more.

### Sync runs
A run takes a lease on the source document in a transaction.
A second run exits while the lease is held, so two runs never write the same lessons.
A lease older than the function timeout counts as free, so a crashed run does not block sync.
A failed run records the error in the source and in the sync failure mirror of the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md#admin-mirrors).
After 3 failed runs in a row, the source leaves the schedule.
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
    participant F as Sync function
    participant D as Google Docs
    participant C as packages/core
    participant G as Model call function
    participant A as Anthropic API
    participant DB as Firestore
    S->>F: Run sync for one learner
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

Functions write content. A learner writes only own documents.
The admin panel never scans learner collections.
[ADR 0007](adr/0007-data-model.md) holds the rationale, the layout and its writers, the invariants, the budgets and the backup numbers.
The [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md) holds the fields per document and the mechanisms.
Among them are [onboarding](superpowers/specs/2026-11-05-data-stage-draft.md#onboarding-and-consent), [delta loading](superpowers/specs/2026-11-05-data-stage-draft.md#delta-loading) and the [day counters](superpowers/specs/2026-11-05-data-stage-draft.md#day-counters-and-summary).

## Offline

Training works offline, as the [non-functional requirements](#non-functional-requirements) set out.
The local cache is set out in the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md#offline-cache).
These features need a connection: level 2 hints, "ask Claude", sentence grading, sync, level suggestion and own-word explanations.
The UI says when a feature is unavailable offline.

## Backup and export

Lesson content can be rebuilt from the source document only at model cost.
Progress cannot be rebuilt.
Scheduled backups and point-in-time recovery protect the whole database, see ADR 0007.
The in-app export gives each learner all own data as JSON for data rights, see ADR 0011.

## Cost guards

The operator's model key is the only key. It lives in a secret store.
Every model call goes through a function that checks the limits first and records the cost after.
Over a limit, or while `serviceState` is not `normal`, model features turn off.
Exercises whose grading needs the model, such as `translate`, then leave the session mix.
Training on the other exercises continues.
Every limit, budget, threshold, service state and model rule is in [ADR 0008](adr/0008-claude-api-cost-guards.md).

## Error reports

A learner reports a wrong exercise or a bug as a document in `students/{uid}/reports`.
A Firestore trigger applies a model patch to the learner's content.
The patch, its cost guard and the report cap are in [ADR 0008](adr/0008-claude-api-cost-guards.md#error-reports).
A report that needs code goes to an admin approval queue.
The admin creates a GitHub issue from `bug.md` or rejects the report.
The issue carries only lesson and item ids, the category and the exercise type.
It never carries a uid or any personal data.
Reason: the repository is public, so automatic issues would invite spam and expose learners.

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
Explanations use the profile's native language, which can be any language the model supports.
The target language is English only.

## Observability

Functions write structured JSON logs with ids only.
Error Reporting groups the errors of functions and of the client.
A global client handler sends errors to a function behind App Check and a rate limit.
Every model call writes one log line with the model, tokens, duration, cost and schema result.
Cloud Monitoring sends email alerts on the function error rate and on sync failures for many learners.
Alerts also fire on schema validation failures, model API errors and rate limits.
A failed uptime check of `<APP_DOMAIN>` and the budget thresholds alert too.
The admin panel has a Health tab with own aggregated telemetry counters.
There are no per-person event logs.
Performance Monitoring measures load time and network calls.
Its opt-in, the cookies and the analytics rule are in [ADR 0010](adr/0010-app-check-and-consent.md).
Log location and retention are in [ADR 0011](adr/0011-privacy-and-data-rights.md).

## Privacy

[ADR 0011](adr/0011-privacy-and-data-rights.md) holds the controller, the data locations, the processors and the retention.
It also holds export, deletion, the minimum age and the other data rights.
The deletion steps are in the [draft Platform spec](superpowers/specs/2026-11-06-platform-stage-draft.md#account-deletion).
Logs, issues and commits never carry names, emails, profile values or lesson text.

## Repository and delivery

npm workspaces hold `packages/core`, `app` and `functions`, because npm needs no extra tool.
Most tests live in `packages/core`, because pure logic gives fast and stable feedback.
Rules tests run on the emulator. A few component tests and two or three Playwright smoke paths cover the UI.
UI coverage is thin by design.
Biome lints and formats.
CI deploys through Workload Identity Federation with no JSON key, so no long-lived secret exists.
Pull requests squash-merge with Conventional Commit titles, which commitlint checks.
release-please writes the changelog and tags one version for the whole repository.
gitleaks and commitlint run locally and in CI. Dependabot groups updates monthly, one group per ecosystem.
The Impeccable plugin is pinned by commit SHA, because a tag can be moved upstream.
The development workflow and its rules live in [AGENTS.md](../AGENTS.md) and the `commit-changes` skill in `.claude/skills/`.
Code is under the MIT license.

## Decisions

| ADR | Decision |
|---|---|
| [0001. Record architecture decisions](adr/0001-record-architecture-decisions.md) | an ADR only for a decision that is hard to reverse, revisable until the first code, then superseded only |
| [0002. Database and functions location](adr/0002-firestore-location.md) | the `(default)` Firestore database, Standard edition, and Functions 2nd gen in `europe-west4` |
| [0003. Firebase Hosting and Functions on Blaze](adr/0003-firebase-hosting-and-functions-on-blaze.md) | hosting, database, auth and functions on the pay-as-you-go plan |
| [0004. React and Vite PWA](adr/0004-react-vite-pwa.md) | one PWA for browser, Android and iOS, views rewritten, core logic ported |
| [0005. Lesson pipeline as code plus the Claude API](adr/0005-lesson-pipeline-code-and-claude-api.md) | split and hash in code, one structured model call per changed section, scheduled checks |
| [0006. Auth: open sign-up and an admin claim](adr/0006-auth-open-signup-and-admin.md) | sign-up and sign-in with Google accounts only, an `admin` claim, a blocking registration switch |
| [0007. Data model](adr/0007-data-model.md) | collection layout, field-path progress writes, delta loading, own stats counters, read budget, backups, learner profile |
| [0008. Claude API and cost guards](adr/0008-claude-api-cost-guards.md) | every model limit and budget, service state, budget handler, model per task class |
| [0009. Google Doc access](adr/0009-google-doc-access.md) | sync through the runtime service account, a one-time Picker check of a named permission, one Doc per account |
| [0010. App Check provider and consent](adr/0010-app-check-and-consent.md) | reCAPTCHA Enterprise, a strictly necessary cookie pending the cookie inventory in stage "App MVP", Performance Monitoring after opt-in |
| [0011. Privacy and data rights](adr/0011-privacy-and-data-rights.md) | data locations, retention, export, one deletion function, named processors |

## Work plan

The stages, their scope and their exit criteria are in [roadmap.md](roadmap.md).
