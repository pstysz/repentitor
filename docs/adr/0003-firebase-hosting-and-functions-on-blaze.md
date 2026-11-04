# 0003. Firebase Hosting and Functions on Blaze

## Status
Accepted

Date: 2026-11-04

## Context
Scheduled functions, Firestore triggers and blocking Auth functions need the Blaze plan.
Server code is required for the Claude API proxy, the lesson pipeline and reminders.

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
The cost guards of ADR 0012 cap the spend that the billing account allows.

## Consequences
- Positive: one console, one secret store and one deploy path.
- Positive: triggers and blocking functions are available.
- Negative: an attached billing account can incur cost without guards.
- Negative: Cloud Scheduler gives 3 free jobs per billing account, then 0.10 USD per job a month.
- Negative: paused jobs count toward that total.
- Positive: the Firestore free quota is 1 GiB stored, 50,000 reads, 20,000 writes and 20,000 deletes a day.
- Positive: the same quota allows 10 GiB of egress a month.

Sources: https://cloud.google.com/scheduler/pricing and https://firebase.google.com/docs/firestore/quotas
