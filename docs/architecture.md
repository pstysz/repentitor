# Architecture

## Context

RepENtitor turns a learner's lesson notes into English practice with spaced repetition.
Anyone can sign up, link a lesson source and train.
One operator runs the platform and pays for the model.
The app is a PWA on a managed backend.
Only server functions call the model.
This file describes the current shape and the work plan.
ADRs in `docs/adr/` hold the rationale and every limit and budget.
The legacy app keeps running until the "Cutover" stage, see [legacy-app.md](legacy-app.md) and [migration.md](migration.md).

## Roles

| Role | Who | How the role is granted |
|---|---|---|
| Learner | anyone who signs up | self sign-up, see ADR 0007 |
| Admin | the operator | an `admin` custom claim set once by a script in `tools/`, see ADR 0007 |

The operator also trains as a learner on the same account.

## Non-functional requirements

- Phone first: layouts work from 375 px wide.
- A returning user loads the app in under 2 s on 4G.
- A training card reacts in under 100 ms.
- Training works offline. Progress writes queue and sync on reconnect.
- Model features need a connection.
- Accessibility basics: keyboard use, labels and contrast. The "Delivery" stage checks them with axe.
- Availability is best effort. There is no on-call.
- Data loss tolerance is at most one day of progress.
- Where each kind of data is stored and processed is set out in ADR 0019.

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
        Container(auth, "Firebase Auth", "Identity Platform", "Email and Google sign-in, admin claim")
        Container(appcheck, "App Check", "Firebase", "Attests requests from the app")
        ContainerDb(db, "Firestore", "Document database", "Profiles, progress, content, usage, platform config, counters")
        Container(fn, "Cloud Functions", "TypeScript, packages/core", "Callable, scheduled, trigger and blocking functions")
        ContainerDb(backup, "Cloud Storage", "Bucket in the database region", "Daily JSON export")
        Container(budget, "Budget Pub/Sub topic", "Google Cloud Billing", "Budget threshold messages")
        Container(secrets, "Secret Manager", "Google Cloud", "Model API key")
        Container(ops, "Cloud Logging, Error Reporting, Cloud Monitoring", "Google Cloud", "Logs, error groups, alerts, uptime check")
    }
    Rel(learner, pwa, "Uses", "HTTPS")
    Rel(admin, pwa, "Uses the admin views", "HTTPS")
    Rel(pwa, auth, "Signs in")
    Rel(pwa, appcheck, "Gets tokens")
    Rel(pwa, db, "Reads content, writes own profile and progress, creates reports", "SDK with local cache")
    Rel(pwa, fn, "Model features, admin actions, client errors", "Callable")
    Rel(auth, fn, "beforeUserCreated", "Blocking function")
    Rel(fn, auth, "Blocks and deletes users, sets claims", "Admin SDK")
    Rel(budget, fn, "Triggers maintenance mode and the hard stop", "Pub/Sub")
    Rel(fn, db, "Writes content, usage, counters, audit log", "Admin SDK")
    Rel(fn, secrets, "Reads the key")
    Rel(fn, anthropic, "Messages API with structured outputs")
    Rel(fn, docs, "Fetches shared Docs", "Docs API")
    Rel(fn, fcm, "Sends reminders")
    Rel(fn, backup, "Writes the export")
    Rel(fn, github, "Creates approved issues")
    Rel(fn, ops, "Structured logs and errors")
```

## Data flow

- Sync: a schedule or the "Refresh" button starts it per learner. See ADR 0005 and ADR 0006.
- Core code splits the source into sections and hashes each one.
- Only new or changed sections go to the model. Output passes a schema check before any write.
- Training: the client checks answers with core code and writes its own progress.
- Reports: the learner creates a report document. A trigger applies a model patch to the content.
- A report that needs code waits for admin approval before it becomes an issue, see ADR 0016.
- Reminders: a scheduled function sends push at the learner's time and days.
- Admin actions run through functions and write the audit log.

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
    P->>L: Write the lesson progress and the daily log
    L-->>P: Listener update with the local write
    P-->>U: Show the verdict
    Note over L,DB: Writes queue while offline
    L->>DB: Sync the writes
```

## Data model

| Path | Holds | Written by |
|---|---|---|
| `users/{uid}` | account settings: UI language, timezone, reminder time and days, push tokens | the owner of the account |
| `students/{uid}` | learner profile: display name, origin, native language, CEFR level, interests | the owner of the account |
| `students/{uid}/sources/{sourceId}` | lesson source link and sync state | functions |
| `students/{uid}/lessons/{lessonId}` | lesson content | functions |
| `students/{uid}/progress/{lessonId}` | review state of one lesson | the owner of the account |
| `students/{uid}/words`, `hard`, `days`, `meta` | as in the legacy app | the owner of the account |
| `students/{uid}/reports/{id}` | error reports | learner creates, functions update |
| `usage/{uid}/...` | model requests and cost counters | functions |
| `platform/config` | registration switch, model switch, limits, model per task class, model prices | admin through a function |
| `platform/stats/...` | aggregated counters | functions |
| `auditLog/{id}` | admin actions | functions |

Onboarding creates `users/{uid}` and `students/{uid}` for the new account, see ADR 0007.
A load reads the settings, the profile, the lesson list and the per-lesson progress documents.
That is tens of reads, not hundreds, see ADR 0008.
One answered card writes one progress document and one daily log document.
The free read quota is per project, see ADR 0008.
The read budget is `reads per load × loads per day × learners < daily free read quota`.
Functions keep aggregated counters for stats and telemetry.
The admin panel never scans user documents.

## Offline

The database client uses a persistent local cache with the multi-tab manager, see ADR 0004.
Lessons, training and progress writes work offline.
Writes queue and sync on reconnect.
These features need a connection: level 2 hints, "ask Claude", sentence grading, sync and level suggestion.
The UI says when a feature is unavailable offline.

## Backup and export

Lesson content can be rebuilt from the source document.
Progress cannot, so backups protect progress.
A daily scheduled function writes one JSON export to a storage bucket in the same region.
The in-app export gives each learner all own data as JSON, see ADR 0019.

## Cost guards

The operator's model key is the only key. It lives in a secret store.
Every model call goes through a function that checks the limits first and records the cost after.
Guards act per user, globally, on new accounts and on the cloud bill.
Over a limit, model features turn off and training on existing exercises continues.
A cloud budget message turns on maintenance mode and later a hard stop.
Billing stays attached, and one switch restores service.
The function picks the model per task class from an allowlist.
The client never sends a model id.
Every limit, budget, threshold and default model is in ADR 0012.

## Observability

Functions write structured JSON logs with ids only.
Error grouping covers functions and the client.
A global client handler sends errors to a function behind app attestation and a rate limit.
Every model call logs the model, tokens, duration, cost and schema result.
Client performance monitoring measures load time and network calls.
Email alerts fire on the function error rate and on sync failures for many learners.
They also fire on schema validation failures, model API errors and rate limits.
A failed uptime check of `<APP_DOMAIN>` and the budget thresholds alert too.
The admin panel has a Health tab and shows aggregated telemetry counters.
There are no per-person event logs, no cookies and no third-party analytics.
See ADR 0018.

## Privacy

The operator is the data controller.
The app publishes a privacy policy and terms.
ADR 0019 sets out where each kind of data is stored and processed.
Lesson notes and profile fields go to the model provider, which the privacy policy names as a processor.
A learner can export all own data and delete the account.
Deletion removes the account's documents in every collection.
Logs, issues and commits never carry names, emails, profile values or lesson text.
The repository holds synthetic fixtures only.
The minimum age and the remaining data rights are in ADR 0019.

## Decisions

| ADR | Decision |
|---|---|
| [0001. Record architecture decisions](adr/0001-record-architecture-decisions.md) | one immutable ADR per decision, replaced only by a superseding ADR |
| [0002. Firestore location](adr/0002-firestore-location.md) | one EU region for the database, functions in the same region |
| [0003. Firebase Hosting and Functions on Blaze](adr/0003-firebase-hosting-and-functions-on-blaze.md) | hosting, database, auth and functions on the pay-as-you-go plan |
| [0004. React and Vite PWA](adr/0004-react-vite-pwa.md) | one PWA for browser, Android and iOS, views rewritten, core logic ported |
| [0005. Lesson pipeline as code plus the Claude API](adr/0005-lesson-pipeline-code-and-claude-api.md) | split and hash in code, one structured model call per changed section |
| [0006. Lesson sources and splitting](adr/0006-lesson-sources-and-splitting.md) | a source port with adapters, heading split first, stored model split as fallback |
| [0007. Auth: open sign-up and an admin claim](adr/0007-auth-open-signup-and-admin.md) | email or Google sign-up, verified email, an `admin` claim, a blocking registration switch |
| [0008. Progress per lesson](adr/0008-progress-per-lesson.md) | one progress document per lesson |
| [0009. Repo, tests and CI](adr/0009-repo-tests-ci.md) | npm workspaces, most tests in core, keyless CI deploys |
| [0010. Delivery and release](adr/0010-delivery-and-release.md) | squash merge with Conventional titles, release-please, secret and message checks |
| [0011. Migration: dual run and rollback](adr/0011-migration-dual-run-rollback.md) | a dual run with a success criterion, a rollback and an idempotent import |
| [0012. Claude API and cost guards](adr/0012-claude-api-cost-guards.md) | every limit and budget, maintenance mode, hard stop, model per task class |
| [0013. Agent-driven workflow](adr/0013-agent-driven-workflow.md) | spec, plan, worktree, TDD, review and PR with owner approval gates |
| [0014. Learner profile](adr/0014-learner-profile.md) | a learner-owned profile with a suggested CEFR level |
| [0015. Google Doc access](adr/0015-google-doc-access.md) | the learner shares the Doc with the runtime service account, one Doc per account |
| [0016. Error reports and GitHub issues](adr/0016-error-reports-and-issues.md) | model patches for content errors, issues with ids only after admin approval |
| [0017. UI languages](adr/0017-ui-languages.md) | message catalogs with `en` and `pl`, explanations in the native language |
| [0018. Observability](adr/0018-observability.md) | structured logs, error grouping, email alerts, own telemetry counters |
| [0019. Privacy and data rights](adr/0019-privacy-and-data-rights.md) | data locations, export, deletion and named processors |

## Work plan

The work runs in twelve stages, in the order below.
Each stage is one GitHub milestone, one branch and one PR.
Each stage gets its own spec and plan before any code.
Scope and exit criteria live only in this section.
The estimate is 23 to 28 days in total.
It is a planning number, not a project limit.
The "Cutover" stage follows the "Automation" stage, so sync runs automatically from its first day.

### Stage 0: Setup

- Goal: the owner prepares every account and check that later stages need.
- Scope: a Firebase project on Blaze, the database location, budget alerts, the Anthropic key and its spend limit.
  Identity Platform, App Check, the domain, the Google Cloud budget topic and an EU log bucket.
  The Docs API, the runtime service account and Workload Identity Federation.
- Open checks: each one has a recorded outcome before the stage ends.

| Check | Verifies |
|---|---|
| Doc access | the runtime service account reads a Doc that a test learner shares with it |
| Sharing settings | the minimal Doc sharing setting that sync needs is known |
| Export format | a real Doc flattens as the splitter expects |
| Silent failure | a sync that reads nothing raises an alert |
| Free tier | Identity Platform costs nothing for the expected users |
| Auth email | Auth emails arrive from `<APP_DOMAIN>` |
| Hard stop | on a scratch project, a budget message applies the hard stop and one switch restores service |
| Consent | whether Performance Monitoring needs a consent banner is settled |

- Exit criteria: every account exists and every open check has a recorded outcome.
  A failed check becomes an issue or a new ADR before the "Core logic" stage.
- Dependencies: none.
- Deferred: none.

### Stage 1: Core logic

- Goal: pure, tested logic in `packages/core` and the repository tooling.
- Scope: answer checking, SRS, session mix and stats.
  Doc flatten, split, hash, the zod lesson schema and the `crossword` builder.
  The repetition algorithm ADR, FSRS or the legacy Leitner boxes. Vitest and basic CI.
- Exit criteria: `npm run check` passes locally and in CI.
  Core results match the legacy app on the synthetic fixtures. The repetition algorithm ADR is accepted.
- Dependencies: none.
- Deferred: `npm run check` runs Biome, typecheck and unit tests, identically in `pre-commit` and CI.
  CI checks the PR title with commitlint and the PR body with gitleaks. gitleaks scans full history in CI.
  Dependabot grouped weekly. Biome a11y and React hooks rules, and the floating-promise rule per ADR 0009.
  Also knip, zod, coverage, `.editorconfig`, `engines` and `.nvmrc`.
  Pin a TypeScript version that ships `tsserver`, so the TypeScript language server plugin works.
  Revisit a dedicated architecture review seat after this stage's PR.

### Stage 2: Data

- Goal: the database model and rules for many learners, proven on the emulator.
- Scope: the data model with per-lesson progress.
  Rules for many learners and the `admin` claim, with emulator tests.
  A trial import of real lessons into the emulator, see [migration.md](migration.md).
  A JSON export script. Onboarding creates the content space keyed by the uid.
- Exit criteria: emulator rule tests pass for owner writes, function-only content, uid-keyed content reads and the `admin` claim.
  The trial import runs twice with the same result. The import accepts the export script's output.
- Dependencies: the "Core logic" stage.
- Deferred: a CI job on the Firestore emulator with Java and the emulator cache. The JSON export script.

### Stage 3: App MVP

- Goal: a learner signs up, onboards and trains on seeded content in the PWA.
- Scope: sign-up, onboarding, profile, `en` and `pl` UI, lessons, training and progress.
  PWA shell, offline cache, client error handler, performance monitoring and telemetry counters.
  Seeded content with a sync stub until the "Claude integration" stage.
- Exit criteria: the owner approved the mockups, and `DESIGN.md` exists.
  A Playwright path takes a fresh account to a first exercise at phone width.
  Offline training queues writes that sync on reconnect.
  A component test shows a card reacting in under 100 ms. `/impeccable audit` ran once at the end.
- Dependencies: the "Data" stage.
- Deferred: a design step with mockups for owner review before any view code.
  `DESIGN.md` with palette, type scale, spacing and named anti-patterns, and `.claude/rules/ui.md`.
  After the mockups, pick styling, router, accessible primitives and message catalog libraries.
  `ui.md` forbids hard-coded UI strings.
  README screenshots and CI badge.

### Stage 4: App complete

- Goal: the remaining learner tools of the legacy app.
- Scope: my words, hard items, progress charts, export, settings and the report form.
  Push reminders in the learner's timezone.
- Exit criteria: component tests check each tool against its behaviour in [legacy-app.md](legacy-app.md).
  The export holds every collection of the account.
  A reminder arrives at the set time on Android and on an iOS Home Screen app.
- Dependencies: the "App MVP" stage.
- Deferred: none.

### Stage 5: Claude integration

- Goal: the lesson pipeline and the interactive model features run within the cost guards.
- Scope: the pipeline as a library and a CLI with structured outputs and golden tests.
  Profile-aware prompts, the model split fallback and the import cap.
  Interactive features: level 2 hints, "ask Claude", sentence grading and word suggestions.
  The level suggestion. Per-user and global cost guards, and model call logs.
- Exit criteria: golden tests pass for each allowlisted model.
  The CLI imports a synthetic source end to end. Only changed sections reach the model.
  Each interactive feature returns a schema-valid answer in an emulator test.
  The level suggestion never overwrites the learner's level.
  A request over a limit is rejected and logged.
- Dependencies: the "Setup", "Core logic" and "Data" stages.
- Deferred: prompts as versioned files and a zod schema per model output.
  Golden tests on recorded responses.

### Stage 6: Automation

- Goal: sync, reports and backups run without the operator.
- Scope: scheduled sync per learner, the reports trigger and sanitized GitHub issues.
  The daily backup function. Structured logs and email alerts.
- Exit criteria: a source edit reaches the app after the next scheduled run.
  A report gets a content patch, or a code-fix report lands in the approval queue.
  A restore test rebuilds progress from one backup export.
  An injected function error sends an alert email. Logs hold no names, emails or lesson text.
- Dependencies: the "Claude integration" and "App complete" stages.
- Deferred: structured logs and an alert on function errors.
  Reports that need a code fix become issues from `bug.md`.

### Stage 7: Platform

- Goal: the operator controls accounts, costs and health from the admin panel.
- Scope: admin panel with Health and Telemetry, audit log, registration switch.
  Block user, account deletion, per-user limit override, model per task class.
  Full App Check, uptime check, maintenance mode, budget hard stop.
- Exit criteria: every admin action writes an audit entry.
  A blocked user loses sessions but keeps data. A deleted account leaves no document.
  A limit override and a model change apply. A closed switch rejects a sign-up.
  App Check rejects unattested calls to Firestore and every function.
  The admin creates a sanitized issue from the queue.
  On a scratch project, a budget message triggers maintenance mode, the hard stop and a restore.
- Dependencies: the "Automation" and "App complete" stages.
- Deferred: Health and Telemetry tabs, audit log, deletion, registration switch.
  App Check for Firestore and every function. Uptime check.
  Maintenance mode and hard stop, scratch project first.

### Stage 8: Delivery

- Goal: every release reaches production through CI, with a preview per PR.
- Scope: production deploy from CI, PR previews, Playwright smoke paths and release-please.
- Exit criteria: a PR gets a preview deploy. Smoke paths and axe checks pass in CI.
  Lighthouse CI asserts the PWA criteria and a returning load under 2 s on a 4G profile.
  Merging the release PR tags a version, writes the changelog and deploys production.
- Dependencies: the "Setup" and "App MVP" stages.
- Deferred: release-please in manifest mode with one root package and one changelog.
  Its PRs use a GitHub App token. PRs created with `GITHUB_TOKEN` do not trigger CI.
  Checks with axe in Playwright e2e. Lighthouse CI with a PWA assertion. `SECURITY.md`.

### Stage 9: Cutover

- Goal: the operator's legacy data becomes the first account, and the legacy app retires.
- Scope: a dual run, the final export and import as the operator's account and the rollback plan.
  The legacy jobs are disabled. See ADR 0011 and [migration.md](migration.md).
- Exit criteria: the success criterion of ADR 0011 holds. The legacy jobs are disabled.
  The milestone's cleanup issues are closed.
- Cleanup issues: remove `app/index.html` and `sync/*.md` after the dual run.
  Disable the legacy scheduled jobs and the legacy artifact per the rollback plan.
- Dependencies: the "Automation" and "Delivery" stages.
- Deferred: none.

### Stage 10: Public launch

- Goal: anyone can sign up at `<APP_DOMAIN>` and train.
- Scope: the domain, the privacy policy, the terms, acceptance of the Google and Anthropic data processing terms, open registration and cost monitoring.
- Exit criteria: a fresh test account signs up at `<APP_DOMAIN>`, links a synthetic Doc and finishes a session.
  The operator has reviewed the privacy policy and the terms.
  The operator has accepted the Google and Anthropic data processing terms.
  A test model call shows the same cost in the admin panel and in the Anthropic console.
- Dependencies: the "Platform", "Cutover" and "Delivery" stages.
- Deferred: the domain, the privacy policy and terms reviewed by the operator, and the accepted data processing terms.
  Open registration and cost monitoring.

### Stage 11: Publish the repository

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
