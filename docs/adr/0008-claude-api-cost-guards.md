# 0008. Claude API and cost guards

## Status
Accepted

Date: 2026-11-05

## Context
The operator pays for every model call and for the Google Cloud bill.
Sign-up is open, so abuse must not reach unbounded cost.
This ADR holds every model limit and budget number.
Google platform prices sit with the ADR that relies on them.

Prices per million input and output tokens:
- Claude Haiku 5.5: 0.10 and 0.50 USD for prompts up to 100,000 tokens. Longer prompts pay higher prices.
- Claude Sonnet 5.5: 2 and 10 USD.
- Claude Opus 5.5: 4 and 20 USD.

A lesson section takes about 5k input and 4k output tokens, per ADR 0005.
It costs about 0.003 USD on Haiku, 0.05 on Sonnet and 0.10 on Opus.
An interactive call costs about 0.0004 USD on Haiku.
The Anthropic console accepts a monthly spend limit below the tier cap. Requests stop at that limit.
Anthropic rate limits apply per organization, so all learners share one request budget.

Cloud Billing sends budget notifications to Pub/Sub several times a day with the current cost.
Delivery is at least once. A message can repeat or arrive out of order.
The first message can take several hours. Billing data itself lags by hours.

Rules that deny all writes would reject queued offline writes on reconnect.
Progress cannot be rebuilt, per `docs/architecture.md`.
Firestore costs far less than model calls, per ADR 0007.

## Options

### Option 1: Per-user limits only
- Cost: low to build.
- Gain: simple to explain.
- Loss: many new accounts multiply the cost.

### Option 2: Per-user, global and new-account guards plus a Google Cloud hard stop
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

### Per-user and global limits
Per user, the limit is 200 model requests a day and 3 USD a month.
A burst limit allows 10 model requests per user per minute.
For the first 7 days, interactive calls are capped at 1 USD.
The global limit is 50 USD a month, set as the spend limit in the Anthropic console.
Alerts fire at 25 and 50 USD.
10 USD of the global budget is reserved for the admin account, which has no per-user limits.
Learner calls stop when learner spend reaches the remaining 40 USD.

The burst limit keeps one script from draining a day's requests in seconds.
It also protects the shared organization rate limit.
10 a minute covers a learner who asks for a hint or a grade on every card.
Over the burst limit, the function returns `resource-exhausted` with a retry time, and the app waits.

### Registration and imports
Registration closes at 80% of the 40 USD learner share, which is 32 USD.
It reopens next month unless the admin closed it.
At most 20 new accounts a day are allowed.
The first import takes the 20 most recent sections.
The learner loads older sections on demand, within the per-user limits.
First imports run through a queue with a shared pool of 5 USD a day.
A drained pool defers imports to the next day with a message.

The first import is outside the week-one cap.
On Sonnet, 20 sections at about 0.05 USD cost about 1 USD.
That equals the whole week-one cap, so a capped import would leave no interactive calls.
The first import stays bounded by its 20 sections and by the daily pool.
It counts toward the learner's 3 USD month and the global month, not toward daily requests.
The pool covers about 5 full first imports a day.
A one-day burst of 20 sign-ups takes 4 days of pool, if no other sign-up follows.
Its last imports then run on the fourth day.

The week-one cap covers interactive calls only.
On Haiku, 7 days of 200 requests cost about 0.56 USD, so the cap binds only on a costlier model.
Later syncs count toward the daily requests and the 3 USD month.

### Capacity
The learner share is 40 USD a month.
In the worst case every learner reaches 3 USD, so the budget carries 13 learners.
A typical active learner makes 10 Haiku calls a day, per ADR 0007. That is about 0.12 USD a month.
Estimate 8 new or changed sections a month on Sonnet, about 0.40 USD.
A typical learner then costs about 0.52 USD a month. The budget carries about 75 such learners.
Each first import uses the month's budget of about two typical learners.
200 Haiku calls a day for 30 days cost about 2.4 USD. So the 3 USD cap binds only with sync cost.

At the edge, registration closes first at 32 USD.
At 40 USD, model features turn off for all learners until the month ends. Training continues.
The 50 USD console limit is the backstop for admin spend and for guard error.

### Error reports
Processing an error report is a model call on the lesson pipeline model.
It runs the cost guard like any model call.
It counts toward the daily requests, the burst limit and the monthly cost.
A patch reads the lesson and returns a small schema-validated change, about 0.02 USD on Sonnet. This is an estimate.
Over a limit, the report stays open with status `limited`. A daily job retries it.

A learner has at most 5 open reports. Open means not yet in a final status.
Rules cannot count documents, so a counter `openReports` in `students/{uid}` holds the number.
A second counter `reportSeq` in the same document only grows. Onboarding sets both to 0.
The learner creates a report in one batch with `reportSeq` +1 and `openReports` +1.
The report id must equal `r` followed by the new `reportSeq`.
The new `openReports` must be at most 5.
Rules read the new `reportSeq` with `getAfter()`, so every create in one batch would need the same id.
So only one report fits in a batch, and one +1 can never cover several reports.
The learner may change the two counters only together, and only when report `r{new reportSeq}` is new in that batch.
Only the report trigger lowers `openReports`, by 1 at a final status. No function touches `reportSeq`.
Offline batches apply in order, so a sixth queued report fails alone.
Two offline devices that pick the same `reportSeq` keep only the report that arrives first.
Content reports reach a final status within minutes, so honest use stays below the cap.
The cap bounds a learner's entries in the admin queue to 5.
It also bounds the cost a learner can queue to about 0.10 USD.

### Cost recording
A model call cannot run inside a Firestore transaction, so the guard reserves and then settles.
1. A first transaction on `usage/{uid}` and `platform/usage` checks every limit.
   It counts one request and reserves the call's maximum cost.
2. The model call runs.
3. A second transaction replaces the reservation with the actual cost.

The guard reads the day count, the month cost, the minute bucket and open reservations.
They sit in the `current` block of `usage/{uid}`.
The maximum cost is the prompt tokens plus the `max_tokens` cap, at the model's prices in `platform/config`.
The actual cost is the token usage of the response times the same prices.
Each transaction reads and writes `usage/{uid}` and `platform/usage`.
So an interactive call costs 4 reads and 4 writes, as the [draft Data spec](../superpowers/specs/2026-11-05-data-stage-draft.md#budget-arithmetic) counts.
A reservation not settled within the call timeout counts as stale.
The next guard check of that learner or the daily sum releases it.
A released reservation records no cost. The console spend limit covers that gap.

A sync run records each section's reservation and cost in `usage/{uid}` only.
It reads `platform/usage` for the global check and checks the limits before each section.
It adds its total to `platform/usage` once, at its end. A run that stops early still adds its total.
Until that add, `usage/{uid}` marks the run's cost as `unposted`.
A run killed at the function timeout may not add its total.
The daily sum function rebuilds `platform/usage` for the month from the month's `usage/{uid}` documents.
The rebuild also includes `deletedCost`, which holds the cost of accounts deleted this month.
The deletion function in ADR 0011 adds an account's current-month cost to `deletedCost`.
It does so in the transaction that deletes `usage/{uid}`, so a retry cannot add it twice.

Invariants and bounds:
- A limit check counts open reservations as spent.
- The section loop of a sync run never writes `platform/usage`.
- A missed end-of-run add is corrected by the next daily rebuild.
- An account deletion never lowers the global month cost.
- The global overshoot of one run is at most its remaining sections, about 1 USD.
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
- Firestore rules do not change. The learner's writes under `students/{uid}` keep landing.

Rules do not read the state, so a learner write costs no extra read.
Billing stays attached.

### Budget handler
Google Cloud has a budget of 20 USD a month, with thresholds at 80% and 100%.
The budget notification triggers a function through Pub/Sub.
The function computes a target state from `costAmount` divided by `budgetAmount`.
At 80% the target is `maintenance`. At 100% it is `hardStop`.
In a transaction on `platform/config`, it applies the target only when it is above the current state.
So a repeated or late message changes nothing.
The function never moves the state down. A new budget period does not clear it either.
Only the admin clears the state, through an admin function that also resumes the schedules.
The admin function writes an entry in `auditLog`.
Within the same month, the next notification sets the state again unless the admin raises the budget.

The Firestore cost is in ADR 0007 and the reCAPTCHA cost in ADR 0010.
At the capacity of about 75 learners those lines keep the Google Cloud bill near 1 USD.
At 1,000 learners they alone reach about 18 USD, above the 80% threshold.
So a tenfold learner count needs a new Google Cloud budget and a new model budget.

### Models
The lesson pipeline defaults to Claude Sonnet 5.5 and interactive calls to Claude Haiku 5.5.
The allowlist is Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5.
The client never sends a model id.
A model outside the allowlist is rejected.
The admin changes the model per task class, and the change is logged in the audit log.

## Consequences
- Positive: spend is bounded at user, global and Google Cloud level.
- Positive: training keeps working when model features turn off.
- Positive: offline progress survives a hard stop.
- Positive: a duplicate or late budget message cannot lower or flap the state.
- Negative: Firestore traffic stays billed during a hard stop.
- Negative: email budget alerts only notify, while the Pub/Sub trigger acts.
- Negative: billing data lags by hours, so the caps are approximate.
- Negative: honest learners may hit a limit.
- Negative: a call whose settlement fails records no cost, so the console spend limit stays the backstop.
- Negative: after a one-day burst of 20 sign-ups, the last first imports run on the fourth day.
- Negative: the model budget carries about 75 typical learners, or 13 at the per-user cap.
- Follow-up: the "Data" stage adds `openReports` and `reportSeq` to the rules and the emulator tests.
- Follow-up: an emulator test sets `serviceState` to `hardStop`. Model calls are refused and queued progress writes land.
  The "Platform" stage records it.

### Open until the Platform stage spec
The "Platform" stage spec designs these items.
It tests the counter items on the emulator and the spend cap on a scratch project.
- The global counter lags behind runs in flight.
  The lag is at most the number of concurrent runs times the maximum run cost.
- The daily rebuild must not count a run's cost twice, once as settled and once as `unposted`.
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
- https://cloud.google.com/recaptcha/pricing (10,000 free assessments, 8 USD flat to 100,000)
