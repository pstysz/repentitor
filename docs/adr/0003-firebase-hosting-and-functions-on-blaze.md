# 0003. Firebase Hosting and Functions on Blaze

## Status
Superseded by [0013](0013-platform-firebase-on-blaze.md)

Date: 2026-11-05

## Context
Scheduled functions, Firestore triggers and blocking Auth functions need the Blaze plan.
Server code is required for the Claude API proxy, the lesson pipeline and reminders.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices) and [Project limits](../parameters.md#project-limits) of the parameter table.

## Options

### Option 1: Blaze with Firebase only
- Cost: pay as you go, with the free quotas of each product.
- Gain: one console, one secret store and Firestore triggers.
- Loss: a billing account is attached.

### Option 2: Spark plus Cloudflare Workers for server code
- Cost: a second platform to run and pay for.
- Gain: no billing account on Firebase.
- Loss: no Firestore triggers, two secret stores and two deploy paths.

## Decision
Use Blaze with Firebase Hosting, Firestore, Auth and Cloud Functions.
The cost guards of ADR 0008 cap the spend that the billing account allows.

## Consequences
- Positive: one console, one secret store and one deploy path.
- Positive: triggers and blocking functions are available.
- Negative: an attached billing account can incur cost without guards.
- Negative: Cloud Scheduler gives 3 free jobs per billing account, then 0.10 USD per job per 31 days.
- Negative: paused jobs count toward that total. So do the jobs of a scratch project on the same billing account.
- Negative: each scheduled function is one job. The plan needs four: sync, reminders, the daily platform sum and the daily retry of `limited` reports.
  The sync schedule is in [ADR 0005](0005-lesson-pipeline-code-and-claude-api.md#decision).
  The fourth job costs about 0.10 USD a month.

Sources: https://cloud.google.com/scheduler/pricing
