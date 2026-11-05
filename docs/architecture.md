# Architecture

## Context

RepENtitor turns a learner's lesson notes into English practice with spaced repetition.
Anyone can sign up, link a lesson source and train.
One operator runs the platform and pays for the model.
The app is a PWA on a managed backend.
Only server functions call the model.
This file describes the current shape and the work plan.
ADRs in `docs/adr/` hold the decisions that are hard to reverse, with their rationale and numbers.
This file holds the other decisions, each with its reason.
The legacy app keeps running until the "Cutover" stage, see [legacy-app.md](legacy-app.md) and [migration.md](migration.md).

## Roles

| Role | Who | How the role is granted |
|---|---|---|
| Learner | anyone who signs up | self sign-up, see ADR 0006 |
| Admin | the operator | an `admin` custom claim set once by a script in `tools/`, see ADR 0006 |

The operator also trains as a learner on the same account.
Admin access has a recovery path: a second admin account, or a script in `tools/` that sets the claim.
The script never uses a key file.

## Non-functional requirements

- Phone first: layouts work from 375 px wide.
- A returning user loads the app in under 2 s on 4G.
- A training card reacts in under 100 ms.
- Training works offline. Progress writes queue and sync on reconnect.
- Model features need a connection.
- Accessibility basics: keyboard use, labels and contrast. The "Delivery" stage checks them with axe.
- Availability is best effort. There is no on-call.
- Data loss tolerance is at most one day of progress.
- Where each kind of data is stored and processed is set out in ADR 0011.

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

## Data flow

- Sync: a schedule or the "Refresh" button starts it per learner, see ADR 0005.
- Core code splits the source into sections and hashes each one.
- Only new or changed sections go to the model. Output passes a schema check before any write.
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
Without those headings, one model call marks the boundaries. The split is stored and reused by later syncs.
A learner has one source in the first version. The data model allows more.

### Sync runs
A run takes a lease `{runId, at}` on the source document in a transaction.
A second run exits while the lease is held, so two runs never write the same lessons.
A lease older than the function timeout counts as free, so a crashed run does not block sync.
A failed run records the error in the source and in `platform/admin/syncFailures/{uid}`.
After 3 failed runs in a row, the source leaves the schedule.
That mirror is the dead-letter list. The admin panel shows it.
The learner's "Refresh" or an admin retry returns the source to the schedule.
The next successful run removes the mirror entry.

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

The app uses the `(default)` Firestore database.
[ADR 0007](adr/0007-data-model.md) holds the rationale, the invariants, the budgets and the backup numbers.
The [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md) holds the field rules and the mechanisms.

| Path | Holds | Written by |
|---|---|---|
| `users/{uid}` | account settings: UI language, timezone, reminder time and days. Push tokens and consent entries | the learner. Functions write consent entries and remove rejected push tokens |
| `students/{uid}` | learner profile: display name, origin, native language, CEFR level, interests, `levelSuggestion`, `openReports`, `reportSeq` | the learner. Functions write `levelSuggestion`. The learner raises `openReports` and `reportSeq` only by +1, in the batch that creates one report |
| `students/{uid}/sources/{sourceId}` | Doc link, section hashes, sync state and lease | functions |
| `students/{uid}/lessons/{lessonId}` | lesson content, explanations of hard items, tombstone of a removed lesson | functions |
| `students/{uid}/progress/{lessonId}` | review state of the items and exercises of one lesson | the learner, field paths only |
| `students/{uid}/words/{pageId}` | a capped page of own words of one month, with their review state and explanations | the learner, field paths only. Functions write explanations |
| `students/{uid}/stats/{YYYY-MM}` | day counters of one month | the learner, increments |
| `students/{uid}/stats/summary` | cache of streak, last day, due and hard counts, recomputed at each start | the learner, last write wins |
| `students/{uid}/reports/r{reportSeq}` | error reports | learner creates, functions update |
| `docLinks/{sha256(docId)}` | one Doc, one account | functions, in a transaction |
| `usage/{uid}` | limit override, requests and cost of the current month and day | functions |
| `usage/{uid}/months/{YYYY-MM}` | closed months | functions |
| `platform/config` | `serviceState`, switches, limits, model per task class, model prices, policy and terms versions | functions. The budget handler raises `serviceState`. Other changes go only through admin functions |
| `platform/usage` | global cost, cost of deleted accounts, import pool and sign-ups of the current month | functions |
| `platform/usage/months/{YYYY-MM}` | closed months | functions |
| `platform/stats/days/{YYYY-MM-DD}` | daily platform aggregate | a scheduled function |
| `platform/admin/reports/{uid}_{reportId}` | admin mirror of reports that are not final, with the `uid` | functions |
| `platform/admin/syncFailures/{uid}` | admin mirror of failing syncs | functions |
| `auditLog/{id}` | admin actions, with the `subjectUid` of the account acted on | functions |

Onboarding creates `users/{uid}` and `students/{uid}` for the new account, see the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md#onboarding-and-consent).
A start renders from the local cache.
It then reads only the lessons, progress documents and word pages changed since the last sync.
The app keeps no listener on lessons or progress.
One answered card writes one progress document with field-path writes.
Day counters are increments that the app flushes in batches.
The app increments activity counters only in the learner's own `stats` documents.
A scheduled function sums them daily into `platform/stats`. A learner never writes `platform/*`.
The admin panel reads `platform/*` mirrors and never scans learner collections.

## Offline

The database client uses a persistent local cache with the multi-tab manager, see the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md#offline-cache).
Lessons, training and progress writes work offline.
Writes queue and sync on reconnect.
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
Guards act per user and per minute, globally, on new accounts and on the cloud bill.
Over a limit, or while `serviceState` is not `normal`, model features turn off.
Exercises whose grading needs the model, such as `translate`, then leave the session mix.
Training on the other exercises continues.
A cloud budget message raises `platform/config.serviceState`, see ADR 0008.
The function picks the model per task class from an allowlist.
The client never sends a model id.
Every limit, budget, threshold and default model is in ADR 0008.

## Error reports

A learner reports a wrong exercise or a bug as a document in `students/{uid}/reports`.
A Firestore trigger processes it.
The model returns a schema-validated patch, and the trigger applies it to the learner's content.
The patch runs the cost guard like any model call, see ADR 0008.
The number of open reports per learner is capped, counted in `openReports`. The cap is in ADR 0008.
A report that needs code goes to an admin approval queue.
The admin creates a GitHub issue from `bug.md` or rejects the report.
The issue carries only lesson and item ids, the category and the exercise type.
It never carries a uid or any personal data.
Reason: the repository is public, so automatic issues would invite spam and expose learners.

## UI languages

Every user-visible text lives in one catalog file per language in the repository.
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
There are no per-person event logs and no third-party analytics.
Performance Monitoring measures load time and network calls, and loads only after the learner opts in.
The only cookie is the reCAPTCHA cookie of App Check.
ADR 0010 treats it as strictly necessary, pending the cookie inventory in stage "App MVP".
Logs stay in an EU bucket, with the retention of ADR 0011.

## Privacy

The operator is the data controller.
The app publishes a privacy policy and terms.
ADR 0011 sets out where each kind of data is stored and processed.
Lesson notes and profile fields go to the model provider, which the privacy policy names as a processor.
A learner can export all own data and delete the account.
One callable function deletes an account, for the learner and for the admin, see ADR 0011.
Deletion removes the account's documents in every collection. Audit entries stay without the account's uid.
Logs, issues and commits never carry names, emails, profile values or lesson text.
The repository holds synthetic fixtures only.
The minimum age and the remaining data rights are in ADR 0011.

## Repository and delivery

npm workspaces hold `packages/core`, `app` and `functions`, because npm needs no extra tool.
Most tests live in `packages/core`, because pure logic gives fast and stable feedback.
One rules test file runs on the emulator. A few component tests and two or three Playwright smoke paths cover the UI.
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
| [0005. Lesson pipeline as code plus the Claude API](adr/0005-lesson-pipeline-code-and-claude-api.md) | split and hash in code, one structured model call per changed section, a check every 6 hours |
| [0006. Auth: open sign-up and an admin claim](adr/0006-auth-open-signup-and-admin.md) | sign-up and sign-in with Google accounts only, an `admin` claim, a blocking registration switch |
| [0007. Data model](adr/0007-data-model.md) | collection layout, field-path progress writes, delta loading, own stats counters, read budget, backups, learner profile |
| [0008. Claude API and cost guards](adr/0008-claude-api-cost-guards.md) | every model limit and budget, service state, budget handler, model per task class |
| [0009. Google Doc access](adr/0009-google-doc-access.md) | sync through the runtime service account, a one-time Picker check of a named permission, one Doc per account |
| [0010. App Check provider and consent](adr/0010-app-check-and-consent.md) | reCAPTCHA Enterprise, a strictly necessary cookie pending the cookie inventory in stage "App MVP", Performance Monitoring after opt-in |
| [0011. Privacy and data rights](adr/0011-privacy-and-data-rights.md) | data locations, retention, export, one deletion function, named processors |

## Work plan

The work runs in thirteen stages, in the order below.
Each stage gets one GitHub milestone when it starts, one branch and one PR.
Each stage gets its own spec and plan before any code.
Scope and exit criteria live only in this section.
"Deferred" lists work that is out of the stage and picked up by a later stage.
A check that fails becomes an issue or a superseding ADR before its stage continues.
The "Pipeline spike" stage tests the prompts on real notes before the lesson schema gets built upon.
The "Delivery" stage follows the "App MVP" stage, so every later stage ships through CI.
The "Cutover" stage follows the "Automation" stage, so sync runs automatically from its first day.

### Stage 0: Setup

- Goal: the owner prepares the Google Cloud project, proves Doc access and sets a budget alert.
  Every other account and setting moves to the first stage that uses it.
- Done: the Firebase project exists on Blaze.
  The `(default)` database is in `europe-west4`, Standard edition, and its free tier is confirmed.
  The Docs API is enabled, and `doc-sync`, the service account the sync functions run as, exists.
  Doc access and sharing settings: the checks passed, with the facts in [ADR 0009](adr/0009-google-doc-access.md).
  Free tier: Google sign-in falls in the Identity Platform free tier of [ADR 0006](adr/0006-auth-open-signup-and-admin.md).
- Scope: a Google Cloud budget alert by email on the budget of [ADR 0008](adr/0008-claude-api-cost-guards.md).
- Exit criteria: the budget alert exists.
- Dependencies: none.
- Deferred: none.

### Stage 1: Core logic

- Goal: pure, tested logic in `packages/core` and the repository tooling.
- Scope: the first task is the repetition algorithm ADR, FSRS or the legacy Leitner boxes.
  It includes the mapping of legacy review states to the new entry state, and a test of that mapping.
  The test uses a synthetic legacy review-state fixture in `seed/`, in the shape of [legacy-app.md](legacy-app.md).
  Then answer checking, SRS, session mix and stats.
  The session mix follows the model-graded exercise rule of [Cost guards](#cost-guards).
  `mergeProgress` per ADR 0007, and its test `packages/core/src/progress/merge.test.ts` with the cases in the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md#tests).
  Split, hash, the zod lesson schema and the `crossword` builder.
  Vitest and basic CI. `npm run check` runs Biome, typecheck and unit tests, identically in `pre-commit` and CI.
  CI checks the PR title with commitlint and the PR body with gitleaks. gitleaks scans full history in CI.
  CI checks on every PR that the branch changes `docs/status.md` against `origin/main`.
  Dependabot runs monthly, grouped per ecosystem, with the commit prefixes `build:` for npm and `ci:` for GitHub Actions.
  A weekly `npm audit` workflow opens an issue on failure, or updates the open one.
  CI workflows set `permissions: contents: read`, a `concurrency` group that cancels older runs, and `timeout-minutes`.
  Biome a11y and React hooks rules, and its floating-promise rule if the installed version has one.
  A Biome `noRestrictedImports` rule keeps Firebase and Node imports out of `packages/core`.
  `tsconfig.base.json` adds `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` and `noImplicitReturns`.
  Also knip with `includeEntryExports`, coverage, `.editorconfig`, `engines` and `.nvmrc`.
  `npm run check` includes a docs link check. It resolves every relative link and every backticked repository path.
  Vitest tests run the `commit-msg`, `pre-commit` and `pre-push` hooks as subprocesses.
  A PostToolUse hook runs `biome check --write` on each file an agent edits.
  The branch review gives a verdict per acceptance criterion: `met` with `file:line` or a test, `not met` or `not verifiable`.
  It extends the reviewer report contract of the `commit-changes` skill.
  A defect found after the first review gets a test, a lint rule or a hook in the same PR.
  dependency-cruiser is a later option, once a third workspace lands.
  Pin a TypeScript version that ships `tsserver`, so the TypeScript language server plugin works.
- Exit criteria: `npm run check` passes locally and in CI.
  Core results match the legacy app on the synthetic fixtures. The repetition algorithm ADR is accepted.
- Dependencies: none.
- Deferred: none.

### Stage 2: Pipeline spike

- Goal: the prompts and the lesson schema are proven on real notes before other stages depend on them.
- Scope: a CLI that runs real notes through the prompts and reports the output and the cost.
  The Doc flatten, built and tested against one real Doc export.
  Private fixtures live in the gitignored `private/` folder and never enter git.
  The Anthropic API key and its console spend limit of [ADR 0008](adr/0008-claude-api-cost-guards.md).
- Exit criteria: the CLI processes the real export end to end.
  Each section's output passes the zod lesson schema, or the failure is recorded.
  The report gives tokens and cost per section and per model, compared with the estimate of ADR 0005.
  Findings that change the lesson schema or a prompt are recorded before the "Data" stage.
- Dependencies: the "Setup" and "Core logic" stages.
- Deferred: none.

### Stage 3: Data

- Goal: the database model and rules for many learners, proven on the emulator.
- Scope: the data model with per-lesson progress, per [ADR 0007](adr/0007-data-model.md).
  The stage spec starts from the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md).
  Rules for many learners and the `admin` claim, with emulator tests.
  A trial import of real lessons into the emulator, see [migration.md](migration.md).
  A JSON export script. Onboarding creates the content space keyed by the uid.
  A CI job on the Firestore emulator with Java and the emulator cache.
- Exit criteria: emulator rule tests pass for learner writes, function-only content, uid-keyed content reads and the `admin` claim.
  The trial import runs twice with the same result. The import accepts the export script's output.
- Dependencies: the "Core logic" and "Pipeline spike" stages.
- Deferred: none.

### Stage 4: App MVP

- Goal: a learner signs up, onboards and trains on seeded content in the PWA.
- Scope: sign-up, onboarding, profile, `en` and `pl` UI, lessons, training and progress.
  Identity Platform with Google sign-in.
  App Check with reCAPTCHA Enterprise in monitor mode, so the cookie inventory sees it.
  Enforcement follows in the "Platform" stage as "Full App Check".
  Onboarding asks the learner to confirm the minimum age of ADR 0011.
  First a design step with mockups for owner review, before any view code.
  `DESIGN.md` with palette, type scale, spacing and named anti-patterns.
  `.claude/rules/ui.md`, which forbids hard-coded UI strings.
  After the mockups, pick styling, router, accessible primitives and message catalog libraries.
  PWA shell, offline cache, client error handler, performance monitoring and telemetry counters.
  Seeded content with a sync stub until the "Claude integration" stage.
  README screenshots and CI badge.
  A cookie and storage inventory of a fresh browser profile with App Check and Performance Monitoring.
- Exit criteria: the owner approved the mockups, and `DESIGN.md` exists.
  The cookie inventory is recorded, and it feeds issue #15.
  It decides the acceptance of ADR 0010, before App Check and Performance Monitoring ship.
  A Playwright path takes a fresh account to a first exercise at phone width.
  Offline training queues writes that sync on reconnect.
  A component test shows a card reacting in under 100 ms. `/impeccable audit` ran once at the end.
- Dependencies: the "Data" stage.
- Deferred: none.

### Stage 5: Delivery

- Goal: every release reaches production through CI, with a preview per PR.
- Scope: production deploy from CI, PR previews, Playwright smoke paths and release-please.
  Workload Identity Federation for the CI deploy.
  release-please runs in manifest mode with one root package and one changelog.
  Its PRs use a GitHub App token, because PRs created with `GITHUB_TOKEN` do not trigger CI.
  axe checks in the Playwright paths. Lighthouse CI with a PWA assertion. `SECURITY.md`.
- Exit criteria: a PR gets a preview deploy. Smoke paths and axe checks pass in CI.
  Lighthouse CI asserts the PWA criteria and a returning load under 2 s on a 4G profile.
  Merging the release PR tags a version, writes the changelog and deploys production.
- Dependencies: the "Setup" and "App MVP" stages.
- Deferred: none.

### Stage 6: App complete

- Goal: the remaining learner tools of the legacy app.
- Scope: my words, hard items, progress charts, export, settings and the report form.
  Push reminders in the learner's timezone.
- Exit criteria: component tests check each tool against its behaviour in [legacy-app.md](legacy-app.md).
  The export holds every collection of the account.
  A reminder arrives at the set time on Android and on an iOS Home Screen app.
- Dependencies: the "App MVP" and "Delivery" stages.
- Deferred: none.

### Stage 7: Claude integration

- Goal: the lesson pipeline and the interactive model features run within the cost guards.
- Scope: the pipeline library and CLI, built from the spike, with structured outputs.
  The EU log bucket of ADR 0011, before the first function writes logs.
  Profile-aware prompts as versioned files, the model split fallback and the import cap.
  A zod schema per model output. Golden tests on recorded responses.
  The Doc link flow of ADR 0009.
  A Doc link proof with the Google Picker, including a Doc whose editors cannot share.
  Interactive features: level 2 hints, "ask Claude", sentence grading and word suggestions.
  The level suggestion. Per-user and global cost guards, the burst limit and model call logs.
- Exit criteria: golden tests pass for each allowlisted model.
  The Doc link proof passes. If it fails, a superseding ADR records the fallback of ADR 0009.
  The CLI imports a synthetic source end to end. Only changed sections reach the model.
  Each interactive feature returns a schema-valid answer in an emulator test.
  The level suggestion never overwrites the learner's level.
  A request over a limit is rejected and logged.
  A golden test shows that the pipeline prompt leaves out private stories, gossip and offensive content, per ADR 0011.
- Dependencies: the "Setup", "Pipeline spike", "Data" and "App MVP" stages.
- Deferred: none.

### Stage 8: Automation

- Goal: sync, reports and backups run without the operator.
- Scope: scheduled sync per learner with the lease and the dead-letter path.
  The reports trigger. Reports that need a code fix become sanitized issues from `bug.md`.
  The Firestore backup schedule. Structured logs and email alerts.
  A silent failure alert. It fires when a sync's Doc read returns an error, an empty body or no sections.
  A check of what the Docs API returns after the share with `doc-sync` is revoked.
- Exit criteria: a source edit reaches the app after the next scheduled run.
  A test raises the silent failure alert for each of its three cases.
  The Docs API response to a revoked share is recorded, and that response raises the alert.
  A source that fails 3 runs in a row appears in the dead-letter list and leaves the schedule.
  A report gets a content patch, or a code-fix report lands in the approval queue.
  A restore test rebuilds progress from one scheduled backup.
  An injected function error sends an alert email. Logs hold no names, emails or lesson text.
- Dependencies: the "Claude integration" and "App complete" stages.
- Deferred: none.

### Stage 9: Platform

- Goal: the operator controls accounts, costs and health from the admin panel.
- Scope: admin panel with Health and Telemetry, audit log, registration switch.
  Block user, account deletion, per-user limit override, model per task class.
  The admin recovery script. Lesson regeneration after a prompt change.
  Full App Check, uptime check, maintenance mode, budget hard stop.
  The Pub/Sub topic for Google Cloud budget notifications.
  The stage spec designs the items "Open until the Platform stage spec" of ADR 0008.
  It covers in-flight cost, the daily rebuild, the import pool, registration close, the import backlog and the spend cap.
- Exit criteria: every admin action writes an audit entry.
  Emulator tests cover each open cost accounting item of ADR 0008.
  A blocked user loses sessions but keeps data.
  After the second pass, a deleted account leaves no document with its uid.
  A limit override and a model change apply. A closed switch rejects a sign-up.
  App Check rejects unattested calls to Firestore and every function.
  The admin creates a sanitized issue from the queue.
  On a scratch project, a budget message triggers maintenance mode, the hard stop and a restore.
  An emulator test with `serviceState` set to `hardStop` refuses a model call and accepts a queued progress write.
- Dependencies: the "Automation" and "App complete" stages.
- Deferred: none.

### Stage 10: Cutover

- Goal: the operator's legacy data becomes the first account, and the legacy app retires.
- Scope: the one-day cutover of [migration.md](migration.md).
  A final legacy export, its import as the operator's account and one due-count comparison on that export.
  The operator's Doc link, with section hashes seeded from the imported lessons.
  A rollback only within the first day, from the final export.
- Exit criteria: the due counts of both apps match on the final export.
  The first sync after cutover generates only the sections the tutor changed after the export.
  The legacy jobs and the legacy artifact are disabled.
  The milestone's cleanup issues are closed.
- Cleanup issues: remove `app/index.html` and `sync/*.md` after the first day, when rollback ends.
  Disable the legacy scheduled jobs and the legacy artifact on cutover day.
- Dependencies: the "Automation" and "Delivery" stages.
- Deferred: none.

### Stage 11: Public launch

- Goal: anyone can sign up at `<APP_DOMAIN>` and train.
- Scope: the domain, the privacy policy and the terms.
  Acceptance of the Google and Anthropic data processing terms. Open registration and cost monitoring.
- Exit criteria: a fresh test account signs up at `<APP_DOMAIN>`, links a synthetic Doc and finishes a session.
  The operator has reviewed the privacy policy and the terms.
  The operator has accepted the Google and Anthropic data processing terms.
  A test model call shows the same cost in the admin panel and in the Anthropic console.
- Dependencies: the "Platform", "Cutover" and "Delivery" stages.
- Deferred: none.

### Stage 12: Publish the repository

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
