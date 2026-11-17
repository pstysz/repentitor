# 0013. Platform: Firebase on Blaze

## Status
Accepted

Date: 2026-11-17

## Context
This ADR supersedes [ADR 0003](0003-firebase-hosting-and-functions-on-blaze.md).
The decision stays the same. This record weighs it against the alternatives.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices) and [Project limits](../parameters.md#project-limits) of the parameter table.

Drivers:
- Training works offline, per the [non-functional requirements](../architecture.md#non-functional-requirements). Progress writes queue and sync on reconnect.
- Learners train on several devices, per the [context of ADR 0007](0007-data-model.md#context).
- The legacy data is document-shaped, with collection and document paths, per the [legacy data model](../legacy-app.md#data-model-artifact-db).
- Sign-in uses Google accounts only, per [ADR 0006](0006-auth-open-signup-and-admin.md#decision).
- Firestore data stays in the EU, per [ADR 0002](0002-firestore-location.md#context) and [ADR 0011](0011-privacy-and-data-rights.md#data-locations-and-processors).
- One operator runs the service, with no on-call.
- Server code runs the Claude API proxy, the lesson pipeline and reminders.

Blaze needs on Firebase:
- Deploying any Cloud Function needs Blaze. This covers scheduled functions, Firestore triggers and blocking Auth functions.
- Blocking functions also need Firebase Authentication with Identity Platform.
- The Firebase pricing page lists Secret Manager and outbound networking of Cloud Functions as not applicable on Spark.
- Blaze gives access to paid Google Cloud products such as Pub/Sub, which carries the budget notifications of ADR 0008.
- Firestore scheduled backups need Blaze. The recovery point of the [bounds of ADR 0007](0007-data-model.md#bounds) relies on daily backups.

Under every option, Anthropic stores the text sent to the model in the US, per [ADR 0011](0011-privacy-and-data-rights.md#text-sent-to-the-model).

## Options

### Option 1: Firebase on Blaze
- Cost: pay as you go above the free quotas, with a billing account attached.
- Gain: the Firestore SDK has an offline cache. Web persistence is off by default and works in Chrome, Safari and Firefox. Writes queue until the network returns.
- Gain: Google sign-in, Firestore in an EU region, scheduled functions, Firestore triggers and blocking functions in one console.
- Gain: managed services, so no servers to patch.
- Loss: budget alerts do not cap usage or charges. Firebase recommends per-service spend caps, for example for Cloud Functions.
- Loss: Firebase Authentication runs in the US, per the Firebase privacy page.

### Option 2: Supabase
- Cost: managed Postgres, Auth and Edge Functions, a schema migration of the document-shaped data, and a Pro Plan for a spend cap.
- Gain: Google sign-in. Auth keeps its tables in the project's Postgres database, and EU regions are offered.
- Gain: managed services, so no database server to run.
- Gain: Supabase Cron runs SQL, database functions or HTTP calls to Edge Functions. Database Webhooks call an Edge Function on table events.
- Gain: the Pro Plan spend cap stops usage items such as egress, Edge Function invocations and Monthly Active Users at the quota. The Free Plan is never charged.
- Loss: offline sync comes through PowerSync, a partner integration.
- Loss: Edge Functions run in the region closest to the caller unless each call pins a region.
- Loss: the spend cap leaves out compute and point-in-time recovery.

### Option 3: A Cloudflare stack
- Cost: Workers, D1 or Durable Objects, and a separate auth provider for sign-in. The Workers Paid plan has a minimum charge per account.
- Gain: Cron Triggers run Workers on a schedule. A D1 database created in the `eu` jurisdiction runs and stores data in the EU.
- Gain: a Workers spending limit blocks new invocations at a threshold.
- Gain: managed services, so no servers to patch.
- Loss: offline sync, the data model and any reaction to data changes are own code.
- Loss: the spending limit is not an exact maximum bill. It does not cover Durable Objects, Workers KV, R2 and other products.
- Loss: a separate vendor holds the accounts.

### Option 4: One VPS in the EU
- Cost: a fixed monthly price, a self-run database, an own API and an own Google OAuth flow.
- Gain: the database and the server stay in the EU.
- Gain: cron and database triggers are standard tools.
- Gain: spend depends on the host plan, with no per-operation billing for the database.
- Loss: offline sync is own code.
- Loss: the operator patches the system, runs backups, renews certificates and restores after outages, with no on-call.

### Option 5: Firebase Spark plus Cloudflare Workers for server code
- Cost: a second platform to run and pay for.
- Gain: Spark needs no payment information, so the Firebase side has no billing account.
- Gain: the Workers spending limit blocks new invocations at a threshold.
- Gain: the Firestore offline cache, Google sign-in and the Firestore location of [ADR 0002](0002-firestore-location.md#decision) stay.
- Loss: Spark deploys no functions, so no Firestore triggers and no blocking functions. Schedules move to Cron Triggers.
- Loss: Firestore scheduled backups need Blaze. The daily backups that the [bounds of ADR 0007](0007-data-model.md#bounds) rely on are not available.
- Loss: the Workers spending limit is not an exact maximum bill.
- Loss: two secret stores and two deploy paths.

## Decision
Use option 1.
Firebase Hosting, Firestore, Firebase Authentication with Identity Platform and Cloud Functions 2nd gen run on the Blaze plan.
Firestore and the functions use the location of [ADR 0002](0002-firestore-location.md#decision).
The cost guards of [ADR 0008](0008-claude-api-cost-guards.md#decision) cap the model spend and switch the service state at the thresholds of the Google Cloud budget.
Option 1 gives a client offline cache, a document model, Google sign-in, an EU database location and no servers to run.
Its two trade-offs are handled elsewhere. The uncapped bill has the guards of ADR 0008, and Firestore stays billed in `hardStop`. Auth data outside the EU is recorded in ADR 0011.
Options 2 to 4 move offline sync to a third party or to own code.
Option 5 loses Firestore triggers and adds a second platform.

## Consequences
- Positive: one console, one secret store and one deploy path.
- Positive: the offline cache, triggers, schedules and blocking functions come with the platform.
- Negative: Firestore bills per operation, and budget alerts do not cap charges.
- Negative: detaching billing caps the bill but risks deleted resources, per option 4 of [ADR 0008](0008-claude-api-cost-guards.md#options). ADR 0008 sets the budget handler and the service state instead, and billing stays attached.
- Negative: account data in Firebase Authentication leaves the EU. [ADR 0011](0011-privacy-and-data-rights.md#data-locations-and-processors) records it and the privacy policy states it.
- Negative: Cloud Scheduler gives 3 free jobs per billing account, then 0.10 USD per job per 31 days. The current values are in the Cloud Scheduler jobs row of [Prices](../parameters.md#prices).
- Negative: paused jobs count toward that total. So do the jobs of a scratch project on the same billing account.
- Negative: each scheduled function is one job. The plan needs four: sync, reminders, the daily platform sum and the daily retry of `limited` reports.
  The current count is in the Scheduled jobs row of [Project limits](../parameters.md#project-limits).
  The sync schedule is in [ADR 0005](0005-lesson-pipeline-code-and-claude-api.md#decision).
  The fourth job costs about 0.10 USD a month.

## Sources
- https://firebase.google.com/docs/functions/get-started (deploying functions needs Blaze)
- https://firebase.google.com/docs/auth/extend-with-blocking-functions (blocking functions need Identity Platform)
- https://firebase.google.com/pricing (Secret Manager and functions outbound networking not applicable on Spark)
- https://firebase.google.com/docs/projects/billing/firebase-pricing-plans (Spark needs no payment information, Blaze gives Pub/Sub, budget alerts do not cap charges, per-service spend caps)
- https://firebase.google.com/docs/firestore/backups (scheduled backups need Blaze)
- https://firebase.google.com/docs/firestore/manage-data/enable-offline (offline persistence, web browsers, off by default on web, queued writes)
- https://firebase.google.com/support/privacy (Firebase Authentication runs in the US)
- https://cloud.google.com/scheduler/pricing (price per job per 31 days, 3 free jobs per billing account, paused jobs count)
- https://supabase.com/docs/guides/auth/social-login/auth-google (Google sign-in)
- https://supabase.com/docs/guides/auth/architecture (Auth tables in the project database)
- https://supabase.com/docs/guides/platform/regions (EU regions)
- https://supabase.com/docs/guides/cron (Supabase Cron on `pg_cron`)
- https://supabase.com/docs/guides/database/webhooks (Database Webhooks call Edge Functions)
- https://supabase.com/docs/guides/functions/regional-invocation (Edge Functions run closest to the caller by default)
- https://supabase.com/docs/guides/platform/cost-control (Pro Plan spend cap and the items it covers, Free Plan never charged)
- https://supabase.com/partners/integrations/powersync (offline sync through PowerSync, a partner integration)
- https://developers.cloudflare.com/workers/configuration/cron-triggers/ (Cron Triggers)
- https://developers.cloudflare.com/d1/configuration/data-location/ (`eu` jurisdiction of D1)
- https://developers.cloudflare.com/workers/platform/pricing/ (Workers Paid minimum charge)
- https://developers.cloudflare.com/workers/platform/spend-management/ (Workers spending limit, scope and precision)
