# Stage spec: Platform

Status: Approved by the owner on 2026-12-06. It holds the mechanisms of stage "Platform" in [roadmap.md](../roadmap.md#stage-9-platform).

The decisions live elsewhere. This file holds the mechanisms behind them and the tests that prove them.

- [ADR 0006](../adr/0006-auth-open-signup-and-admin.md): the `admin` claim, admin actions through functions and the blocking sign-up function.
- [ADR 0007](../adr/0007-data-model.md): the paths, their writers and the admin read invariants.
- [ADR 0008](../adr/0008-claude-api-cost-guards.md): the limits, the service state, the budget handler, the registration guards and the items [Open until the Platform stage spec](../adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec).
- [ADR 0010](../adr/0010-app-check-and-consent.md): the App Check provider.
- [ADR 0011](../adr/0011-privacy-and-data-rights.md): account deletion, the locations of account data and the logging rule.
- [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md): batch reservations and the first import pool on the Batch path.
- [Prompt versions](../architecture.md#prompt-versions) and [Sync runs](../architecture.md#sync-runs): lesson regeneration and the admin retry.
- [Inactive learners](pipeline-spike.md#inactive-learners): the sync pause and its measured saving.
- The [Data](data.md), [Claude integration](claude-integration.md), [Automation](automation.md), [Error reports](error-reports.md) and [App complete](app-complete.md) stage specs: the documents, the cost guard, sync, reports and the export that this stage extends.
- The [Handoffs of the Public launch stage spec](public-launch.md#handoffs): the registration switch, account deletion and the Statistics tab.

Current values are in [parameters.md](../parameters.md).
Vendor facts without a source here come from the sources of those ADRs.

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Design. Usage buckets. Daily sum. Inactive learners. Uptime check. Full App Check. These six wait for no section of this stage.
2. Admin panel, after Design. First import pool, after Design, Usage buckets and Daily sum.
3. Service state, after Admin panel, then Budget handler, then Spend cap evaluation. Registration guards, after Admin panel and Usage buckets. Model controls, after Admin panel. Telemetry tab, after Admin panel and Daily sum. Report queue, after Admin panel. Accounts, after Admin panel, First import pool and #412, then Limit override, then Lesson regeneration.
4. Statistics tab, after Registration guards and Daily sum. Health tab, after Budget handler, Usage buckets, Daily sum and First import pool. Account deletion, after Accounts.
5. Exit checks, after every section above.

- An item of a step waits only for the sections it names. No section waits for the whole step before it.
- A section that grows past one PR splits into issues, each with its own part of the section.
- Operator steps have no repository files. Each section names its own. Spend cap evaluation holds only operator steps and a docs change.
- Waits on work of other stages are in the sections that hold them. Several sections build on the Sync run, Sync queue and Alerts of the [Automation stage spec](automation.md) and on Report lifecycle and Admin script of the [Error reports stage spec](error-reports.md).
- The issues of this stage wait for those of stages 8 and 15, which wait for #412 and #255.
- Each bullet of the test list ships with the section that holds its mechanism.
- Cost accounting items maps the items of ADR 0008 to their sections. It holds no work of its own.
- Data changes lists the new fields. Each PR adds its rows to [Fields per document](data.md#fields-per-document) of the Data stage spec.

## Design

The Impeccable plugin of [Tooling](../../AGENTS.md#tooling) produces the mockups, as in the [App MVP Design](app-mvp.md#design).

- Mockups cover the admin panel: Statistics, Telemetry, Health, Reports, Accounts with the account view, Controls and the Audit log.
- They cover each confirm dialog of an admin action, the issue step of [Report queue](#report-queue) and the dry run of [Lesson regeneration](#lesson-regeneration).
- They cover the learner views of this stage: the `maintenance` and `hardStop` banner, the queued first import in the sync view and the Profile Linked Docs row, the account deletion dialog with its sign-in step and the blocked account message on the sign-in view.
- Each mockup shows 375 px and desktop width, in the light and the dark theme.
- The owner approves them before any view code of the stage.
- Mockup files are not committed.
- `DESIGN.md` gains the new components and views. It keeps the tokens and rules of stages 4, 6 and 8.

## Admin panel

The panel is a part of the PWA, per [Containers](../architecture.md#containers). It reads only what the [invariants of ADR 0007](../adr/0007-data-model.md#invariants) allow: `platform/*`, `auditLog` and single documents by path.

- The route `/admin` and its tabs live in `app/src/admin/`. Every text comes from the `en` and `pl` catalogs, per [UI languages](../architecture.md#ui-languages).
- The app reads the `admin` claim from `getIdTokenResult()`. Only an account with the claim sees the "Admin" row in the Data section of Profile and the route. The rules stay the guard, per [Read rules](data.md#read-rules).
- Tabs: Statistics, Telemetry, Health, Reports, Accounts, Controls and Audit log. Each tab ships with its section. A tab without its section shows the "coming later" notice.
- The panel needs a connection. Offline it shows the offline notice and disables every action.

### Admin actions

Every change from the panel goes through one callable per action, per [ADR 0006](../adr/0006-auth-open-signup-and-admin.md#decision).

- `functions/src/admin/action.ts` holds `adminAction`. It wraps `onCall` with `enforceAppCheck: true` and checks `request.auth.token.admin`. Without the claim it returns `permission-denied`.
- A zod schema checks the input. The handler runs in every service state, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).
- The Admin panel PR waits for #234, which ships App Check to production builds, as [Full App Check](#full-app-check) does.
- `ADMIN_ACTIONS` in `packages/core/src/platform/admin-actions.ts` names every action. The test list of [Tests](#tests) iterates it.
- A read for a tab, such as the account list, is not an action and writes no audit entry.
- Each PR that adds an action adds it to `ADMIN_ACTIONS` and to the Admin functions row of [Functions](../architecture.md#functions).
- The PR sets the timeout and `maxInstances` of the admin callables and adds them to [Project limits](../parameters.md#project-limits).

### Audit log

Every admin action writes one entry in `auditLog/{id}`, per [Data flow](../architecture.md#data-flow).

| Field | Holds |
|---|---|
| `at` | the server time |
| `action` | the name from `ADMIN_ACTIONS` |
| `actor` | `admin`, `budget` for the [Budget handler](#budget-handler), `self` and `trigger` for [Account deletion](#account-deletion) |
| `actorUid` | the admin uid, only when `actor` is `admin` |
| `subjectUid` | the account acted on, when there is one |
| `details` | ids, enum values and numbers of the input and the result. Never an email, a note or other text |
| `result` | `ok`, `pending` or `failed` with the error code |

- An action whose change is one Firestore transaction writes its entry in that transaction.
- An action with an effect outside Firestore, such as Firebase Auth or Cloud Scheduler, writes the entry with `pending` first. It sets `ok` or `failed` after the effect.
- A deletion writes the entry of [Deletion audit entry](#deletion-audit-entry) instead, in the pass that section names. The entry holds no `subjectUid`, per [What deletion keeps](../adr/0011-privacy-and-data-rights.md#what-deletion-keeps) of ADR 0011.
- The Audit log tab reads the newest 50 entries ordered by `at`, with a cursor for older pages.

## Service state

The states, their order and their rules by function class are in [Service state](../adr/0008-claude-api-cost-guards.md#service-state) of ADR 0008.

- `setServiceState {state}` is an admin action. The admin may set any state. It is the only path that lowers the state, per [Budget handler](../adr/0008-claude-api-cost-guards.md#budget-handler).
- `functions/src/platform/service-state.ts` holds the change. A transaction on `platform/config` writes the state and the audit entry.
- Entering `hardStop` pauses the Cloud Scheduler jobs after the state write. Leaving it writes the state first, then resumes the jobs, so a job that runs at once sees the new state.
- `SCHEDULED_FUNCTIONS` in the same file names the 4 [scheduled jobs](../parameters.md#project-limits). The job of a function is `firebase-schedule-{function}-{region}`.
- The code calls the `pause` and `resume` methods of the Cloud Scheduler REST API with `fetch` and a token from `applicationDefault().getAccessToken()` of `firebase-admin/app`. No library joins [Stack](../architecture.md#stack).
- It reads each job first. It pauses only an `ENABLED` job and resumes only a `PAUSED` one, because the API pauses only an `ENABLED` job.
- A failed pause or resume writes `failed` and one ERROR line. The Function errors alert of [Alerts](automation.md#alerts) sends an email.
- Every scheduled function also exits at its start in `hardStop`. So a job that a deploy re-enables still runs no work.
- Operator step: create the custom role `runtimeSchedulerJobs` with `cloudscheduler.jobs.get`, `cloudscheduler.jobs.pause` and `cloudscheduler.jobs.enable`. Grant it to `functions-runtime` on the project. The API checks `cloudscheduler.jobs.enable` for a resume. The wider role `roles/cloudscheduler.admin` also creates, changes and deletes jobs.

The app shows the state from its listener on `platform/config`, per [Delta loading](data.md#delta-loading).

- `maintenance` and `hardStop` show the banner of `DESIGN.md`. Training on existing content continues.
- The app hides the model buttons and takes `translate` cards out of the session mix, as after `resource-exhausted` in [Model calls](claude-integration.md#model-calls).
- A state change bills one read per open app. State changes are rare.

The PR answers the Scheduler pause row of [Risks and open questions](../architecture.md#risks-and-open-questions) and names the function in [Functions](../architecture.md#functions).

## Budget handler

The thresholds, the raise-only rule and the admin clearing are in [ADR 0008](../adr/0008-claude-api-cost-guards.md#budget-handler). The budget and its thresholds are in [Project limits](../parameters.md#project-limits).

1. The budget notification triggers a function through Pub/Sub.
2. The function computes the ratio of `costAmount` to `budgetAmount`.
3. It maps the ratio to a target state at the thresholds of ADR 0008.
4. A transaction on `platform/config` reads the current state and writes the target if it ranks higher.

- `functions/src/platform/budget.ts` holds `budgetHandler`, an `onMessagePublished` function on the topic `budget-notifications`.
- A zod schema parses the message data: `costAmount`, `budgetAmount`, `costIntervalStart` and `currencyCode`. An invalid message writes one `budgetMessageInvalid` ERROR line and changes nothing.
- `platform/health.budget` keeps the ratio, the time and the `costIntervalStart` of the newest message. A message with an older `costIntervalStart` changes nothing. So a late message of a past period cannot raise the state after the admin cleared it.
- The thresholds come from `limits` of `platform/config`, which `tools/platform-config.ts` writes from [Project limits](../parameters.md#project-limits).
- A raise to `hardStop` pauses the jobs, as in [Service state](#service-state).
- A raise writes an audit entry with the actor `budget` in the transaction of step 4.
- Each message writes one `budgetMessage` INFO line with the ratio and the resulting state.

Operator steps, on production and on the scratch project below:

1. Create the Pub/Sub topic `budget-notifications` in the project.
2. In Billing, Budgets & alerts, edit the budget and connect the topic under "Manage notifications". This needs Billing Account Costs Manager or Administrator and Pub/Sub Admin on the project.
3. Deploy the function. The deploy creates its subscription.
4. Within a day, Logs Explorer shows one `budgetMessage` line.

### Scratch project

The exit check of the budget message and [Spend cap evaluation](#spend-cap-evaluation) run on a scratch project, per [Environments](../architecture.md#environments).

1. Create the scratch project on Blaze. Its Scheduler jobs count on the billing account, per the Cloud Scheduler row of [Prices](../parameters.md#prices).
2. Repeat steps 1 to 3 of [Sign-in and registration](app-mvp.md#sign-in-and-registration), steps 1 to 3 of [Admin claim script](app-mvp.md#admin-claim-script), the service accounts and grants of [Sync queue](automation.md#sync-queue) and [Model calls](claude-integration.md#model-calls), and the grants and the Auth setting of this stage.
3. Register one web app. Dummy values for the model key, `GOOGLE_OAUTH_CLIENT` and `GITHUB_ISSUES_APP` let the deploy pass. No model call runs there.
4. Run `npm run functions:build`. Then deploy the rules and the functions with `--project` of the scratch project. Run the operator steps above with a 1 USD budget.
5. Create one Auth account there with the Admin SDK and set its `admin` claim with `tools/set-admin.ts`.

`tools/admin-call.ts --project <id> --app <app id> --uid <uid> <action> <json>` calls an admin action without the app.

- It mints a custom token for the uid with the Admin SDK and exchanges it for an ID token through the Identity Toolkit REST API.
- It mints an App Check token with `createToken()` of the Admin SDK App Check client.
- It sends both to the callable and prints the result. The action writes its audit entry as from the panel.
- It reads the web API key of `--app` from the Firebase Management API with the same credentials.
- It prints no token and no key.
- It runs with the impersonated `admin-tools` credentials of [Admin claim script](app-mvp.md#admin-claim-script).
- When the Application Default Credentials name a quota project other than `--project`, the operator sets `GOOGLE_CLOUD_QUOTA_PROJECT` to `--project` for the run. Otherwise `createToken()` fails with "Invalid API key for project ID".

The scratch project also needs `roles/eventarc.eventReceiver` and `roles/run.invoker` for the function, per [Production deploy](delivery.md#production-deploy).

## Registration guards

The registration close, the daily account cap and the switch are in [Registration and imports](../adr/0008-claude-api-cost-guards.md#registration-and-imports) of ADR 0008 and in [ADR 0006](../adr/0006-auth-open-signup-and-admin.md#decision). Their values are in [Project limits](../parameters.md#project-limits).

`guardSignUp` of `functions/src/auth/before-user-created.ts` keeps its read of `platform/config`. It then runs one transaction on `platform/usage`.

| Refusal | Rule |
|---|---|
| switch | `switches.registration` is not `open` |
| service state | `serviceState` is not `normal` |
| registration close | `current.cost` of `platform/usage` has reached the registration close. A `current.month` other than the UTC month counts as 0 |
| daily account cap | `current.signUps.{YYYY-MM-DD}` of the UTC day has reached the cap |

- An admitted sign-up adds 1 to `current.signUps.{YYYY-MM-DD}` in the same transaction.
- When `platform/usage` is absent, the transaction creates it with the full shape of the guard's first transaction. The guard parses the whole document, so a partial one would fail every later call.
- The close reads spent cost only. Open reservations, a running first import and queued first imports never close registration.
- The close needs no stored state. The first sign-up of a new month sees a cost of 0, so registration reopens. A switch the admin closed stays closed.
- Every refusal throws `REGISTRATION_CLOSED`, so the app shows the message of [Sign-in and registration](app-mvp.md#sign-in-and-registration).
- A failed transaction counts as closed, as a failed read does today.
- The guard's month roll closes `signUps` into `platform/usage/months/{YYYY-MM}` with the month, as in [Usage buckets](#usage-buckets). The roll closes only the day keys of the closed month, and keys of the new month stay in `current.signUps`.
- `setRegistration {open|closed}` is an admin action on `switches.registration`. The Controls tab shows the switch and whether the close or the cap refuses sign-ups now.
- `tools/platform-config.ts` writes the registration close and the account cap to `limits`.

## Model controls

The model rules are in [Models](../adr/0008-claude-api-cost-guards.md#models) of ADR 0008.

- `switches.modelFeatures` in `platform/config` is `on` or `off`. An absent value is `on`.
- `setModelFeatures {on|off}` is an admin action.
- While it is `off`, the [cost guard](claude-integration.md#cost-guard) refuses every learner reservation with the limit `modelFeatures`. So interactive calls, sync sections and report patches stop. An admin call passes, per [Admin calls](claude-integration.md#admin-calls).
- Sync records `limited` and a report stays `limited`, as for any limit. The daily retry patches it after the switch returns to `on`.
- The app hides the model buttons while the switch is `off`, as in [Service state](#service-state).
- `setTaskModel {taskClass, model}` is an admin action. It refuses a model outside the [model allowlist](../parameters.md#models-and-versions) or without prices in `platform/config`. It changes only `model` of the task class.
- The task classes are the keys of `taskClasses` in `platform/config`. The PR adds `lesson` to `TASK_CLASSES` when it is absent, and sync reads its model there.
- `tools/platform-config.ts` writes the parameter values again on each run. A model change that should outlast the next run also goes into [Models and versions](../parameters.md#models-and-versions).
- The Controls tab shows the switch and the model, effort and `max_tokens` cap per task class.

## Usage buckets

The Statistics tab needs cost and requests per day. The settle transaction of the [cost guard](claude-integration.md#cost-guard) already writes `platform/usage`, so the buckets add no write.

- `current.hours.{YYYY-MM-DDTHH}` of `platform/usage` holds `cost`, `adminCost`, `requests` and `failed.{class}` of the UTC hour.
- A settle adds its actual cost to the hour of the settle. A batch books its cost in the hour of the settle that collects it, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision). The collect of the cost of [Run failures](automation.md#run-failures) is such a settle.
- Each settled entry adds 1 to `requests`. A failed call adds 1 to `failed.{class}` too.
- The settle port of `packages/pipeline/src/guard.ts` gains an optional result per entry, so the guard knows the failure class.
- A month roll closes `hours` with `cost` and `adminCost` into the month document.
- A month holds at most 744 hours, about 75 KB in `platform/usage`.
- The hours hold no uid, per [What deletion keeps](../adr/0011-privacy-and-data-rights.md#what-deletion-keeps).

## Daily sum

The daily sum is the third of the 4 [scheduled jobs](../parameters.md#project-limits). It runs at the time of [Day boundary](data.md#day-boundary) and is paused in `hardStop`.

- It runs the query of [Day boundary](data.md#day-boundary) on `activeDays` over the last 7 learner-local days. It reads the matches in pages and sums each page.
- It rewrites `platform/stats/days/{YYYY-MM-DD}` for those 7 days with the capped day sums of [Day boundary](data.md#day-boundary).
- Each day document holds `active`, the learners with `n` above 0 on that day.
- It holds the sums of the [telemetry counters](app-mvp.md#telemetry-counters) of that day.
- The newest day also holds `weekActive`, the distinct learners of the 7 days that end on it. The rewrite of the older days keeps the stored value.
- The newest day also holds `modelLearners`. That is a `count()` aggregation of `usage` documents with `current.month` equal to the UTC month and `current.cost` above 0.
- It holds `funnel` for the accounts that Firebase Auth created in the last 30 days: created, onboarded with `learners/{uid}`, with a first day of answers and with a first finished session.
- It releases [stale reservations](#stale-reservations).
- It writes `platform/health.dailySumAt`.
- `firestore.indexes.json` gains the `usage` index on `current.month` and `current.cost`.
- The PR sets the timeout and `maxInstances` and adds them to [Project limits](../parameters.md#project-limits).
- The PR answers the daily sum row of [Risks and open questions](../architecture.md#risks-and-open-questions) and fills its row of [Functions](../architecture.md#functions).

### Stale reservations

- The daily sum function releases stale reservations of the [cost guard](claude-integration.md#cost-guard) in `platform/usage`.
- A batch reservation stays open until its batch is collected, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision), or until the release of the next line.
- The function keeps a batch reservation that is younger than the [Message Batch result retention](../parameters.md#vendor-limits) plus the [model call timeout](../parameters.md#project-limits). It releases one at that age, per the [cost guard](claude-integration.md#cost-guard).
- The [cost recording bounds](../adr/0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) of ADR 0008 rule out a rebuild of the month cost.

## Statistics tab

The tab follows the scope line of the [Platform stage](../roadmap.md#stage-9-platform) and the [Handoffs of the Public launch stage spec](public-launch.md#handoffs).

| Figure | Source |
|---|---|
| daily and weekly active learners | `active` and `weekActive` of `platform/stats/days/*` |
| new accounts per day | `current.signUps` of `platform/usage` and of the closed months |
| model requests per day | the sum of `requests` of the hours of the day |
| cost per day | the sum of `cost` and `adminCost` of the hours of the day |
| month cost | `cost` plus `adminCost` of `platform/usage`, per the [Claude integration handoffs](claude-integration.md#handoffs) |
| cost per learner | the learner cost of the month divided by `modelLearners` |

- A day is summed from hours on the console's day boundary. `CONSOLE_DAY_OFFSET` in `packages/core/src/platform/stats.ts` holds the offset from UTC. The console Cost page counts UTC days.
- Costs show in USD with 4 decimals, at least the precision of the console Cost page.
- The tab shows the last 30 days and the current and previous month. It reads `platform/usage`, one closed month and 30 day documents.

## Telemetry tab

The counters are the [Telemetry counters](app-mvp.md#telemetry-counters) of the App MVP stage spec and the modes of the [App complete stage spec](app-complete.md#telemetry).

- The tab reads `platform/stats/days/*` of the last 30 days.
- It shows finished sessions by mode, answers by card type and outcome, hints by level, "ask Claude" calls and reports per day.
- It shows the funnel of the newest day document.
- It holds counts only, never a uid, per [Observability](../architecture.md#observability).

## Health tab

The tab shows the scope line of Health of the [Platform stage](../roadmap.md#stage-9-platform) from own counters, per [Observability](../architecture.md#observability). Cloud Monitoring and Error Reporting keep the details.

`platform/health/hours/{YYYY-MM-DDTHH}` holds counter increments of the UTC hour. Each write is a `set` with `merge: true` and `increment()` outside any transaction. A failed write logs one WARNING line and never fails its function.

| Counter | Writer | Writes |
|---|---|---|
| `errors.{function}` | the new ERROR line helper `logError` in `functions/src/platform/log-error.ts`. Every ERROR line of a function goes through it | one per error line |
| `docs.ok`, `docs.failed` and `sync.{result}` | `syncSource`, after step 8 of [Sync run](automation.md#sync-run) | one per run that is not skipped |
| `fcm.sent` and `fcm.failed` | the [reminder function](app-complete.md#reminder-function) | one per run that sends |

The tab shows, for the last 24 hours:

- The service state, the model switch and the registration state from `platform/config`.
- Errors per function, with a link to Error Reporting in the Google Cloud console.
- The failed syncs of `platform/admin/syncFailures/*`, the dead-letter list of [Run failures](automation.md#run-failures), with the admin retry below.
- Model requests and failures per failure class from the hours of [Usage buckets](#usage-buckets).
- The status of the Anthropic API, the Docs API and FCM: calls, failures and the time of the last failure.
- The newest budget message, the queued first imports of [First import pool](#first-import-pool) and `dailySumAt`.

- `retrySync {uid, sourceId}` is an admin action. It removes `sync.paused` and sets `sync.failedRuns` to 0 on that source, so the next check runs it, per [Sync runs](../architecture.md#sync-runs). The mirror entry of that source stays until that run removes it.
- The PR also adds to the [Daily sum](#daily-sum) the deletion of `platform/health/hours/*` older than the [health counter retention](../parameters.md#project-limits).
- The sync counter needs the Sync run of the [Automation stage spec](automation.md#sync-run). The FCM counter needs #456.
- Sync adds one write per run, so a linked source adds 4 writes a day. Reminders add at most one write per run. The PR adds both to [Budget arithmetic](data.md#budget-arithmetic) and the writes row of [Measured sizes](../parameters.md#measured-sizes).
- The counters hold no uid.

## Uptime check

The uptime check of [Observability](../architecture.md#observability) joins the alert files of [Alerts](automation.md#alerts).

- `tools/alerts/` gains the uptime check of `https://<APP_DOMAIN>/` and its alert policy. The policy emails the channel of Alerts.
- `tools/alerts/apply.ts` creates or updates the check with `gcloud monitoring uptime`. It finds the check by its display name.
- The check runs at the [uptime check period](../parameters.md#project-limits) from at least 3 checkers, the minimum of the API.
- At that period and 3 checkers, a month runs about 27,000 executions. That is within the free executions of [Prices](../parameters.md#prices) at any learner count.
- The host is the `--host` flag, and no tracked file holds it. A listed check with another host makes the script stop, and the operator deletes that check first.
- The policy fires at the [uptime alert condition](../parameters.md#project-limits).
- It needs the Alerts section of the Automation stage spec.
- Operator step: run the apply script once more. Check: the Monitoring console lists the check as passing.

## Report queue

The queue replaces the [Admin script](error-reports.md#admin-script) of the Error reports stage spec. Its sanitizing rules hold unchanged. It needs Report lifecycle and Admin script of the Error reports stage spec.

### Report list

The admin panel lists reports in two views. Neither scans a learner collection, per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).

- The queue view reads the newest 50 mirrors in `platform/admin/reports` ordered by `createdAt`, with a cursor for older pages. The mirrors hold every report that is not final, per [Admin mirrors](data.md#admin-mirrors). The view also reads `learners/{uid}` once per distinct account of a page, for the native language of the report text.
- A final report has no mirror. Its outcome stays in the report document.
- The account view reads `reportSeq` and `nativeLanguage` of `learners/{uid}`. It then reads reports by path from `r{reportSeq}` downward, up to the [report list length](../parameters.md#project-limits).
- Report ids have no gaps, per [Report counters](data.md#report-counters), and a learner never deletes a report. So the view needs no list query.
- Each row shows the target, the status, the resolution and the filing and answer dates.
- An opened account view costs at most one read more than the list length.

### Queue actions

- The code that builds the issue title and body moves to `packages/core/src/report/issue.ts` as the new `issueText`. The app builds the title and the body from the mirror and the lesson entry it reads by path.
- The [Automatic issue](#automatic-issue) step files the issue of a `needs-code` report. The queue keeps the reports the step could not handle. The actions below stay for them.
- "Create issue" opens the new issue page of the repository in a new tab, with the title, the body and the `bug` label in the URL. The operator submits it under the own GitHub login.
- The admin then enters the issue number. `recordIssue {uid, reportId, issue}` sets status `issued` and `resolution.issue`.
- `rejectReport {uid, reportId, note?}` sets status `rejected` with the admin note.
- Both actions refuse a report in another status than `needs-code`. The audit entry holds no note.
- No admin function holds a GitHub credential. Only the report trigger does, per [Automatic issue](#automatic-issue).

### Automatic issue

A function files the issue of a `needs-code` report, with no admin step. The decision and its reason are in [Error reports](../architecture.md#error-reports).

The issue step runs in the report trigger, per [Report lifecycle](error-reports.md#report-lifecycle):
1. Claim. In a transaction the report must be `needs-code` with no claim younger than the call timeout, and `learners/{uid}` must exist. The step reads the learner's reports with the same `key`. The newest `issued` one with the same normalised reason is the link candidate. A same-key, same-reason report with a live claim ends the run with no claim, so two runs never both create. Otherwise the step sets `handling.claimedAt`.
2. Link. With a candidate the step reads its issue. It links when the issue is open, or closed as `completed` within the [report issue link window](../parameters.md#project-limits). A `not_planned` or `duplicate` issue and a missing issue never match.
3. Create. Without a link, the step reads the lesson that the report `key` names and builds `issueText` from the report and the lesson entry. Then a transaction on `platform/health` takes a place of the [report issues per day](../parameters.md#project-limits) in `reportIssues {day, count}` of the UTC day. A link does not count. At the cap the step clears the claim, logs `reportIssueCapped` and ends. Otherwise it creates the issue with the label `bug`. A failed create gives the place back while the counter still holds the day of the take.
4. Finish. When the report is still `needs-code` with the same claim, the step sets status `issued` and `resolution {at, by: 'code', code: 'issued', issue}` and deletes the claim. It writes no audit entry. The report trigger then removes the mirror and lowers `openReports`.

Rules:
- The same bug is the same learner, the same `key` and the same normalised reason. A report of another learner gets its own issue, per [Match across learners](../architecture.md#match-across-learners). No new collection holds a uid.
- On an error the step clears the claim and logs `reportIssueFailed` with the uid, the report id and the error name. The report stays `needs-code`.
- The [daily retry](error-reports.md#daily-retry) hands a `needs-code` report to the trigger. So the reports left by the cap, by a failure or by the day of the release get their issue on a later retry.
- The step makes no model call and runs in every service state.
- Each GitHub call times out after 30 s, so the calls of one run end before the claim goes stale.
- A report that `recordIssue` resolved during the call keeps the admin resolution.
- A `fixed` report is no link candidate. So after a [shipped fix](error-reports.md#shipped-fix) a later report of the same bug gets a new issue, unless another `issued` report links it.

Accepted limit, per [Lost issue number](../architecture.md#lost-issue-number):
- When GitHub creates the issue and the step does not store its number, a later run can file a second issue. The causes are a lost or late create response, a failed Finish and an instance that ends before Finish.
- When a later run files a second issue, the report links only to that one. No report names the first one.
- Each further lost number adds one more issue.
- After a lost response the place goes back, so `reportIssues` does not count the first issue. The day can then hold more new issues than the [report issues per day](../parameters.md#project-limits). After a failed Finish or an ended instance the place stays taken.

Credential:
- A GitHub App named `repentitor-reports` files the issues. It holds Issues read and write and the mandatory Metadata read, and it is installed on this repository only.
- Its client ID and private key are one JSON value of the secret `GITHUB_ISSUES_APP` in Secret Manager. The step reads it on the first GitHub call.
- The step signs a JWT with `node:crypto`, reads the installation of the repository and requests an installation token. It reuses the token until shortly before it expires.
- An issue of the App carries a bot author. The task flow starts it, because `trustedBotId` of `flow.config.json` names the GitHub account of the App, per [Pick](task-flow.md#pick).

Trust rule:
- The rule rests on the id-only text of `issueText`. A change that adds learner or model text to it removes `trustedBotId` first.

Residual gaps of the trust rule:
- Leaked App key: its holder can file a free-text issue that starts by itself. A PR merges without an owner approval once the conditions of [flow:land-branch](../../.claude/skills/flow/skills/land-branch/SKILL.md) hold, per [Main session](../../AGENTS.md#main-session). So such text can reach an unattended merge, behind the plan judge, the branch review and green checks. The key is kept in Secret Manager. The stop is to uninstall the App or revoke its key. Removing `trustedBotId` stops new starts.
- Later edit: a holder of the App key or anyone with write access can change the body. The author stays the bot. The briefs of planner, implementer and reviewer do not mark the body as untrusted.
- Id-only condition: the trust holds only while `issueText` emits ids and fixed words. [issue.test.ts](../../packages/core/src/report/issue.test.ts) compares the whole text and [key.test.ts](../../packages/core/src/entry/key.test.ts) rejects bad key shapes. No test passes a free-text key to `issueText`. One token of up to 32 letters, digits, `_` and `-` remains.
- Volume: new issues up to the [report issues per day](../parameters.md#project-limits) can each start a worker. `slotCap` bounds how many run at once.

Steps outside the code:
- Owner steps: create the App with the permissions above, install it on this repository only and create a private key. The owner hands the client ID and the key to the session and never writes them into a file of the repository.
- Operator steps, before the merge, because a release deploy fails while a declared secret is missing:
  1. Create the secret `GITHUB_ISSUES_APP` with the replication of the model key secret.
  2. Grant the runtime account `roles/secretmanager.secretAccessor` on it.
  3. Grant `ci-deploy` `roles/secretmanager.viewer` on it, per [Delivery](delivery.md).
  4. For each production report in `needs-code` whose bug already has a hand-written issue, run `recordIssue` with that issue number. Otherwise the first retry files a new issue for a fixed bug.

## Accounts

The account list comes from Firebase Auth through an admin function, per [Admin mirrors](data.md#admin-mirrors).

- The read callable `listAccounts` pages through `listUsers()`. It adds `usage/{uid}` of each account with `getAll()` and the source ids of each account from one read of `docLinks`.
- `listAccounts` checks the `admin` claim and returns `permission-denied` without it.
- A row shows the email, the creation and last sign-in times, blocked, the month cost and the day's requests.
- The account view reads each source of the account by path, with the ids from `listAccounts`, and shows the `sync` status of each, the [Report list](#report-list) account view and the limit override.
- The email shows in the panel only. It never reaches a log line or an audit entry, per the [logging rule](../adr/0011-privacy-and-data-rights.md#other-rules).

| Action | Effect |
|---|---|
| `blockAccount {uid}` | disables the Auth user, revokes its refresh tokens and sets `usage/{uid}.blocked` |
| `unblockAccount {uid}` | enables the Auth user and removes `blocked`. For an Auth user with the deletion marker of [Account deletion](#account-deletion) it returns `failed-precondition`. The Auth user and `blocked` stay unchanged |
| `unlinkSource {uid, sourceId}` | deletes the `docLinks` entry and that source, removes its entry from `platform/admin/syncFailures/{uid}` and releases the batch reservation, per [Doc link](claude-integration.md#doc-link). It deletes `grants/{uid}` when the account has no other linked source, per [Doc grant](claude-integration.md#doc-grant) |

- A writer that finds no `usage/{uid}` creates it with the full shape of the guard's first transaction, with the end of week one from Firebase Auth. [Limit override](#limit-override) follows the same rule.
- Operator step: create the custom role `runtimeAuthUsers` with `firebaseauth.users.get`, `firebaseauth.users.update` and `firebaseauth.users.delete`. Grant it to `functions-runtime` on the project, next to `roles/firebaseauth.viewer`. Block and deletion change Auth users. The wider role `roles/firebaseauth.admin` also changes the Auth configuration.
- A blocked account keeps every document. Its next token refresh fails, so the app signs out and clears the cache, per [Offline follow-ups](app-mvp.md#offline-follow-ups). An ID token stays valid for up to the [ID token validity](../parameters.md#vendor-limits).
- The cost guard refuses a reservation of a blocked account with the limit `blocked`. So its sync and reports stop at once.
- The sign-in view shows the blocked message for `auth/user-disabled`.
- The reminder function keeps sending to a blocked account until its devices fail. The push carries no data.
- `unlinkSource` needs the Doc link callable of #412.
- When `unlinkSource` deletes a source with `sync.deferredAt`, it lowers `waiting` of [First import pool](#first-import-pool) by 1.

## Limit override

The per-learner limits are in [Per-learner and global limits](../adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits) of ADR 0008.

- `usage/{uid}.override` holds any of `dailyRequests`, `monthCost` and `weekOneCost`.
- The guard reads `usage/{uid}` already. It takes each value of the override in place of the limit of `platform/config`.
- The learner share and the burst limit have no override.
- `setLimitOverride {uid, override}` is an admin action. A `null` override removes it.
- The account view shows the override next to the limits.

## Lesson regeneration

[Prompt versions](../architecture.md#prompt-versions) applies a prompt change to new and changed sections. The admin triggers the rest, within the cost guards.

Lessons hold no section text, per [Fields per document](data.md#fields-per-document). So regeneration is a sync run that reads the Doc.

1. `regenerateLessons {uid, dryRun}` reads the lessons of the account with a `promptVersion` below the current lesson prompt version. It skips tombstones and lessons whose id no source holds, per [Lesson write](automation.md#lesson-write).
2. It takes the newest of them, up to the [lesson regeneration size](../parameters.md#project-limits).
3. A dry run returns the count and the batch reservation at the prices of `platform/config`, and writes nothing.
4. Otherwise one transaction sets `sections.{id}.regenerate` in the source that holds the lesson id and writes the audit entry. A lesson whose id no source holds by then gets no mark.
5. The next `schedule` run treats a marked section as changed. It sends it on the Batch path with the stored lesson as the previous JSON, per [Requests](lesson-pipeline.md#requests).
6. The run removes the mark when it writes the lesson, or when the section is missing from the Doc.

- `planRun` of `packages/pipeline` treats a marked section as changed even when its hash matches. The short section rule never applies to it.
- The action runs as the runtime account and reads no Doc. The Doc read stays with sync, per [Sync access](../adr/0024-learner-grant-for-doc-reads.md#sync-access).
- The action works in every service state. Its model calls run only in sync runs, which run only in `normal`.
- The sections reserve with the learner's `sync` budget, so every per-learner limit and the learner share apply.
- A batch reserves as a whole. When the guard refuses a batch that holds marked sections, the run removes the marks, and the batch step of `packages/pipeline/src/batch.ts` reserves once more without the marked sections. So a mark never holds back ordinary sync.
- The run writes one `regenerationDropped` line and stores the dropped count in `sync.regenerationDropped` of the source. The account view shows it.
- The action returns `not-found` when `learners/{uid}` is absent.
- The PR answers the regeneration rows of [Risks and open questions](../architecture.md#risks-and-open-questions) and fills its row of [Functions](../architecture.md#functions).
- It needs the Sync run of the [Automation stage spec](automation.md#sync-run).

Cost of a full regeneration of one-year learners, 100 lessons each, at the Batch section cost of [Measured sizes](../parameters.md#measured-sizes):

| | 20 learners | 75 learners | 100 learners |
|---|---|---|---|
| Full regeneration | about 130 USD | about 490 USD | about 650 USD |

Each figure exceeds the [learner share](../parameters.md#project-limits). So regeneration is partial. One mark at that size reserves about 1.7 USD at the Batch maximum and costs about 0.65 USD.

## First import pool

The pool and the deferral are in [Registration and imports](../adr/0008-claude-api-cost-guards.md#registration-and-imports) of ADR 0008 and in [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision). The pool value is in [Project limits](../parameters.md#project-limits).

`current.importPool` of `platform/usage` holds `day`, the UTC day, `cost`, the settled first import cost of that day, and `waiting`, the count of deferred first imports.

- A reservation with the budget `firstImport` gains `pool: true` in `platform/usage`.
- The pool use is `cost` of the current day plus every open pool reservation.
- The guard refuses a first import with the limit `importPool` when the use plus the batch reservation exceeds the pool.
- It also refuses a first import whose trigger is not `deferred` while `waiting` is above 0. So a new link never passes a queued import.
- A settle of a pool reservation adds its actual cost to `cost` after the day roll.
- `ReserveCall` of `packages/pipeline/src/guard.ts` gains the trigger. A refused reserve carries its `limit` through `batch.ts` and `run.ts` into the run result.

Deferral and the queue:

- A run refused with `importPool` records `sync.result` `deferred`. It is not a failed run of [Run failures](automation.md#run-failures).
- The first deferral sets `sync.deferredAt` and adds 1 to `waiting` in the final transaction of the run.
- A `schedule` run of a deferred source exits after the lease, as a paused source does. It logs `syncSkipped` with the reason `deferred`.
- At each check, `syncSchedule` reads the source with the oldest `sync.deferredAt` through a collection-group query and enqueues one task with the trigger `deferred` for it.
- A deferred run that ends with any result other than `deferred` removes `sync.deferredAt` and lowers `waiting` by 1. That covers an import, a failed run, a refusal by another limit and a blocked account. So a source that cannot import never blocks the queue. A later run of it imports as a new first import.
- A deferred task that exits at steps 1 to 3 of [Sync run](automation.md#sync-run) keeps its place. The next check enqueues it again.
- The PR also adds to the [Daily sum](#daily-sum) a recount of `waiting` with a `count()` aggregation. So a lost update lasts at most a day.
- `syncSchedule` writes the oldest `deferredAt` to `platform/health.imports` for the Health tab.
- `firestore.indexes.json` gains the collection-group index on `sync.deferredAt`.

- The queue is the sync queue of the [Automation stage spec](automation.md#sync-queue). It needs no other container.
- A deferred run is a sync run. It reads the Doc with the learner's grant as `doc-sync`, exits outside `normal` and waits while Cloud Scheduler is paused in `hardStop`.
- The checks of the [sync check schedule](../parameters.md#project-limits) give up to 4 deferred imports a day. That exceeds the 2 a day the pool covers, per ADR 0015.
- The sync view and the Profile Linked Docs row show the queued state with a catalog message. The message says the lessons arrive within days.
- The PR answers the queue rows of [Risks and open questions](../architecture.md#risks-and-open-questions) and the Deferred first import row of [Functions](../architecture.md#functions).
- It needs the Sync queue of the [Automation stage spec](automation.md#sync-queue).

## Inactive learners

The saving and the number of days are in [Inactive learners](pipeline-spike.md#inactive-learners). The current value is the [inactive learner pause](../parameters.md#project-limits).

- `syncSchedule` reads the Auth records of the linked accounts with `getUsers()`, 100 per call.
- It enqueues no `schedule` task for an account whose `metadata.lastRefreshTime` is older than the pause. `syncScheduled` gains the count of skipped accounts.
- The app refreshes the ID token at start when it is older than its validity, so an app start sets `lastRefreshTime`. The next check after a start syncs the sources. That is the resume.
- "Refresh", a Doc link and a deferred first import never pause.
- A pause writes nothing. The sources keep their status and their batches. An open batch is collected at the next run after the resume.
- The pause needs no learner write, so the field rules and [Budget arithmetic](data.md#budget-arithmetic) stay.
- It needs the Sync queue of the [Automation stage spec](automation.md#sync-queue).

## Full App Check

App Check moves from monitor mode to enforcement, per [App Check](app-mvp.md#app-check) of the App MVP stage spec. It waits for #234, which ships App Check to production builds.

- Every callable sets `enforceAppCheck: true`. That covers `clientError`, `exportData`, the model callables of `functions/src/model/call.ts` and every callable of this stage.
- Before the PR merges, the App Check metrics in the Firebase console show the share of verified requests of 7 days.
- Operator steps after the deploy: in the Firebase console, Security, App Check, enforce Cloud Firestore. Enforcement can take up to 15 minutes.
- Emulator builds start App Check with a `CustomProvider` token. The functions emulator accepts it without verifying it.
- The PR updates the App Check column of [Functions](../architecture.md#functions) where it says "from Stage 9".

## Account deletion

First pass:

1. The function disables the Auth user, revokes its refresh tokens and writes the deletion marker.
2. It deletes the account's data in every location of ADR 0011.
3. It deletes the Auth user.
4. It writes an audit entry.

- The deletion marker is one entry in the custom claims of the Auth user. It holds the actor, `self` or `admin` with the admin uid. The write keeps every other claim. A retry writes the marker with the actor of the retry. A missing Auth user gets no marker.
- An account is in deletion when its Auth user is disabled and carries the deletion marker. No Firestore document holds the marker. It leaves with the Auth user.
- The retry and admin alert rules of a failed run are in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- Step 2 reads the locations from `ACCOUNT_LOCATIONS` of the [App complete stage spec](app-complete.md#data-export), which the export reads too.
- A failed run logs an error, and that error raises the admin alert.
- The function queries `docLinks` for `uid` equal to the account uid.
- It deletes those entries before the sources, so a retry still finds them after a partial run.
- Each report mirror in `platform/admin/reports/*` carries the `uid`, so the function finds the account's mirrors.
- Each `auditLog` entry carries its subject in a `subjectUid` field and its admin in an `actorUid` field.
- Deletion removes `subjectUid` and `actorUid` from the entries of the account.
- The function deletes `usage/{uid}`. The deletion never lowers the global month cost, per the [cost recording bounds](../adr/0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) of ADR 0008.
- An open reservation of the account goes stale, and the daily sum releases it, as in [Stale reservations](#stale-reservations).
- The deletion of a source with `sync.deferredAt` lowers `waiting` of [First import pool](#first-import-pool) by 1.
- The deletion of a source settles the reservation of its open or pending batch at the reserved maximum, per [ADR 0027](../adr/0027-batch-cost-at-account-deletion.md#decision). A pending batch is booked like an open one.
- `settleReserved` of the Firestore guard is that settle. It is one transaction, and it reads the reservation with its maximum cost from `usage/{uid}`. So the function settles the batch reservations of the account's sources before it deletes `usage/{uid}`. Without `usage/{uid}` the settle writes nothing.
- The settle adds the cost to `cost` of `platform/usage` and to the hour of the settle. It counts no request. A reservation with `pool: true` also adds it to `cost` of the [First import pool](#first-import-pool) of that day.
- The settle books only a reservation that `platform/usage` still holds. Any other is removed and books no cost. That covers a reservation of an admin and one that the daily sum released by age, per [Stale reservations](#stale-reservations).
- No rule reads the age of the stored batch. An id with no open reservation changes nothing.

The callable:

- `functions/src/platform/delete-account.ts` holds `deleteAccount {uid?}`. Without `uid` it deletes the caller's account. With `uid` it needs the `admin` claim.
- `deleteAccount` is not in `ADMIN_ACTIONS`, because its self path has no claim. The deletion test of [Tests](#tests) checks its claim and its audit entry.
- Self-service deletion needs an ID token whose `auth_time` is within the [recent sign-in](../parameters.md#project-limits). Otherwise it returns `failed-precondition`.
- A self-service call past the Account deletion rate limit of [Project limits](../parameters.md#project-limits) returns `resource-exhausted` before any change. The limit counts only the calls that pass the recent sign-in check.
- It runs in every service state, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).
- The Accounts tab gains the delete action for `deleteAccount {uid}`.
- The PR sets the timeout and `maxInstances` and adds them to [Project limits](../parameters.md#project-limits).
- Operator steps: grant `functions-runtime` `roles/cloudtasks.enqueuer` on the queue `deletionPass` and the invoker role on the service `deletionpass`. The grants of [Sync queue](automation.md#sync-queue) are per queue and per service. The account holds Service Account User on itself from that section.
- Operator step: turn off end-user deletion of the Auth user. Over the API it is `client.permissions.disabledUserDeletion` set to `true` in the Identity Platform project config. In the Firebase console it is the user actions setting of the Authentication settings page. Sign-up stays on.
- With end-user deletion off, a call of an account that deletes its own Auth user returns an error, per the Firebase page of [Sources](#sources). For Web API calls the code is `auth/admin-restricted-operation`. The function deletes the Auth user with the Admin SDK. With end-user deletion off, a delete of an Auth user with the Admin SDK passed on production on 2026-12-29.

The app:

- The Data section of Profile gains "Delete account". It opens the deletion dialog of `DESIGN.md`. The consent dialog links to it, per the [Handoffs of the Public launch stage spec](public-launch.md#handoffs).
- Delete takes two clicks: Delete, then Confirm. The app calls `reauthenticateWithPopup` first, then the callable.
- After the call returns, the app runs the sign-out of [Offline follow-ups](app-mvp.md#offline-follow-ups) without the pending writes dialog.
- Offline the button is disabled with the reason.

### Second pass

- The token bound and the second pass are in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- A queued write with an ID token from before the disable can recreate a document after the tree deletion.
- The function enqueues the second pass as a task delayed by that token bound. It is not a Cloud Scheduler job.
- By then every ID token of the account has expired.
- A failed second pass logs an error that alerts the admin.
- The task function `deletionPass` reads the Auth user of the task uid first. Its state decides the run:
  - The Auth user is gone: the task runs the step 2 cleanup of the first pass and writes no audit entry.
  - The account is in deletion, per [Account deletion](#account-deletion): the task runs the step 2 cleanup, deletes the Auth user and writes the audit entry.
  - Any other state, a blocked account included: the task logs one ERROR line `accountDeletionRefused` with the uid, changes nothing and ends with no retry. That line raises the admin alert.
- It runs in every service state. Cloud Tasks is not paused in `hardStop`. The PR answers the second pass row of [Risks and open questions](../architecture.md#risks-and-open-questions).

### Producers and devices

- The producer rule is in [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) in ADR 0011.
- A producer applies that rule before its first write.
- The producers are the deferred first-import task, the daily retry of reports, sync, the report trigger and the reminder function.
- The second pass stays, because a queued client write can still recreate a document.
- A sync run that is in progress stops when its source document is gone.
- Other signed-in devices fail their next token refresh and clear the local cache.
- Lesson regeneration is an admin action that checks `learners/{uid}`. Its model calls run in sync.
- The Doc link callable is not a producer, as the six model callables are not, per [Model calls](claude-integration.md#model-calls). The second pass removes its entry.
- The load of older sections has no stage, per [Risks and open questions](../architecture.md#risks-and-open-questions). This stage does not design it.
- The Account deletion PR answers the producer list row of [Risks and open questions](../architecture.md#risks-and-open-questions).

### Deletion audit entry

The audit entry of a deletion holds:

- a random id
- the time
- the document count per location
- the actor kind, `self`, `admin` or `trigger`
- the admin uid, only when an admin acted

The first pass writes the entry as its step 4.
The second pass writes it when it deletes the Auth user, with the actor of the deletion marker.
The counts are those of the pass that writes the entry.
[What deletion keeps](../adr/0011-privacy-and-data-rights.md#what-deletion-keeps) in ADR 0011 holds the rule on uids in this entry.

### Safety net trigger

- The trigger and its purpose are in [Deletion outside the function](../adr/0011-privacy-and-data-rights.md#deletion-outside-the-function) in ADR 0011.
- It reads the Auth user of the event uid first. It goes on only when the Auth user is gone.
- For an existing Auth user it logs one ERROR line `accountDeletionRefused` with the uid, enqueues nothing and changes nothing.
- It enqueues the second pass of [Second pass](#second-pass) for the uid before its cleanup. So a write with an ID token from before the deletion is removed.
- For a deletion through the function it finds nothing. The task it enqueued finds nothing either.
- When it finds data, it deletes it with the step 2 cleanup and writes an audit entry with the actor `trigger`.

## Spend cap evaluation

This is the evaluation of Google Cloud spend cap enforcement, per [Open until the Platform stage spec](../adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec). It runs on the [Scratch project](#scratch-project).

1. Create a budget on the scratch project for the Cloud Run functions service with spend cap enforcement and a cap of 1 USD.
2. Record the launch stage the console shows, the roles it asks for and the services it offers.
3. Record whether the cap pauses Cloud Run functions only or also the Pub/Sub, Firestore and Scheduler traffic that reaches them.
4. Lift the cap and record the steps and the time until functions answer again.

- No step needs real spend. A cap that only a real overrun can trip stays unproven, and the record says so.
- The result goes into an amendment of ADR 0008. Its use in production would change the decision, so it needs a superseding ADR and an owner decision.
- The docs change answers the spend cap row of [Risks and open questions](../architecture.md#risks-and-open-questions).

## Cost accounting items

Each item of [Open until the Platform stage spec](../adr/0008-claude-api-cost-guards.md#open-until-the-platform-stage-spec) has its mechanism and its test.

| Item | Mechanism | Test |
|---|---|---|
| Concurrent runs keep the global overshoot within one section's maximum cost per run | Each section reserves in a transaction on `platform/usage` that counts open reservations, per the [cost guard](claude-integration.md#cost-guard). Firestore serializes the transactions on that document | 4 parallel single-section reserves of 4 learners, with room in the learner share for 2. Exactly 2 pass |
| The daily import pool holds under concurrent imports | [First import pool](#first-import-pool) checks the pool in the same transaction | 3 parallel first import reserves, with room in the pool for 1. Exactly 1 passes |
| Registration closes on spent cost and ignores queued imports | [Registration guards](#registration-guards) read `current.cost` only | A sign-up passes with cost below the close and open first import reservations above it. It is refused at the close |
| Sign-ups above the pool grow the import backlog | The queue of [First import pool](#first-import-pool) defers in order of `deferredAt`. Health shows the backlog | A refused import becomes `deferred` and raises `waiting`. A new link waits behind it. `syncSchedule` enqueues the oldest |
| The spend cap evaluation | [Spend cap evaluation](#spend-cap-evaluation) | the record on the scratch project |

The parallel tests start a fixed number of transactions with `Promise.all`, as the guard test of two concurrent reserves does. No test generates load.

## Data changes

| Document | New fields | Section |
|---|---|---|
| `platform/config` | `switches.modelFeatures`. In `limits`: the registration close, the account cap, the import pool, the budget thresholds, the inactive learner pause, the lesson regeneration size, the health counter retention | Model controls, Registration guards, First import pool, Budget handler, Inactive learners, Lesson regeneration, Health tab |
| `platform/usage` | `current.hours`, `current.signUps`, `current.importPool`, `pool` on a reservation | Usage buckets, Registration guards, First import pool |
| `platform/usage/months/{YYYY-MM}` | `hours`, `signUps` | Usage buckets, Registration guards |
| `platform/health` | `budget`, `imports`, `dailySumAt` | Budget handler, First import pool, Daily sum |
| `platform/health/hours/{YYYY-MM-DDTHH}` | the counters of Health tab | Health tab |
| `platform/stats/days/{YYYY-MM-DD}` | `active`, `weekActive`, telemetry sums, `modelLearners`, `funnel` | Daily sum |
| `usage/{uid}` | `override`, `blocked` | Limit override, Accounts |
| `sources/{sourceId}` | `sync.deferredAt`, the `deferred` result, `regenerate` in a section state, `sync.regenerationDropped` | First import pool, Lesson regeneration |
| `auditLog/{id}` | the fields of [Audit log](#audit-log) | Admin panel |

- Every new document and field is function-written. Learner rules stay.
- `platform/health` and its hours hold no uid. `ACCOUNT_LOCATIONS` gains nothing.
- `packages/core/src/store/` gains the schemas.
- `firestore.indexes.json` exempts from indexing `current.hours` and `current.signUps` of `platform/usage`, `hours` and `signUps` of the month documents and the counters of `platform/health/hours`. No query filters them.
- `tools/platform-config.ts` writes the new limits from [Project limits](../parameters.md#project-limits): the registration close, the account cap, the import pool, the budget thresholds, the inactive learner pause, the lesson regeneration size and the health counter retention.
- The model call path parses `platform/config` with the schema, so a deploy without a new required field fails every model call. Operator step of each PR that adds a required field or task class `lesson`: before the merge, run the script from the PR branch in production, as in [Report patch](error-reports.md#report-patch).

## Tests

Unit tests prove the mechanisms of the stage:
- The budget handler maps each ratio to its target, never lowers the state and ignores a message of an older period and an invalid message.
- Each refusal of [Registration guards](#registration-guards) holds at its edge. A cost of another month counts as 0.
- The pool use counts settled cost of the day and every open pool reservation.
- `issueText` holds no field outside the allowed list, as in the [Error reports tests](error-reports.md#tests).
- The link rule links an open issue and an issue closed as `completed` inside the window. It never links one closed as `not_planned` or `duplicate`, one closed past the window or one with no close date.
- The issue place counter returns the next count below the cap and nothing at the cap. A counter of another UTC day restarts at 1.
- The GitHub client parses its secret on the first call, never when it is built. Its JWT verifies with a test key pair and holds the right claims. It reuses the installation token until shortly before expiry. A non-2xx answer throws an error with the status and no secret.
- A day sums the hours on `CONSOLE_DAY_OFFSET`.
- The month roll moves only the `signUps` day keys of the closed month and keeps the keys of the new month.
- Every callable of `functions/src` passes `enforceAppCheck: true` to `onCall`.
- An audit entry holds no field outside its table. `details` holds no string longer than an id.
- The pause and resume code pauses only an `ENABLED` job and resumes only a `PAUSED` one, against a stubbed `fetch`.

Emulator tests prove the functions and the rules:
- Each action of `ADMIN_ACTIONS` writes one audit entry, and returns `permission-denied` without the claim.
- `listAccounts` returns `permission-denied` without the claim.
- `setServiceState` and the budget handler pause and resume the jobs through a stubbed Scheduler client.
- With `serviceState` `hardStop`, each model callable returns `unavailable` and starts no model call. A learner's queued progress write lands under the rules. This is the `hardStop` follow-up of [ADR 0008](../adr/0008-claude-api-cost-guards.md#consequences).
- A sign-up over the daily account cap is refused. A closed switch refuses a sign-up. The tests call `guardSignUp` against the Firestore emulator.
- A first import over the drained pool becomes `deferred` with `deferredAt` and raises `waiting`.
- The tests of [Cost accounting items](#cost-accounting-items).
- A limit override lets a call pass a limit that refuses it without the override.
- After `setTaskModel`, the next call sends the new model to the stubbed client. `modelFeatures` `off` refuses a learner call and passes an admin call.
- A blocked account has a disabled Auth user and a new `tokensValidAfterTime`. Its documents are unchanged and the guard refuses it with `blocked`.
- Deletion: an account with a document in every location of `ACCOUNT_LOCATIONS` and an Auth user is deleted. A write after the first pass is removed by the second pass. Then no location holds a document of the uid, no `auditLog` entry holds it and the Auth user is gone. One deletion audit entry exists with its actor kind. `deleteAccount {uid}` without the claim returns `permission-denied`. A self-service call past the Account deletion rate limit returns `resource-exhausted`, enqueues no task and writes no audit entry. A write after a trigger run is removed by the second pass that the trigger enqueued. A first pass that fails in its cleanup leaves the Auth user disabled with the deletion marker and its other claims. The second pass then deletes the Auth user and writes the one deletion audit entry, with the actor of the first call. A second pass for an account without the deletion marker, enabled or disabled, changes nothing and logs `accountDeletionRefused`. A trigger run for an existing Auth user changes nothing, enqueues nothing and logs the same line. `unblockAccount` for an account in deletion returns `failed-precondition`, keeps the Auth user disabled with its marker and ends its audit entry `failed`. The cleanup of an account with a pending batch books its reservation at the reserved maximum and leaves no reservation. The cleanup of one with an open batch does the same. A first import batch adds its reserved cost to the first import pool. A source that gains a pending batch between the read of its batch and its delete transaction has that reservation booked too and is deleted. A second cleanup books no further cost.
- A self-service deletion with an old `auth_time` is refused.
- `regenerateLessons` marks only older lessons whose id a source holds, up to the size. A dry run counts the same lessons and writes nothing. A marked section is sent although its hash matches.
- `syncSchedule` skips an account whose `lastRefreshTime` is older than the pause and enqueues the oldest deferred import.
- The daily sum releases a stale reservation and writes `active` and `weekActive`. It adds up the learners of more than one page. It releases a batch reservation at the result retention plus the model call timeout and keeps a younger one.
- The [Automatic issue](#automatic-issue) step, against a fake GitHub client:
  - A `needs-code` report becomes `issued` with the issue number, and the counter rises by 1.
  - A second report with the same key and reason links to the first issue and creates nothing.
  - The same key with another reason, or another learner, gets a new issue.
  - An issue closed as `completed` 2 days ago links. One closed 4 days ago, closed as `not_planned` or missing gets a new issue.
  - At the cap the report stays `needs-code` with no claim and nothing is created.
  - A failing create, or a secret that does not parse, leaves the report `needs-code` with no claim and the counter as before.
  - The lesson of the issue text comes from the report `key`. A key that does not parse takes no place and creates nothing.
  - A live claim, a report in another status and a same-key, same-reason report with a live claim end the run with no call.
  - The same call run twice in sequence creates once.
  - A report that `recordIssue` resolved during the call keeps the admin resolution.
  - A report with `openReports` 1 reaches `issued` through the trigger with no admin call. `openReports` drops to 0, the mirror is gone and no audit entry exists.
- A core unit test proves that a place goes back only while the counter holds the day of the take.
- A GitHub client unit test proves that every call carries the timeout.

Component tests prove the views:
- Each tab renders its figures from fixtures. A tab hides from an account without the claim.
- The banner shows for `maintenance` and `hardStop`. The sync view shows the queued state.
- The deletion dialog calls the sign-in step before the callable and is disabled offline.

## Exit checks

Each [exit criterion](../roadmap.md#stage-9-platform) has one check. The Exit checks PR answers the cost accounting row of [Risks and open questions](../architecture.md#risks-and-open-questions).

| Criterion | Check |
|---|---|
| Every admin action writes an audit entry | The `ADMIN_ACTIONS` emulator test and the deletion emulator test of [Tests](#tests) pass. |
| A sign-up over the daily account cap is rejected | The daily account cap emulator test passes. |
| A first import is deferred when the pool is drained | The pool emulator test passes. |
| Each open cost accounting item has an emulator test | The tests of [Cost accounting items](#cost-accounting-items) pass. The spend cap record is in ADR 0008. |
| A blocked account loses sessions but keeps data | The block emulator test passes. The operator blocks the [Test account](automation.md#test-account), sees its app sign out within the ID token validity and unblocks it. |
| After the second pass, no document holds the deleted uid | The deletion emulator test passes. |
| A limit override and a model change apply | The override and `setTaskModel` emulator tests pass. |
| A closed switch rejects a sign-up | The switch emulator test passes. |
| App Check rejects unattested calls | The `enforceAppCheck` unit test passes. In production, the operator opens a fresh browser profile, blocks the reCAPTCHA host in the developer tools and signs in. A fresh profile holds no cached App Check token, which would stay valid for the [App Check token TTL](../parameters.md#project-limits). Firestore reads and a callable fail, and they pass again without the block. |
| A code-fix report gets a sanitized issue with no admin step | The `issueText` unit test and the [Automatic issue](#automatic-issue) emulator tests pass. The operator files a code-fix report on the Test account and finds only allowed fields in its issue. |
| A budget message triggers maintenance, the hard stop and a restore on a scratch project | The scratch steps below. |
| The `hardStop` emulator test passes | The `hardStop` emulator test of [Tests](#tests) passes. |

Scratch project steps:

1. Set up the [Scratch project](#scratch-project).
2. Publish a message with a ratio of 0.85 with `gcloud pubsub topics publish budget-notifications`. `serviceState` becomes `maintenance`.
3. Publish a ratio of 1.0. `serviceState` becomes `hardStop`, and `gcloud scheduler jobs list` shows every job `PAUSED`.
4. Run `tools/admin-call.ts` with `setServiceState` and the state `normal`. The jobs show `ENABLED`, and the audit log holds the three entries.
5. Run [Spend cap evaluation](#spend-cap-evaluation), then delete the scratch project.

## Open checks

Each fact below is unconfirmed. The PR or check that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| Firebase names the job of a scheduled function `firebase-schedule-{function}-{region}` | The code builds the name `firebase-schedule-{function}-europe-west4`. An owner step confirms it with `gcloud scheduler jobs list` on production | The code lists the jobs and matches the function name |
| `createCustomToken()` and `createToken()` sign with the impersonated `admin-tools` credentials | #976, on the scratch project. The record names the credentials of the run | Grant `admin-tools` Service Account Token Creator on itself. Otherwise an owner question |

## Handoffs

- The [Public launch stage](../roadmap.md#stage-11-public-launch) opens registration with the switch of [Registration guards](#registration-guards). Its [Cost monitoring](public-launch.md#cost-monitoring) reads the [Statistics tab](#statistics-tab). Its exit checks delete the Test account with [Account deletion](#account-deletion).
- The load of older sections stays without a stage, per [Risks and open questions](../architecture.md#risks-and-open-questions).

## Sources

Read on 2026-12-06.

- https://docs.cloud.google.com/billing/docs/how-to/budgets-programmatic-notifications (payload fields, attributes, several messages a day, at-least-once delivery, roles to connect a topic)
- https://docs.cloud.google.com/scheduler/docs/reference/rest/v1/projects.locations.jobs/pause (pause needs an `ENABLED` job, `cloudscheduler.jobs.pause`)
- https://docs.cloud.google.com/scheduler/docs/reference/rest/v1/projects.locations.jobs/resume, read on 2026-12-29 (resume needs a `PAUSED` job, `cloudscheduler.jobs.enable`)
- https://docs.cloud.google.com/monitoring/uptime-checks (`gcloud monitoring uptime create`, at least three checkers)
- https://cloud.google.com/stackdriver/pricing (uptime check executions: 1 million free per project, each regional execution counts)
- https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps (spend caps per project and service, Cloud Run functions supported, manual lift, persistent resources keep running)
- https://firebase.google.com/docs/app-check/enable-enforcement (enforcement per product in the console, up to 15 minutes, check the metrics first)
- https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/Config (`client.permissions` holds `disabledUserSignup` and `disabledUserDeletion`), read on 2026-12-29
- https://firebase.google.com/docs/auth/users (users can sign up and delete their accounts by default, the user actions setting is on the Authentication settings page of the Firebase console, a disabled action returns `auth/admin-restricted-operation` for Web API calls), read on 2026-12-29
