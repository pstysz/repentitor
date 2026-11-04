# 0012. Claude API and cost guards

## Status
Accepted

Date: 2026-11-04

## Context
The operator pays for every model call and for the Google Cloud bill.
Sign-up is open, so abuse must not reach unbounded cost.
This ADR is the only place that holds cost numbers.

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
10 USD is reserved for the admin account, which has no per-user limits.

### Registration and imports
Registration closes at 80% of the global monthly budget and reopens next month unless the admin closed it.
At most 20 new accounts a day are allowed.
First imports run through a queue with a shared pool of 5 USD a day.
The first import counts toward monthly cost and not toward daily requests.

### Over a limit and Google Cloud
Over a limit, model features turn off, training continues and `translate` exercises leave the mix.
Google Cloud has a budget of 20 USD a month.
At 80% the app enters maintenance mode.
At 100% a hard stop applies.
The hard stop means deny-all Firestore rules, paused schedules and functions that reject calls.
Billing stays attached.

### Models
The lesson pipeline defaults to Claude Sonnet 5.5 and interactive calls to Claude Haiku 5.5.
The allowlist is Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5.
The admin changes the model per task class, and the change is logged in the audit log.

## Consequences
- Positive: spend is bounded at user, global and Google Cloud level.
- Positive: training keeps working when model features turn off.
- Negative: budget alerts only notify, and billing data lags by hours, so the caps are approximate.
- Negative: honest learners may hit a limit.
- Prices per million input and output tokens are Haiku 5.5 at 0.10 and 0.50 USD up to 100K-token prompts.
- Prices for Sonnet 5.5 are 2 and 10 USD, and for Opus 5.5 are 4 and 20 USD.
- A lesson section costs about 0.003 USD on Haiku, 0.05 on Sonnet and 0.10 on Opus.
- An interactive call costs about 0.0004 USD on Haiku.

Sources: https://platform.claude.com/docs/en/about-claude/pricing, https://cloud.google.com/billing/docs/how-to/disable-billing-with-notifications
