# Parameters

This table holds the current values of prices, limits, model ids, versions and measured sizes.
A number in an ADR is a snapshot of its `Date:` line or of the amendment that adds it.
When the two differ, the value here is current.
"As of" is the date a value was last fetched or measured.
"Decided in" names the ADRs that rely on the value.
"Change by" follows the [lifecycle of ADR 0001](adr/0001-record-architecture-decisions.md#lifecycle).
A `table edit` row changes here without an ADR.
A `new ADR` row changes only through an ADR that supersedes the deciding one.
Exact package versions are in [`package.json`](../package.json) and in the `package.json` of each workspace.

## Prices

List prices in USD.

| Parameter | Value | As of | Source | Decided in | Change by |
|---|---|---|---|---|---|
| Cloud Functions 2nd gen, Tier 1 compute | 0.000024 USD per vCPU-second and 0.0000025 USD per GiB-second | 2026-11-05 | https://cloud.google.com/run/pricing | [0002](adr/0002-firestore-location.md) | table edit |
| Cloud Functions 2nd gen, Tier 2 compute | 0.0000336 USD per vCPU-second and 0.0000035 USD per GiB-second | 2026-11-05 | https://cloud.google.com/run/pricing | [0002](adr/0002-firestore-location.md) | table edit |
| Firestore `eur3` operations | about 1.8 times the single-region price | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0002](adr/0002-firestore-location.md) | table edit |
| Firestore free quota, operations | 50,000 reads, 20,000 writes and 20,000 deletes a day, for one database per project | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0002](adr/0002-firestore-location.md), [0007](adr/0007-data-model.md) | table edit |
| Firestore free quota, storage and egress | 1 GiB stored and 10 GiB of internet egress a month | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore reads, `europe-west4` | 0.034 USD per 100,000 | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore writes, `europe-west4` | 0.102 USD per 100,000 | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore query billing | every returned document, and at least one read per query | 2026-11-05 | https://firebase.google.com/docs/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore internet egress beyond the free quota | 0.12 USD per GiB | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore stored data | 0.17 USD per GiB a month | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore PITR data | 0.17 USD per GiB a month, no free usage | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore backup data | 0.035 USD per GiB a month, no free usage | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore restore | 0.23 USD per GiB, no free usage | 2026-11-05 | https://cloud.google.com/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Cloud Scheduler jobs | 3 free jobs per billing account, then 0.10 USD per job per 31 days. Paused jobs and jobs of other projects on the account count. | 2026-11-05 | https://cloud.google.com/scheduler/pricing | [0013](adr/0013-platform-firebase-on-blaze.md) | table edit |
| Identity Platform, tier 1 providers | free up to 50,000 monthly active users | 2026-11-05 | https://cloud.google.com/identity-platform/pricing | [0006](adr/0006-auth-open-signup-and-admin.md) | table edit |
| Claude Haiku 5.5 | 0.10 USD per million input tokens and 0.50 USD per million output tokens, for prompts up to 100,000 tokens. Longer prompts pay higher prices. | 2026-11-05 | https://platform.claude.com/docs/en/about-claude/pricing | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Claude Sonnet 5.5 | 2 USD per million input tokens and 10 USD per million output tokens | 2026-11-05 | https://platform.claude.com/docs/en/about-claude/pricing | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Claude Opus 5.5 | 4 USD per million input tokens and 20 USD per million output tokens | 2026-11-05 | https://platform.claude.com/docs/en/about-claude/pricing | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Claude Haiku 5.5, prompt caching | 0.125 USD per million tokens for a 5-minute cache write, 0.20 USD for a 1-hour cache write and 0.01 USD for a cache read, for prompts up to 100,000 tokens | 2026-11-18 | https://platform.claude.com/docs/en/about-claude/pricing | [Pipeline spike](specs/pipeline-spike.md#spend-ceiling) | table edit |
| Claude Sonnet 5.5, prompt caching | 2.50 USD per million tokens for a 5-minute cache write, 4 USD for a 1-hour cache write and 0.10 USD for a cache read | 2026-11-18 | https://platform.claude.com/docs/en/about-claude/pricing | [Pipeline spike](specs/pipeline-spike.md#spend-ceiling) | table edit |
| Claude Opus 5.5, prompt caching | 5 USD per million tokens for a 5-minute cache write, 8 USD for a 1-hour cache write and 0.20 USD for a cache read | 2026-11-18 | https://platform.claude.com/docs/en/about-claude/pricing | [Pipeline spike](specs/pipeline-spike.md#spend-ceiling) | table edit |
| Claude Batch API | 50% of the input and output prices. The cache prices stack with the discount. | 2026-11-18 | https://platform.claude.com/docs/en/about-claude/pricing | [Pipeline spike](specs/pipeline-spike.md#spend-ceiling), [0015](adr/0015-batch-api-for-unattended-syncs.md) | table edit |
| reCAPTCHA free assessments | 10,000 a month per organization, across all accounts and sites | 2026-11-05 | https://cloud.google.com/recaptcha/pricing | [0010](adr/0010-app-check-and-consent.md) | table edit |
| reCAPTCHA, 10,001 to 100,000 assessments | a flat 8 USD a month | 2026-11-05 | https://cloud.google.com/recaptcha/pricing | [0010](adr/0010-app-check-and-consent.md) | table edit |
| reCAPTCHA, above 100,000 assessments | 1 USD per 1,000 assessments | 2026-11-05 | https://cloud.google.com/recaptcha/pricing | [0010](adr/0010-app-check-and-consent.md) | table edit |
| reCAPTCHA v3 free quota | 1,000,000 calls a month per domain | 2026-11-05 | https://developers.google.com/recaptcha/docs/faq | [0010](adr/0010-app-check-and-consent.md) | table edit |
| Cloud Monitoring alerting | no sooner than 2027-09-01: 0.35 USD a month per metric reference and 0.50 USD per 1,000,000 points returned. User-defined log-based metrics are free up to 150 MiB a month per billing account | 2026-11-30 | https://cloud.google.com/stackdriver/pricing | [Automation stage spec](specs/automation.md#alerts) | table edit |
| Cloud Monitoring uptime checks | 1 million executions a month per project free, then 0.30 USD per 1,000 executions. Each regional execution counts | 2026-12-06 | https://cloud.google.com/stackdriver/pricing | [Platform stage spec](specs/platform.md#uptime-check) | table edit |
| Cloud Tasks operations | the first 1,000,000 billable operations a month per billing account are free | 2026-11-30 | https://cloud.google.com/tasks/pricing | [Automation stage spec](specs/automation.md#sync-queue) | table edit |
| Cloud KMS software key version | 0.06 USD a month per active key version, billed hourly at 0.000082192 USD | 2026-12-10 | https://cloud.google.com/kms/pricing | [0024](adr/0024-learner-grant-for-doc-reads.md) | table edit |
| Cloud KMS cryptographic operations | 0.03 USD per 10,000 operations | 2026-12-10 | https://cloud.google.com/kms/pricing | [0024](adr/0024-learner-grant-for-doc-reads.md) | table edit |

## Vendor limits

| Parameter | Value | As of | Source | Decided in | Change by |
|---|---|---|---|---|---|
| Brand verification review time | 2 to 3 business days for a manual review, a few minutes for the automated check | 2026-12-01 | https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification | [Public launch stage spec](specs/public-launch.md#consent-screen) | table edit |
| Message Batch result retention | 29 days after the batch is created | 2026-11-24 | https://platform.claude.com/docs/en/build-with-claude/batch-processing | [0015](adr/0015-batch-api-for-unattended-syncs.md) | table edit |
| Log match notification limits | at least 5 minutes between notifications and at most 20 notifications a day per log-based alerting policy | 2026-11-30 | https://docs.cloud.google.com/monitoring/quotas | [Automation stage spec](specs/automation.md#alerts) | table edit |
| Firestore SLA | at least 99.99% for a regional database and 99.999% for a multi-region | 2026-11-05 | https://cloud.google.com/firestore/sla | [0002](adr/0002-firestore-location.md) | table edit |
| Firestore document size | at most 1 MiB and 40,000 index entries | 2026-11-05 | https://firebase.google.com/docs/firestore/quotas | [0007](adr/0007-data-model.md) | table edit |
| Firestore listener with the persistent cache | a listener disconnected for over 30 minutes bills a full read again | 2026-11-05 | https://firebase.google.com/docs/firestore/pricing | [0007](adr/0007-data-model.md) | table edit |
| Firestore counter shard | one increment per second | 2026-11-05 | https://firebase.google.com/docs/firestore/solutions/counters | [0007](adr/0007-data-model.md) | table edit |
| Firestore PITR window | 7 days, one version per minute | 2026-11-05 | https://firebase.google.com/docs/firestore/pitr | [0007](adr/0007-data-model.md), [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| Firestore scheduled backup retention | at most 14 weeks | 2026-11-05 | https://firebase.google.com/docs/firestore/backups | [0007](adr/0007-data-model.md) | table edit |
| App Check token TTL range | 30 minutes to 7 days, default 1 hour | 2026-11-05 | https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider | [0010](adr/0010-app-check-and-consent.md) | table edit |
| Firebase ID token validity | up to 1 hour | 2026-11-05 | [0011](adr/0011-privacy-and-data-rights.md) | [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| Cloud Logging user-defined bucket retention | 1 to 3,650 days, default 30 days | 2026-11-05 | https://cloud.google.com/logging/quotas | [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| Cloud Logging `_Required` bucket retention | 400 days, not configurable | 2026-11-05 | https://cloud.google.com/logging/quotas | [0016](adr/0016-required-log-bucket-location.md) | table edit |
| Hosting preview channel expiry | default 7 days, at most 30 days | 2026-11-18 | https://firebase.google.com/docs/hosting/manage-hosting-resources | [Delivery stage spec](specs/delivery.md#pr-previews) | table edit |
| Anthropic API input and output retention | deleted within 30 days, longer when a Usage Policy check or the law requires it | 2026-11-05 | https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data | [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| Firebase Authentication account data retention | until deletion, then out of live and backup systems within 180 days | 2026-11-05 | https://firebase.google.com/support/privacy | [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| Firebase Authentication logged IP addresses | a few weeks | 2026-11-05 | https://firebase.google.com/support/privacy | [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| Performance Monitoring retention | 30 days for IP-linked events, 60 days for installation data | 2026-11-05 | https://firebase.google.com/support/privacy | [0010](adr/0010-app-check-and-consent.md), [0011](adr/0011-privacy-and-data-rights.md) | table edit |
| OAuth consent screen in testing status | at most 100 test users | 2026-11-06 | https://support.google.com/cloud/answer/15549945 | [0009](adr/0009-google-doc-access.md) | table edit |
| OAuth refresh tokens in testing mode | expire after 7 days | 2026-11-05 | https://developers.google.com/identity/protocols/oauth2#expiration | [0009](adr/0009-google-doc-access.md), [0024](adr/0024-learner-grant-for-doc-reads.md) | table edit |
| OAuth refresh tokens per Google account and OAuth client | 100. A new token past the limit invalidates the oldest | 2026-12-09 | https://developers.google.com/identity/protocols/oauth2#expiration | [0024](adr/0024-learner-grant-for-doc-reads.md) | table edit |

## Models and versions

| Parameter | Value | As of | Source | Decided in | Change by |
|---|---|---|---|---|---|
| Lesson pipeline model | Claude Sonnet 5.5. Error reports use the same model. | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Interactive call model, `hint` | Claude Haiku 5.5 | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Interactive call model, `check` | Claude Haiku 5.5 | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Interactive call model, `explain` | Claude Sonnet 5.5 | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md#amendments) | table edit |
| Interactive call model, `word` | Claude Haiku 5.5 | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Interactive call model, `sentences` | Claude Haiku 5.5 | 2026-12-16 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Interactive call model, `level` | Claude Sonnet 5.5 | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md#amendments) | table edit |
| Model allowlist | Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5 | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| FSRS model version | FSRS-7 | 2026-11-06 | https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md | [0014](adr/0014-repetition-algorithm.md) | new ADR |
| FSRS weights | the default weights of the model version | 2026-11-06 | https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md | [0014](adr/0014-repetition-algorithm.md) | new ADR |
| `ts-fsrs` major version | 6 | 2026-11-06 | [`packages/core/package.json`](../packages/core/package.json) | [0014](adr/0014-repetition-algorithm.md) | new ADR |
| Node major version | 24, the minimum of `ts-fsrs` 6, for the repository and the functions runtime | 2026-11-06 | [`package.json`](../package.json) | [0014](adr/0014-repetition-algorithm.md) | table edit |
| Node 24 in Cloud Run functions | GA until 2028-04-30 | 2026-11-06 | https://cloud.google.com/functions/docs/runtime-support | [0014](adr/0014-repetition-algorithm.md) | table edit |
| Firebase CLI that deploys `nodejs24` as GA | 15.35.0 or newer | 2026-11-06 | https://github.com/firebase/firebase-tools/blob/master/src/deploy/functions/runtimes/supported/types.ts | [0014](adr/0014-repetition-algorithm.md) | table edit |
| zod major version | 4 | 2026-11-17 | [`packages/core/package.json`](../packages/core/package.json) | [Stack](architecture.md#stack) | table edit |
| TypeScript major version | 7 | 2026-11-17 | [`package.json`](../package.json) | [Stack](architecture.md#stack) | table edit |
| vanilla-extract major version | 1 | 2026-11-23 | [`app/package.json`](../app/package.json) | [Stack](architecture.md#stack) | table edit |
| wouter major version | 3 | 2026-11-23 | [`app/package.json`](../app/package.json) | [Stack](architecture.md#stack) | table edit |
| Base UI major version | 1 | 2026-11-23 | [`app/package.json`](../app/package.json) | [Stack](architecture.md#stack) | table edit |
| intl-messageformat major version | 12 | 2026-11-23 | [`app/package.json`](../app/package.json) | [Stack](architecture.md#stack) | table edit |
| firebase-functions major version | 7 | 2026-11-23 | [`functions/package.json`](../functions/package.json) | [Stack](architecture.md#stack) | table edit |
| Playwright major version | 1 | 2026-11-23 | [`package.json`](../package.json) | [Stack](architecture.md#stack) | table edit |

## Measured sizes

Estimates of the deciding ADR. The reference learners are defined in the [bounds of ADR 0007](adr/0007-data-model.md#bounds) and the [capacity of ADR 0008](adr/0008-claude-api-cost-guards.md#capacity).

| Parameter | Value | As of | Source | Decided in | Change by |
|---|---|---|---|---|---|
| Lesson section with previous JSON | about 13k input and 10k output tokens, thinking included | 2026-11-19 | [Pipeline spike](specs/pipeline-spike.md#results) | [0005](adr/0005-lesson-pipeline-code-and-claude-api.md), [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Model cost of a lesson section | about 0.065 USD on Sonnet at effort `high` through the Batch API on a cold cache, for new sections with no previous JSON. A lesson section costs about 0.056 USD and a homework section about 0.075 USD. A single call of "Refresh" costs about 0.13 USD on a cold cache. That figure is derived from the 50% Batch price in [Prices](#prices), not measured. | 2026-11-30 | [Lesson pipeline](specs/lesson-pipeline.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Model cost of an interactive call | about 0.00035 USD, the mean of `hint`, `check`, `word` and `sentences` on their measured model and effort. `hint` costs about 0.00025 USD, `check` 0.00017 USD, `word` 0.00018 USD and `sentences` 0.00079 USD. The two rare calls cost per call: `explain` about 0.0049 USD and `level` about 0.019 USD. `level` was measured at seed size, about 8,600 input tokens: 5 synthetic lessons and their 5 homework of about the size of `seed/L01.json`. A lesson document is about 20 KB, so the `level` figure is a lower bound. | 2026-12-18 | [Claude integration](specs/claude-integration.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Model cost of an error report patch | about 0.010 USD on Sonnet at effort `low`, measured on seed-size lessons of about 2.4 KB. A lesson document is about 20 KB, so the figure is a lower bound. | 2026-12-09 | [Error reports](specs/error-reports.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Typical learner, model cost | about 0.10 USD a month of interactive calls, 10 a day at the model cost of an interactive call, and 8 new or changed sections a month on Sonnet through the Batch API on a cold cache, about 0.52 USD. About 0.62 USD a month in total. Explanations and level suggestions are rare and stay outside it, per [Budget arithmetic](specs/data.md#budget-arithmetic) and [Explain](specs/claude-integration.md#explain). | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements), [Lesson pipeline](specs/lesson-pipeline.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Active learner | 2 app starts, 100 cards and 10 model calls a day | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md), [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| One-year learner | 100 lessons, 200 own words in 12 pages and 250 training days | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Lesson document | about 20 KB | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Progress document | about 19.8 KB for 45 entries, about 440 bytes an entry | 2026-11-16 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Progress documents a session touches | about 15 | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Delta start | about 24 documents and 0.32 MB | 2026-11-16 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Reads of an active learner | about 106 a day, functions included | 2026-12-01 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Egress of an active learner | about 19 MiB a month | 2026-11-16 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Writes of an active learner | about 265 a day, 100 of them review log records | 2026-11-06 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md), [0014](adr/0014-repetition-algorithm.md) | table edit |
| Storage of a one-year learner | about 7.8 MiB, 3.2 MiB of it review log | 2026-11-16 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md), [0014](adr/0014-repetition-algorithm.md) | table edit |
| Own word with its explanation | about 2.5 KB | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| App Check assessments of a learner | about 2 a day | 2026-11-05 | [0010](adr/0010-app-check-and-consent.md) | [0010](adr/0010-app-check-and-consent.md) | table edit |

## Project limits

| Parameter | Value | As of | Source | Decided in | Change by |
|---|---|---|---|---|---|
| Per-learner model requests | 200 a day | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Per-learner model cost | 4 USD a month | 2026-11-20 | [0008](adr/0008-claude-api-cost-guards.md#amendments) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Burst limit | 10 model requests per learner per minute | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Week-one cap | 1 USD of interactive calls in the first 7 days | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Global model limit | 50 USD a month, the spend limit in the Anthropic console | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Global model alerts | at 25 and 50 USD | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Admin reserve | 10 USD of the global limit | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Learner share | 40 USD a month | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Registration close | 80% of the learner share, 32 USD | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| New accounts | at most 5 a day | 2026-11-20 | [0008](adr/0008-claude-api-cost-guards.md#amendments) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| First import size | the 20 most recent sections | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0005](adr/0005-lesson-pipeline-code-and-claude-api.md), [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| First import pool | 5 USD a day, shared by all first imports | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Pending batch lifetime | 25 hours: the 24-hour expiry of a batch request plus 1 hour | 2026-11-24 | [0015](adr/0015-batch-api-for-unattended-syncs.md) | [0015](adr/0015-batch-api-for-unattended-syncs.md) | table edit |
| Lesson pipeline effort | `high` | 2026-11-19 | [Pipeline spike](specs/pipeline-spike.md#results) | [Lesson pipeline](specs/lesson-pipeline.md#requests) | table edit |
| Model call timeout | 5 minutes | 2026-11-26 | [Lesson pipeline](specs/lesson-pipeline.md#single-calls) | [Claude integration](specs/claude-integration.md#cost-guard) | table edit |
| Lesson pipeline `max_tokens` | 32,000 tokens. The largest measured output is 19,731 tokens, thinking included. | 2026-11-30 | [Lesson pipeline](specs/lesson-pipeline.md#measurements) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Interactive effort and `max_tokens`, `report` | effort `low` and 1,000 tokens. The largest measured output is 280 tokens, thinking included. | 2026-12-09 | [Error reports](specs/error-reports.md#measurements) | [Error reports](specs/error-reports.md#measurements) | table edit |
| Interactive effort and `max_tokens`, `hint` | effort `medium` and 1,000 tokens. The largest measured output is 491 tokens, thinking included. | 2026-12-18 | [Claude integration](specs/claude-integration.md#measurements) | [Claude integration](specs/claude-integration.md#measurements) | table edit |
| Interactive effort and `max_tokens`, `check` | effort `low` and 1,000 tokens. The largest measured output is 142 tokens, thinking included. | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [Claude integration](specs/claude-integration.md#measurements) | table edit |
| Interactive effort and `max_tokens`, `explain` | effort `low` and 1,000 tokens. The largest measured output is 304 tokens, thinking included. | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [Claude integration](specs/claude-integration.md#measurements) | table edit |
| Interactive effort and `max_tokens`, `word` | effort `medium` and 1,000 tokens. The largest measured output is 235 tokens, thinking included. | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [Claude integration](specs/claude-integration.md#measurements) | table edit |
| Interactive effort and `max_tokens`, `sentences` | effort `low` and 5,000 tokens. The largest measured output is 2,369 tokens, thinking included. | 2026-12-16 | [Claude integration](specs/claude-integration.md#measurements) | [Claude integration](specs/claude-integration.md#measurements) | table edit |
| Interactive effort and `max_tokens`, `level` | effort `low` and 1,000 tokens. The largest measured output is 194 tokens, thinking included. | 2026-12-07 | [Claude integration](specs/claude-integration.md#measurements) | [Claude integration](specs/claude-integration.md#measurements) | table edit |
| Level suggestion input | the 5 most recent lessons of the learner, with their homework | 2026-11-24 | [Claude integration](specs/claude-integration.md#level-suggestion) | [Claude integration](specs/claude-integration.md#level-suggestion) | table edit |
| Open reports per learner | at most 30 | 2026-12-22 | [0008](adr/0008-claude-api-cost-guards.md#amendments) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Report snapshot cap | 4,000 UTF-16 units of serialized JSON. A larger `snapshot` is sent as `null` | 2026-11-30 | [Error reports](specs/error-reports.md#request) | [Error reports](specs/error-reports.md#request) | table edit |
| Patch entry cap | at most 5 replaced entries per report patch | 2026-11-30 | [Error reports](specs/error-reports.md#output-and-apply) | [Error reports](specs/error-reports.md#output-and-apply) | table edit |
| Report failure limit | 1 paid failed patch run, then `rejected`. A call that fails without a response does not count | 2026-12-22 | [Error reports](specs/error-reports.md#report-patch) | [Error reports](specs/error-reports.md#report-patch) | table edit |
| Report retry time | daily at 04:00 UTC | 2026-11-30 | [Error reports](specs/error-reports.md#daily-retry) | [Error reports](specs/error-reports.md#daily-retry) | table edit |
| Report issues per day | at most 10 new issues per UTC day. A link to an existing issue does not count | 2026-12-21 | [Automatic issue](specs/platform.md#automatic-issue) | [Automatic issue](specs/platform.md#automatic-issue) | table edit |
| Report issue link window | 3 days after an issue closed as completed | 2026-12-21 | [Automatic issue](specs/platform.md#automatic-issue) | [Automatic issue](specs/platform.md#automatic-issue) | table edit |
| Report list length | the 40 newest reports | 2026-11-30 | [Error reports](specs/error-reports.md#report-list) | [Error reports](specs/error-reports.md#report-list) | table edit |
| Report text caps | in UTF-16 units. A character outside the Basic Multilingual Plane counts as 2. `key` 64, `lessonId` 16, `pageId` 16, `kind` 16, `targetId` 32, `reason` 32, `comment` 1000, `userAnswer` 500, `verdict` 8 | 2026-11-27 | [Report counters](specs/data.md#report-counters) | [Report counters](specs/data.md#report-counters) | table edit |
| Push ids per account | at most 20 | 2026-12-16 | [Fields per document](specs/data.md#fields-per-document) | [Fields per document](specs/data.md#fields-per-document) | table edit |
| Push id length | at most 32 UTF-16 units. An FCM installation id has 22 characters | 2026-12-16 | [Fields per document](specs/data.md#fields-per-document) | [Fields per document](specs/data.md#fields-per-document) | table edit |
| Native language tag length | at most 35 UTF-16 units. The longest tag the app offers has 7 characters | 2026-12-17 | [Fields per document](specs/data.md#fields-per-document) | [Fields per document](specs/data.md#fields-per-document) | table edit |
| Interests per learner | at most 20 | 2026-12-17 | [Fields per document](specs/data.md#fields-per-document) | [Fields per document](specs/data.md#fields-per-document) | table edit |
| Interest length | at most 50 UTF-16 units | 2026-12-17 | [Fields per document](specs/data.md#fields-per-document) | [Fields per document](specs/data.md#fields-per-document) | table edit |
| Google Cloud budget | 20 USD a month. `maintenance` at 80% and `hardStop` at 100%. | 2026-11-05 | [0008](adr/0008-claude-api-cost-guards.md) | [0013](adr/0013-platform-firebase-on-blaze.md), [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| Sync check schedule | every 6 hours | 2026-11-05 | [0005](adr/0005-lesson-pipeline-code-and-claude-api.md) | [0005](adr/0005-lesson-pipeline-code-and-claude-api.md) | table edit |
| Scheduled jobs | 4: sync, reminders, the daily platform sum and the daily retry of reports | 2026-11-05 | [0013](adr/0013-platform-firebase-on-blaze.md) | [0013](adr/0013-platform-firebase-on-blaze.md), [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| `syncSource` limits | timeout 1,800 s, the maximum of a task queue function. At most 10 instances with 1 run each, so 100 sources finish within one check while a few batches poll | 2026-11-30 | [Automation stage spec](specs/automation.md#sync-queue) | [Automation stage spec](specs/automation.md#sync-queue) | table edit |
| Sync queue | at most 10 runs at a time, 1 attempt per task | 2026-11-30 | [Automation stage spec](specs/automation.md#sync-queue) | [Automation stage spec](specs/automation.md#sync-queue) | table edit |
| `syncSchedule` limits | timeout 60 s, at most 1 instance | 2026-11-30 | [Automation stage spec](specs/automation.md#sync-queue) | [Automation stage spec](specs/automation.md#sync-queue) | table edit |
| `refreshSync` limits | timeout 10 s, at most 2 instances | 2026-11-30 | [Automation stage spec](specs/automation.md#refresh) | [Automation stage spec](specs/automation.md#refresh) | table edit |
| Refresh rate limit | 20 calls per account per hour in each instance | 2026-12-29 | [Automation stage spec](specs/automation.md#refresh) | [Automation stage spec](specs/automation.md#refresh) | table edit |
| Sync run deadline | 60 s before the `syncSource` timeout | 2026-11-30 | [Automation stage spec](specs/automation.md#sync-run) | [Automation stage spec](specs/automation.md#sync-run) | table edit |
| Short section threshold | a changed section under 300 characters waits, as in the legacy sync job | 2026-11-30 | [Automation stage spec](specs/automation.md#short-sections) | [Lesson split](specs/core-logic.md#lesson-split) | table edit |
| Sync failure limit | 3 failed runs in a row | 2026-11-30 | [Sync runs](architecture.md#sync-runs) | [Automation stage spec](specs/automation.md#run-failures) | table edit |
| Paused source hold | 24 hours. Then the next scheduled check runs the source once | 2026-12-16 | [Lesson write](specs/automation.md#lesson-write) | [0023](adr/0023-several-sources-per-account.md) | table edit |
| Sources per account | at most 5 | 2026-12-08 | [0023](adr/0023-several-sources-per-account.md) | [0023](adr/0023-several-sources-per-account.md) | table edit |
| Function error notification period | at most one email an hour, within the 20 notifications a day of a log match policy | 2026-11-30 | [Automation stage spec](specs/automation.md#alerts) | [Automation stage spec](specs/automation.md#alerts) | table edit |
| Sync failures alert threshold | 5 failed runs within 6 hours. One source fails at most once per scheduled check. So 5 failed scheduled runs point at a cause shared by several sources, such as the Docs API, the `doc-sync` account or the grants of the learners. Failed "Refresh" and link runs count too | 2026-12-08 | [Automation stage spec](specs/automation.md#alerts) | [Automation stage spec](specs/automation.md#alerts) | table edit |
| Model failures alert threshold | 3 failed model calls within 1 hour. A single failure is expected and keeps its section or call open | 2026-11-30 | [Automation stage spec](specs/automation.md#alerts) | [Automation stage spec](specs/automation.md#alerts) | table edit |
| Inactive learner pause | no scheduled sync for an account without an ID token refresh in the last 7 days | 2026-12-06 | [Pipeline spike](specs/pipeline-spike.md#results) | [Platform stage spec](specs/platform.md#inactive-learners) | table edit |
| Lesson regeneration size | at most 10 lessons per mark | 2026-12-06 | [Platform stage spec](specs/platform.md#lesson-regeneration) | [Platform stage spec](specs/platform.md#lesson-regeneration) | table edit |
| Health counter retention | 30 days of hourly counters | 2026-12-06 | [Platform stage spec](specs/platform.md#health-tab) | [Platform stage spec](specs/platform.md#health-tab) | table edit |
| Uptime check period | every 5 minutes | 2026-12-06 | [Platform stage spec](specs/platform.md#uptime-check) | [Platform stage spec](specs/platform.md#uptime-check) | table edit |
| Uptime alert condition | 2 of 3 regions fail for 10 minutes | 2026-12-10 | [Platform stage spec](specs/platform.md#uptime-check) | [Platform stage spec](specs/platform.md#uptime-check) | table edit |
| Word page | at most 200 words of one month | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Platform totals cutoff | answers synced after 7 days stay out of the daily sum | 2026-11-05 | [0007](adr/0007-data-model.md) | [0007](adr/0007-data-model.md) | table edit |
| Daily sum day cap | each telemetry counter of one learner day counts at most 2,000 | 2026-12-10 | [Platform stage spec](specs/platform.md#daily-sum) | [Platform stage spec](specs/platform.md#daily-sum) | table edit |
| `dailySum` limits | timeout 300 s, at most 1 instance | 2026-12-10 | [Platform stage spec](specs/platform.md#daily-sum) | [Platform stage spec](specs/platform.md#daily-sum) | table edit |
| `budgetHandler` limits | timeout 60 s, at most 1 instance | 2026-12-15 | [Platform stage spec](specs/platform.md#budget-handler) | [Platform stage spec](specs/platform.md#budget-handler) | table edit |
| `deleteAccount` limits | timeout 60 s, at most 2 instances | 2026-12-15 | [Platform stage spec](specs/platform.md#account-deletion) | [Platform stage spec](specs/platform.md#account-deletion) | table edit |
| Account deletion rate limit | 3 calls per account per hour in each instance | 2026-12-29 | [Platform stage spec](specs/platform.md#account-deletion) | [Platform stage spec](specs/platform.md#account-deletion) | table edit |
| `deletionPass` limits | timeout 60 s, at most 1 instance, 3 attempts per task | 2026-12-15 | [Platform stage spec](specs/platform.md#account-deletion) | [Platform stage spec](specs/platform.md#account-deletion) | table edit |
| `deletionSafetyNet` limits | timeout 60 s, at most 1 instance | 2026-12-15 | [Platform stage spec](specs/platform.md#account-deletion) | [Platform stage spec](specs/platform.md#account-deletion) | table edit |
| Firestore scheduled backups | daily, each kept 30 days | 2026-11-05 | [0011](adr/0011-privacy-and-data-rights.md) | [0007](adr/0007-data-model.md), [0011](adr/0011-privacy-and-data-rights.md) | new ADR |
| Cloud Logging EU bucket retention | 30 days | 2026-11-05 | [0011](adr/0011-privacy-and-data-rights.md) | [0011](adr/0011-privacy-and-data-rights.md) | new ADR |
| App Check token TTL | 1 hour | 2026-11-05 | [0010](adr/0010-app-check-and-consent.md) | [0010](adr/0010-app-check-and-consent.md) | new ADR |
| Minimum age | 16 | 2026-11-05 | [0011](adr/0011-privacy-and-data-rights.md) | [0011](adr/0011-privacy-and-data-rights.md) | new ADR |
| Cost exit tolerance | 1% or 0.01 USD, whichever is larger | 2026-12-02 | [Public launch stage spec](specs/public-launch.md#day-comparison) | [Public launch stage spec](specs/public-launch.md#day-comparison) | table edit |
| Monthly cost check tolerance | 5% | 2026-12-02 | [Public launch stage spec](specs/public-launch.md#monthly-check) | [Public launch stage spec](specs/public-launch.md#monthly-check) | table edit |
| Recent sign-in for self-service deletion | within the last 5 minutes | 2026-11-05 | [0011](adr/0011-privacy-and-data-rights.md) | [0011](adr/0011-privacy-and-data-rights.md) | new ADR |
| Second deletion pass | one hour after the first | 2026-11-05 | [0011](adr/0011-privacy-and-data-rights.md) | [0011](adr/0011-privacy-and-data-rights.md) | new ADR |
| PR preview expiry | 7 days | 2026-11-18 | [Delivery stage spec](specs/delivery.md#pr-previews) | [Delivery stage spec](specs/delivery.md#pr-previews) | table edit |
| `beforeUserCreated` limits | timeout 7 s, at most 2 instances | 2026-11-19 | [App MVP stage spec](specs/app-mvp.md#sign-in-and-registration) | [App MVP stage spec](specs/app-mvp.md#sign-in-and-registration) | table edit |
| Sign-in limits in a Home Screen app | start limit 3 s, close grace 8 s, App Check warm-up cap 5 s | 2026-12-14 | [App MVP stage spec](specs/app-mvp.md#sign-in-and-registration) | [App MVP stage spec](specs/app-mvp.md#sign-in-and-registration) | table edit |
| `clientError` limits | timeout 10 s, at most 2 instances | 2026-11-19 | [App MVP stage spec](specs/app-mvp.md#client-errors-and-performance) | [App MVP stage spec](specs/app-mvp.md#client-errors-and-performance) | table edit |
| Client error rate limit | 20 calls per account per hour in each instance | 2026-11-19 | [App MVP stage spec](specs/app-mvp.md#client-errors-and-performance) | [App MVP stage spec](specs/app-mvp.md#client-errors-and-performance) | table edit |
| Client errors per page load | at most 5 | 2026-11-19 | [App MVP stage spec](specs/app-mvp.md#client-errors-and-performance) | [App MVP stage spec](specs/app-mvp.md#client-errors-and-performance) | table edit |
| Reminder check | every 5 minutes. Reminder times step by 5 minutes | 2026-11-30 | [0019](adr/0019-reminder-schedule.md) | [0019](adr/0019-reminder-schedule.md) | table edit |
| Stale reminder | a next reminder time more than 1 hour old advances without a push | 2026-11-30 | [0019](adr/0019-reminder-schedule.md) | [0019](adr/0019-reminder-schedule.md) | table edit |
| `reminders` limits | timeout 60 s, at most 1 instance | 2026-11-30 | [App complete stage spec](specs/app-complete.md#reminder-function) | [App complete stage spec](specs/app-complete.md#reminder-function) | table edit |
| `exportData` limits | timeout 60 s, at most 2 instances | 2026-11-30 | [App complete stage spec](specs/app-complete.md#data-export) | [App complete stage spec](specs/app-complete.md#data-export) | table edit |
| `recordConsent` limits | timeout 10 s, at most 2 instances | 2026-12-07 | [Public launch stage spec](specs/public-launch.md#consent-callable) | [Public launch stage spec](specs/public-launch.md#consent-callable) | table edit |
| Admin callable limits | timeout 60 s, at most 2 instances each | 2026-12-10 | [Platform stage spec](specs/platform.md#admin-actions) | [Platform stage spec](specs/platform.md#admin-actions) | table edit |
| `linkDoc` limits | timeout 30 s, at most 2 instances | 2026-12-07 | [Claude integration](specs/claude-integration.md#doc-link) | [Claude integration](specs/claude-integration.md#doc-link) | table edit |
| Doc link rate limit | 20 calls per account per hour in each instance | 2026-12-29 | [Claude integration](specs/claude-integration.md#doc-link) | [Claude integration](specs/claude-integration.md#doc-link) | table edit |
| `storeGrant` limits | timeout 30 s, at most 2 instances | 2026-12-10 | [Claude integration](specs/claude-integration.md#doc-grant) | [Claude integration](specs/claude-integration.md#doc-grant) | table edit |
| Doc grant rate limit | 20 calls per account per hour in each instance | 2026-12-29 | [Claude integration](specs/claude-integration.md#doc-grant) | [Claude integration](specs/claude-integration.md#doc-grant) | table edit |
| `reportTrigger` limits | timeout 360 s, at most 2 instances | 2026-12-08 | [Error reports](specs/error-reports.md#report-patch) | [Error reports](specs/error-reports.md#report-patch) | table edit |
| `reportRetry` limits | timeout 60 s, at most 1 instance | 2026-12-08 | [Error reports](specs/error-reports.md#daily-retry) | [Error reports](specs/error-reports.md#daily-retry) | table edit |
| Report recheck step | at most 1 minute per production deploy | 2026-12-22 | [Production deploy](specs/delivery.md#production-deploy) | [Production deploy](specs/delivery.md#production-deploy) | table edit |
| Model callable limits | the Model call timeout. At most 2 instances each | 2026-12-01 | [Claude integration](specs/claude-integration.md#model-calls) | [Claude integration](specs/claude-integration.md#model-calls) | table edit |
| Export rate limit | 5 calls per account per hour in each instance | 2026-11-30 | [App complete stage spec](specs/app-complete.md#data-export) | [App complete stage spec](specs/app-complete.md#data-export) | table edit |
| Desired retention | 0.9 | 2026-11-06 | [0014](adr/0014-repetition-algorithm.md) | [0014](adr/0014-repetition-algorithm.md) | table edit |
| Hard-entry interval cap | at most 7 days | 2026-11-06 | [0014](adr/0014-repetition-algorithm.md) | [0014](adr/0014-repetition-algorithm.md) | table edit |
| Answers kept in the entry state | the last 8 | 2026-11-06 | [0014](adr/0014-repetition-algorithm.md) | [0014](adr/0014-repetition-algorithm.md) | table edit |
| Mastered threshold | a scheduled interval of at least 7 days | 2026-11-06 | [0014](adr/0014-repetition-algorithm.md) | [0014](adr/0014-repetition-algorithm.md) | table edit |

## Cost at scale

Monthly figures at 20, 75 and 100 learners, computed on 2026-11-17 from the rows above. The model row was recomputed on 2026-12-07.
The full starts row takes its inputs from the Data stage spec and its prices from the rows above.
Each row names its reference learner.
The model figures at 75 and 100 learners are uncapped demand. Learner calls stop at the learner share.

| Parameter | 20 learners | 75 learners | 100 learners | Source | Decided in | Change by |
|---|---|---|---|---|---|---|
| Firestore writes a day, active learner | 5,300 | 19,875 | 26,500 | [Prices](#prices), [Measured sizes](#measured-sizes) | [0007](adr/0007-data-model.md) | table edit |
| Firestore write overage a month, active learner | 0 | 0 | about 0.20 USD | [Prices](#prices), [Measured sizes](#measured-sizes) | [0007](adr/0007-data-model.md) | table edit |
| Stored data, one-year learner | about 156 MiB | about 585 MiB | about 780 MiB | [Prices](#prices), [Measured sizes](#measured-sizes) | [0007](adr/0007-data-model.md) | table edit |
| Backups a month, 30 daily, one-year learner | about 0.16 USD | about 0.60 USD | about 0.80 USD | [Prices](#prices), [Measured sizes](#measured-sizes) | [0007](adr/0007-data-model.md) | table edit |
| PITR a month, one-year learner | about 0.03 USD | about 0.10 USD | about 0.13 USD | [Prices](#prices), [Measured sizes](#measured-sizes) | [0007](adr/0007-data-model.md) | table edit |
| Firestore a month, active one-year learner | about 0.19 USD | about 0.70 USD | about 1.13 USD | [Prices](#prices), [Measured sizes](#measured-sizes) | [0007](adr/0007-data-model.md) | table edit |
| Full starts instead of delta starts, active one-year learner | 9,920 reads a day, egress within the free quota | 37,200 reads a day, about 0.87 USD of egress | 49,600 reads a day, about 1.57 USD of egress | [Budget arithmetic](specs/data.md#budget-arithmetic) for the inputs, [Prices](#prices) for the prices | [0007](adr/0007-data-model.md) | table edit |
| Model spend a month, typical learner | about 12 USD | about 47 USD of uncapped demand | about 62 USD of uncapped demand | [Prices](#prices), [Measured sizes](#measured-sizes) | [0008](adr/0008-claude-api-cost-guards.md) | table edit |
| reCAPTCHA assessments a month, learner with 2 a day | about 1,200 | about 4,600 | about 6,100 | [Prices](#prices), [Measured sizes](#measured-sizes) | [0010](adr/0010-app-check-and-consent.md) | table edit |

With delta starts, reads and egress stay inside the free quota at all three counts.
Compare the Firestore figures with the Google Cloud budget, and the model figures with the learner share and the registration close, in [Project limits](#project-limits).
