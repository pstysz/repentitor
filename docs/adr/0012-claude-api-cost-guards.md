# 0012. Claude API and cost guards

## Status
Accepted

Date: 2026-11-04

## Context
The operator pays for every model call and for the Google Cloud bill.
Sign-up is open, so abuse must not reach unbounded cost.
This ADR holds every project limit and budget number.
Google platform prices sit with the ADR that relies on them.
Prices per million input and output tokens are Haiku 5.5 at 0.10 and 0.50 USD up to 100K-token prompts.
Sonnet 5.5 costs 2 and 10 USD, and Opus 5.5 costs 4 and 20 USD.
A lesson section costs about 0.003 USD on Haiku, 0.05 on Sonnet and 0.10 on Opus.
An interactive call costs about 0.0004 USD on Haiku.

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
- Loss: sign-up must be self-service, so this is rejected.

### Option 4: Detach billing at 100%
- Cost: little.
- Gain: a hard cap.
- Loss: Google warns that resources may be irretrievably deleted, so this is rejected.

## Decision
Use option 2.

### Per-user and global limits
Per user, the limit is 200 model requests a day and 3 USD a month.
For the first 7 days the monthly limit is 1 USD.
The global limit is 50 USD a month, set as the hard limit in the Anthropic console.
Alerts fire at 25 and 50 USD.
10 USD of the global budget is reserved for the admin account, which has no per-user limits.

### Registration and imports
Registration closes at 80% of the global monthly budget and reopens next month unless the admin closed it.
At most 20 new accounts a day are allowed.
The first import takes the 20 most recent sections.
First imports run through a queue with a shared pool of 5 USD a day.
The first import counts toward monthly cost and not toward daily requests.
A drained pool defers imports to the next day with a message.
Multi-account abuse stays bounded by these guards.
Imports are capped at 5 USD a day, and each new account at 1 USD in its first week.

### Over a limit and Google Cloud
Over a limit, model features turn off, training continues and `translate` exercises leave the mix.
Google Cloud has a budget of 20 USD a month.
A Google Cloud budget sends a Pub/Sub message and a function reads it.
At 80% the function turns on maintenance mode.
Maintenance mode means functions reject new requests, sync and reminders pause and the app shows a banner.
At 100% the function applies the hard stop.
The hard stop means deny-all Firestore rules, paused schedules and functions that reject calls.
Billing stays attached.
One switch restores service.

### Models
The lesson pipeline defaults to Claude Sonnet 5.5 and interactive calls to Claude Haiku 5.5.
The allowlist is Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5.
The client never sends a model id.
A model outside the allowlist is rejected.
The admin changes the model per task class, and the change is logged in the audit log.

## Consequences
- Positive: spend is bounded at user, global and Google Cloud level.
- Positive: training keeps working when model features turn off.
- Negative: email budget alerts only notify, while the Pub/Sub trigger acts.
- Negative: billing data lags by hours, so the caps are approximate.
- Negative: honest learners may hit a limit.

Sources: https://platform.claude.com/docs/en/about-claude/pricing, https://cloud.google.com/billing/docs/how-to/disable-billing-with-notifications
