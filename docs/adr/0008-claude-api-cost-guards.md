# 0008. Claude API and cost guards

## Status
Accepted

Date: 2026-11-05

## Context
The operator pays for every model call and for the Google Cloud bill.
Sign-up is open, so abuse must not reach unbounded cost.
This ADR decides every model limit and budget.
The ADR that relies on a Google platform price records it as a snapshot.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices), [Models and versions](../parameters.md#models-and-versions), [Measured sizes](../parameters.md#measured-sizes), [Project limits](../parameters.md#project-limits) and [Cost at scale](../parameters.md#cost-at-scale) of the parameter table.

### Model prices and provider limits
Prices per million input and output tokens:
- Claude Haiku 5.5: 0.10 and 0.50 USD for prompts up to 100,000 tokens. Longer prompts pay higher prices.
- Claude Sonnet 5.5: 2 and 10 USD.
- Claude Opus 5.5: 4 and 20 USD.

A lesson section takes the tokens that [ADR 0005](0005-lesson-pipeline-code-and-claude-api.md#context) estimates.
It costs about 0.003 USD on Haiku, 0.05 on Sonnet and 0.10 on Opus.
An interactive call costs about 0.0004 USD on Haiku.
The Anthropic console accepts a monthly spend limit below the tier cap. Requests stop at that limit.
Anthropic rate limits apply per organization, so all learners share one request budget.

### Budget notifications
Cloud Billing sends budget notifications to Pub/Sub several times a day with the current cost.
Delivery is at least once. A message can repeat or arrive out of order.
The first message can take several hours. Billing data itself lags by hours.

### Constraints on a hard stop
Rules that deny all writes would reject queued offline writes on reconnect.
Progress cannot be rebuilt, per `docs/architecture.md`.
Firestore costs far less than model calls, per ADR 0007.

## Options

### Option 1: Per-learner limits only
- Cost: low to build.
- Gain: simple to explain.
- Loss: many new accounts multiply the cost.

### Option 2: Per-learner, global and new-account guards plus a Google Cloud hard stop
- Cost: more moving parts.
- Gain: bounded spend even under abuse.
- Loss: limits can block honest learners.

### Option 3: Admin approval of each account
- Cost: manual work per sign-up.
- Gain: full control.
- Loss: no self-service sign-up.

### Option 4: Detach billing at 100%
- Cost: little.
- Gain: a hard cap.
- Loss: Google warns that resources may be irretrievably deleted.

### Hard stop A: Deny-all Firestore rules
- Cost: a rules deploy from a function.
- Gain: Firestore traffic stops too.
- Loss: queued offline progress is rejected and lost. The saving is a small line of the bill.

### Hard stop B: A service state in `platform/config`
- Cost: every function checks the state.
- Gain: learner writes still land, so no queued progress is lost.
- Loss: Firestore reads and writes stay billed during the stop.

## Decision
Use option 2, with hard stop B.

### Per-learner and global limits
Per learner, the limit is 200 model requests a day and 3 USD a month.
Over a per-learner limit, model features turn off for that learner.
A burst limit allows 10 model requests per learner per minute.
For the first 7 days, interactive calls are capped at 1 USD.
The global limit is 50 USD a month, set as the spend limit in the Anthropic console.
Alerts fire at 25 and 50 USD.
10 USD of the global budget is reserved for the admin account, which has no per-learner limits.
Learner calls stop when learner spend reaches the remaining 40 USD.

#### Burst limit
The burst limit keeps one script from draining a day's requests in seconds.
It also protects the shared organization rate limit.
10 a minute covers a learner who asks for a hint or a grade on every card.
Over the burst limit, the app waits, as the [Claude integration stage spec](../specs/claude-integration.md#burst-limit) sets out.

### Registration and imports
Registration closes at 80% of the 40 USD learner share, which is 32 USD.
It reopens next month unless the admin closed it.
At most 20 new accounts a day are allowed.
The first import takes the 20 most recent sections.
The learner loads older sections on demand, within the per-learner limits.
First imports run through a queue with a shared pool of 5 USD a day.
A drained pool defers imports to the next day with a message.

#### First import cost
The first import is outside the week-one cap.
On Sonnet, 20 sections at about 0.05 USD cost about 1 USD.
That equals the whole week-one cap, so a capped import would leave no interactive calls.
The first import stays bounded by its 20 sections and by the daily pool.
It counts toward the learner's 3 USD month and the global month, not toward daily requests.
The pool covers about 5 full first imports a day.
A one-day burst of 20 sign-ups takes 4 days of pool, if no other sign-up follows.
Its last imports then run on the fourth day.

#### Week-one cap scope
The week-one cap covers interactive calls only.
On Haiku, 7 days of 200 requests cost about 0.56 USD, so the cap binds only on a costlier model.
Later syncs count toward the daily requests and the 3 USD month.

### Capacity
The learner share is 40 USD a month.
In the worst case every learner reaches 3 USD, so the budget carries 13 learners.
A typical active learner makes the daily model calls of the [reference learner](0007-data-model.md#bounds) of ADR 0007 on Haiku. That is about 0.12 USD a month.
Estimate 8 new or changed sections a month on Sonnet, about 0.40 USD.
A typical learner then costs about 0.52 USD a month. The design capacity is about 75 such learners.
Each first import uses the month's budget of about two typical learners.
200 Haiku calls a day for 30 days cost about 2.4 USD. So the 3 USD cap binds only with sync cost.
The expected scale is at most 100 [learners](0007-data-model.md#bounds).

#### Budget edge
At the edge, registration closes first at 32 USD.
At 40 USD, model features turn off for all learners until the month ends. Training continues.
The 50 USD console limit is the backstop for admin spend and for guard error.

### Error reports
Processing an error report is a model call on the lesson pipeline model.
It runs the cost guard like any model call.
It counts toward the daily requests, the burst limit and the monthly cost.
A patch reads the lesson and returns a small schema-validated change, about 0.02 USD on Sonnet. This is an estimate.
Over a limit, the report stays open with status `limited`. A daily job retries it.

### Report cap
A learner has at most 5 open reports. Open means not yet in a final status.
Rules enforce the cap through the counters `openReports` and `reportSeq` in `learners/{uid}`.
One batch creates at most one report, so one +1 can never cover several reports.
Only the report trigger lowers `openReports`. No function touches `reportSeq`.
The [Data stage spec](../specs/data.md#report-counters) holds the counter rules.
Content reports reach a final status within minutes, so honest use stays below the cap.
The cap bounds a learner's entries in the admin queue to 5.
It also bounds the cost a learner can queue to about 0.10 USD.

### Cost recording
A model call cannot run inside a Firestore transaction.
So the guard reserves the call's maximum cost before the call and settles the actual cost after it.
The [Data stage spec](../specs/data.md#budget-arithmetic) counts the reads and writes of an interactive call.
A stale reservation is released and records no cost.
A sync run reserves and settles each section like an interactive call, in `usage/{uid}` and `platform/usage`.
A section takes tens of seconds, so its writes load `platform/usage` less than one active learner's interactive calls.
ADR 0007 counts two writes per interactive call on that document.
A rebuild of `platform/usage` from the `usage/{uid}` documents is not worth its machinery at this scale.
The [Claude integration stage spec](../specs/claude-integration.md#cost-guard) holds the guard and the sync recording.
The [Platform stage spec](../specs/platform.md#stale-reservations) holds the daily release of stale reservations.

#### Cost recording invariants and bounds
- A limit check counts open reservations as spent.
- An account deletion never lowers the global month cost.
  It holds because `platform/usage` is never rebuilt from the `usage/{uid}` documents.
- The global overshoot of one run is at most one section's maximum cost.
  Each section is reserved in `platform/usage` before it runs.
- The console spend limit bounds any error of this accounting.

### Service state
`platform/config.serviceState` is `normal`, `maintenance` or `hardStop`, in that order.
The app reads `platform/config` already, so the banner needs no extra read.

In `maintenance`:
- Functions refuse model calls, sync, reminders and new registrations.
- Other callables keep working, such as consent, export and deletion.
- The app shows a banner. Training on existing content continues.

In `hardStop`, in addition:
- The Cloud Scheduler jobs are paused, so no scheduled function runs.
- Every callable refuses except admin actions, data export and account deletion.
- The report trigger leaves new reports open.
- Firestore rules do not change. The learner's writes under `learners/{uid}` keep landing.

Rules do not read the state, so a learner write costs no extra read.
Billing stays attached.

### Budget handler
Google Cloud has a budget of 20 USD a month, with thresholds at 80% and 100%.
A budget notification sets the state `maintenance` at 80% and `hardStop` at 100%.
The handler raises the state only above the current one, so a repeated or late message changes nothing.
The handler never moves the state down. A new budget period does not clear it either.
Only the admin clears the state, through an admin function that also resumes the schedules.
The admin function writes an entry in `auditLog`.
Within the same month, the next notification sets the state again unless the admin raises the budget.
The [Platform stage spec](../specs/platform.md#budget-handler) holds the handler steps.

### Google Cloud bill at scale
The figures at 20, 75 and 100 learners are in [Cost at scale](../parameters.md#cost-at-scale). ADR 0007 and ADR 0010 hold their inputs.
At 20, 75 and 100 learners Firestore costs about 0.19, 0.70 and 1.12 USD a month, and reCAPTCHA costs nothing.
Scheduler adds about 0.10 USD for its fourth job. The bill stays far below the 20 USD budget.
The expected scale is at most 100 learners.
Sensitivity check: at 1,000 learners Firestore at about 19 USD and reCAPTCHA at 8 USD reach about 27 USD, above the budget.
So a tenfold learner count needs a new Google Cloud budget and a new model budget.

### Models
The lesson pipeline defaults to Claude Sonnet 5.5 and interactive calls to Claude Haiku 5.5.
The allowlist is Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5.
The client never sends a model id.
A model outside the allowlist is rejected.
The admin changes the model per task class, and the change is logged in the audit log.

## Consequences
- Positive: spend is bounded at learner, global and Google Cloud level.
- Positive: training keeps working when model features turn off.
- Positive: offline progress survives a hard stop.
- Positive: a duplicate or late budget message cannot lower or flap the state.
- Negative: Firestore traffic stays billed during a hard stop.
- Negative: email budget alerts only notify, while the Pub/Sub trigger acts.
- Negative: billing data lags by hours, so the caps are approximate.
- Negative: honest learners may hit a limit.
- Negative: a call whose settlement fails records no cost, so the console spend limit stays the backstop.
- Negative: after a one-day burst of 20 sign-ups, the last first imports run on the fourth day.
- Negative: the model budget carries about 75 typical learners, or 13 at the per-learner cap.
- Follow-up: `openReports` and `reportSeq` enter the rules and emulator tests in [the Data stage](../roadmap.md#stage-3-data).
- Follow-up: an emulator test sets `serviceState` to `hardStop`. Model calls are refused and queued progress writes land.
  [The Platform stage](../roadmap.md#stage-9-platform) records it.

### Open until the Platform stage spec
The "Platform" stage spec designs these items.
It tests the counter items on the emulator and the spend cap on a scratch project.
- Concurrent runs must keep the global overshoot within one section's maximum cost per run.
- The daily import pool must hold under concurrent imports.
- Registration closes on spent cost and ignores queued imports.
- Sign-ups above the pool, about 5 a day, grow the import backlog.
- An evaluation of Google Cloud spend cap enforcement, in Preview, as a backstop for Cloud Functions.
  It caps one service in one project and pauses only usage-based APIs, not storage.
  Lifting a cap is a manual step.

## Sources
- https://platform.claude.com/docs/en/about-claude/pricing (model prices, Haiku prompt-length pricing)
- https://platform.claude.com/docs/en/api/rate-limits (spend limits set in the console, organization rate limits)
- https://cloud.google.com/billing/docs/how-to/budgets-programmatic-notifications (cadence, at-least-once delivery, order, payload)
- https://cloud.google.com/billing/docs/how-to/disable-billing-with-notifications (risk of detaching billing)
- https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps (spend cap enforcement, Preview, scope and manual lift)
- https://cloud.google.com/recaptcha/pricing

## Amendments

- 2026-11-20: The [pipeline spike](../specs/pipeline-spike.md#results) measured the section cost on Sonnet 5.5 at effort `high`. New limit values apply from the same day. Current values are in [Project limits](../parameters.md#project-limits).
  - One changed section on a cold cache costs about 0.124 USD, failed and truncated calls included. The estimate of this ADR was 0.05 USD.
  - A first import of 20 sections costs about 2.43 USD. This ADR stated about 1 USD.
  - A typical learner costs about 1.11 USD a month: 0.12 USD of interactive calls on Haiku plus 8 changed sections at 0.124 USD.
  - The largest output reached the 16,000 `max_tokens` of the spike. One long homework section hit it in the Full, Batch and Previous runs, so its full size is unknown. The largest finished output was just under 16,000 tokens.
  - The global limit stays 50 USD, the admin reserve 10 USD, the learner share 40 USD and the registration close 32 USD.
  - The design capacity is about 36 typical learners (40 / 1.11). Registration closes at about 29 typical learners (32 / 1.11).
  - The per-learner model cost limit is 4 USD a month, up from 3 USD. In the worst case every learner reaches 4 USD, so the learner share carries 10 learners.
  - 200 Haiku calls a day for 30 days cost about 2.4 USD, so the 4 USD limit binds only with sync cost.
  - The first import still counts toward the learner's month. In the sign-up month about 1.45 USD remains after the first import and the interactive calls (4 - 2.43 - 0.12).
  - At most 5 new accounts a day are allowed, down from 20. The first import pool stays 5 USD a day. It covers 2 first imports a day.
  - A full day of 5 sign-ups queues about 12 USD of first imports. Its last import runs on the third day. Consecutive full days grow the backlog by 3 imports a day.
  - The lesson pipeline `max_tokens` cap is 32,000 tokens, twice the spike cap.
  - The cost guard reserves about 0.35 USD per section on Sonnet: about 13,000 prompt tokens plus 32,000 output tokens. That is also the bound on the global overshoot of one run.
  - The [Lesson pipeline stage](../roadmap.md#stage-14-lesson-pipeline) re-measures the cap on the revised lesson prompt. The [Claude integration stage](../roadmap.md#stage-7-claude-integration) sets the cap of interactive calls.
- 2026-11-23: The [revised lesson prompt](../specs/pipeline-spike.md#prompt-version-2) was measured on the real notes. Its largest output is 17,264 tokens, thinking included.
  - The cap stays 32,000 tokens while the largest output is at most 24,000 tokens. That keeps at least 25% headroom.
  - A larger output needs a new decision, because the cap sets the reservation per section.
- 2026-11-24: [ADR 0015](0015-batch-api-for-unattended-syncs.md) decides the Batch API path of the sync check schedule, the first import and a Doc link. It holds how a batch is reserved and how it counts toward the request limits.
- 2026-11-30: The [Lesson pipeline stage](../specs/lesson-pipeline.md#measurements) measured prompt version 5 on the real notes. The runs used the Batch API, Sonnet 5.5 and effort `high`. No limit value changes. Current values are in [Measured sizes](../parameters.md#measured-sizes) and [Project limits](../parameters.md#project-limits).
  - A section costs about 0.0653 USD through the Batch API on a cold cache. A lesson section costs about 0.056 USD and a homework section about 0.075 USD. The 2026-11-20 amendment stated 0.124 USD on a cold cache.
  - The run cost 0.0595 USD a section, with one cache write and 28 cache reads. A sync check usually sends 1 or 2 sections, after the 5-minute cache has expired. So each section pays the cache write of the 5,005-token prefix, about 0.006 USD more than a cache read. The cold-cache mean adds that to 28 of the 29 sections ((1.7269 + 28 x 0.006) / 29).
  - The run of all sections measured new sections with no previous JSON.
  - A single call of "Refresh" costs about 0.131 USD on a cold cache: twice the Batch price of the section plus the full cache write. This is derived from the 50% Batch price, not measured.
  - A first import of 20 sections costs about 1.23 USD with one cache write. The 2026-11-20 amendment stated about 2.43 USD.
  - A typical learner costs about 0.64 USD a month: 0.12 USD of interactive calls on Haiku plus 8 sections at the cold-cache Batch mean of 0.0653 USD.
  - The design capacity is about 62 typical learners (40 / 0.642). Registration closes at about 50 typical learners (32 / 0.642).
  - Sensitivity: with all 8 sections through "Refresh" at 0.131 USD, a typical learner costs about 1.17 USD a month. The design capacity is then about 34 typical learners and registration closes at about 27.
  - In the sign-up month about 2.65 USD remains after the first import and the interactive calls (4 - 1.23 - 0.12).
  - The first import pool of 5 USD a day still covers about 2 first imports a day. The measured first import reserved 3.38 USD before it settled at 1.22 USD on a warm cache.
  - The largest output is 19,731 tokens, thinking included. It is below the 24,000-token threshold of the 2026-11-23 amendment, so the cap stays 32,000 tokens with 38% headroom.
  - The global limit, the admin reserve, the learner share, the registration close, the per-learner model cost limit, the new account limit and the first import pool stay.
- 2026-12-06: An admin call and an admin section follow [Admin calls](../specs/claude-integration.md#admin-calls) of the Claude integration stage spec.
  - The "reserved in `platform/usage`" statements of [Cost recording](#cost-recording) and its invariants cover learner calls and learner sections.
  - The global month cost is `cost` plus `adminCost` of `platform/usage`.
- 2026-12-06: The [Platform stage spec](../specs/platform.md#cost-accounting-items) designs each item of [Open until the Platform stage spec](#open-until-the-platform-stage-spec) and names its test.
  - The registration close reads the spent learner cost of the month. Open reservations do not count.
  - The spend cap evaluation records its result in a later amendment.
- 2026-12-07: The [Claude integration stage](../specs/claude-integration.md#measurements) measured the six interactive task classes. Current values are in [Models and versions](../parameters.md#models-and-versions), [Measured sizes](../parameters.md#measured-sizes) and [Project limits](../parameters.md#project-limits).
  - `explain` and `level` run on Claude Sonnet 5.5 at effort `low`. `hint`, `check`, `word` and `sentences` stay on Claude Haiku 5.5.
  - `explain` costs about 0.0049 USD a call and `level` about 0.019 USD a call. The `level` cost is a lower bound, measured at seed size with about 8,600 input tokens.
  - The per-class costs in [Measured sizes](../parameters.md#measured-sizes) supersede the statement of [Model prices and provider limits](#model-prices-and-provider-limits) that an interactive call costs about 0.0004 USD on Haiku.
  - A typical learner costs about 0.62 USD a month: about 0.10 USD of interactive calls plus 0.52 USD of sections. The interactive part counts `hint`, `check`, `word` and `sentences` at about 0.00033 USD a call. The 2026-11-30 amendment stated 0.64 USD.
  - Explanations and level suggestions are rare and stay outside the reference learner, per [Budget arithmetic](../specs/data.md#budget-arithmetic) and [Explain](../specs/claude-integration.md#explain) of the Claude integration stage spec.
  - [Week-one cap scope](#week-one-cap-scope) says 200 calls a day cost about 0.56 USD in 7 days. [Capacity](#capacity) says they cost about 2.4 USD in 30 days. The 200-call bullet of the 2026-11-20 amendment says the same. These no longer hold, because of the per-class costs.
  - 200 `level` calls cost about 3.81 USD a day.
  - The 1 USD week-one cap is reached after about 52 `level` calls or 203 `explain` calls.
  - The 4 USD per-learner month limit is reached after about 210 `level` calls or 811 `explain` calls.
  - `sentences` on Haiku also passes both limits at 200 calls a day: about 1.19 USD in 7 days and about 5.1 USD in 30.
  - The week-one cap and the per-learner month limit now bind on interactive calls alone. That is their purpose. No limit value changes.
  - The registration close stays the 32 USD spend threshold. Only the derived counts change. The design capacity is about 64 typical learners (40 / 0.622). Registration closes at about 51 typical learners (32 / 0.622).
  - In the sign-up month about 2.67 USD remains after the first import and the interactive calls (4 - 1.23 - 0.10).
- 2026-12-15: The spend cap evaluation of [Open until the Platform stage spec](#open-until-the-platform-stage-spec) ran on the scratch project, per [Spend cap evaluation](../specs/platform.md#spend-cap-evaluation). The billing account currency is PLN. The decision stays. Use of the cap in production needs a superseding ADR.
  - Creation: the Cloud Billing Budget API v1 creates a budget with a spend cap. The console and `gcloud billing budgets create` were not used. The `gcloud` command has no spend cap flag and v1beta1 has no `spendCap` field. The Budget API had to be enabled on the project first.
  - The measured budget: one project, one service (Cloud Run functions), calendar month, credits excluded, thresholds 0.5, 0.8 and 1.0, amount 4 PLN (about 1 USD) and `spendCap.inputState` `CONFIGURED`. The response returned `spendCap.outputState` `CONFIGURED`.
  - An amount in USD on a PLN account was refused with `INVALID_ARGUMENT`. The amount must use the account currency.
  - The function `clientError` in `europe-west4` answered HTTP 400 to an empty request in 0.2 s. So it was alive while the cap was `CONFIGURED`.
  - Documented limits, read on 2026-12-15 in the [spend cap guide](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps) and the [Budget API spend cap page](https://docs.cloud.google.com/billing/docs/how-to/budget-api-spend-cap):
    - Eligible services are Gemini API, Gemini Enterprise Agent Platform, Cloud Run and Cloud Run functions.
    - A budget covers one project and one service.
    - The cap enforces when the gross estimated cost exceeds 100% of the target.
    - Usage of the named service is paused for the rest of the budget period.
    - Persistent resources such as compute and storage are not paused.
    - The roles are Billing Account Administrator, or Billing Account Costs Manager plus Editor on the project.
    - The pages do not state the launch stage. This ADR keeps Preview.
  - Pub/Sub, Firestore and Scheduler: the documented scope of a spend cap budget is one service. So the pages do not document them as paused by a cap on Cloud Run functions. The pause scope is unproven, because the cap never enforced.
  - Lift: an API `PATCH` of `spendCap.inputState` to `AWAITING_NEXT_PERIOD` on a cap in `CONFIGURED` was refused with `FAILED_PRECONDITION`. Only an enforced cap can be lifted. The lift steps and the time until functions answer again are unproven.
  - Documented lift behavior: services can take up to one hour to return to normal. A lifted cap does not trigger again in the period unless the amount is raised and `inputState` is set to `CONFIGURED`. While a cap is enforced, other updates of the budget fail.
  - Unproven: the enforcement, the pause scope and the lift time. Each needs a real overrun of 1 USD. The issue of this evaluation excludes real spend.
  - Consequence: the cap is a candidate backstop only for Cloud Run functions. Creating it needs no console. Its enforcement stays unproven. The hard stop B of this ADR does not depend on it.
- 2026-12-22: The budget message steps of the [Platform stage exit checks](../specs/platform.md#exit-checks) ran on a scratch project. The Budget API refuses a spend cap budget that feeds `budget-notifications`.
  - A spend cap needs project level notifications. The API answers `INVALID_ARGUMENT` "Spend Caps must have project level notifications enabled".
  - A spend cap refuses a Pub/Sub topic: "Spend Caps cannot configure PubSub notification topics".
  - The create call passed only with `notificationsRule.enableProjectLevelRecipients` true and no topic.
  - Consequence: a spend cap budget publishes nothing to `budget-notifications`. So it cannot set `maintenance` or `hardStop` through the [Budget handler](#budget-handler). The budget that feeds the topic carries no spend cap.
  - A spend cap would need a separate budget. The decision stays. Use of the cap in production still needs a superseding ADR.
- 2026-12-22: The owner raised the open report cap of [Report cap](#report-cap) to 30, up from 5. The current value is in [Project limits](../parameters.md#project-limits).
  - The cap bounds a learner's entries in the admin queue to 30. At 20, 75 and 100 learners that is at most 600, 2,250 and 3,000 entries.
  - It bounds the cost a learner can queue to about 0.60 USD at the 0.02 USD patch estimate of this ADR, up from about 0.10 USD. The [measured patch cost](../parameters.md#measured-sizes) of 0.010 USD, a lower bound, gives about 0.30 USD.
  - At 20, 75 and 100 learners with every learner at the cap, the queued cost is about 12, 45 and 60 USD at the estimate. The 75 and 100 learner figures exceed the 40 USD learner share, which stays the bound on spend.
  - No model limit changes.
