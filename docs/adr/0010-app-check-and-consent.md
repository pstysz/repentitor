# 0010. App Check provider and consent

## Status
Accepted

Date: 2026-11-05

## Context
App Check guards Firestore and every function against calls from clients other than the app.
On the web it attests through reCAPTCHA Enterprise, reCAPTCHA v3 or a custom provider.
Firebase recommends reCAPTCHA Enterprise for new integrations.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices), [Vendor limits](../parameters.md#vendor-limits), [Measured sizes](../parameters.md#measured-sizes), [Project limits](../parameters.md#project-limits) and [Cost at scale](../parameters.md#cost-at-scale) of the parameter table.

### Device storage and consent
The EU ePrivacy rule covers any storing or reading of information on a device.
That includes cookies, IndexedDB and local storage.
It needs consent unless the storage is strictly necessary for a service the learner requested.
The PWA keeps lessons and progress in browser storage for offline training.
Firebase Auth keeps the session in browser storage. Both serve the requested service.

### The reCAPTCHA cookie
reCAPTCHA sets a cookie named `_GRECAPTCHA` when it runs. Google calls it necessary, for its risk analysis.
That statement is in the reCAPTCHA FAQ, which covers the classic reCAPTCHA.
Whether the Enterprise provider sets it on the first load of this app is unverified.
If the badge is hidden, the app must show the reCAPTCHA branding text.

### Performance Monitoring
Performance Monitoring uses Firebase installation IDs and IP addresses.
Its retention is in the [retention table](0011-privacy-and-data-rights.md#retention) of ADR 0011.
Firebase documents how to let learners opt in or out.
It measures the app for the operator, not a service the learner requested.

### reCAPTCHA pricing
reCAPTCHA pricing per month:
- Up to 10,000 assessments are free. The free amount is per organization, across all accounts and sites.
- From 10,001 to 100,000 assessments the price is a flat 8 USD.
- Above 100,000 each 1,000 assessments cost 1 USD.

These prices are the Premium tier of the [reCAPTCHA pricing page](https://cloud.google.com/recaptcha/pricing).

### Assessment volume and token TTL
Each App Check token refresh with reCAPTCHA Enterprise creates one assessment.
The token TTL can be set from 30 minutes to 7 days. The default is 1 hour.
With the default, the SDK refreshes the token twice an hour while the app runs.
The estimate assumes about two assessments per learner a day.
At 20, 75 and 100 learners that is about 1,200, 4,600 and 6,100 a month, all free.
The flat fee starts at about 160 learners.

A longer TTL means fewer billed assessments and a longer window for a leaked token.
A shorter TTL means more attestation latency and more assessments.

## Options

### Provider 1: reCAPTCHA Enterprise
- Cost: free at 20, 75 and 100 learners.
- Gain: the provider Firebase recommends, with more fraud signals than v3.
- Loss: a Google script and its `_GRECAPTCHA` cookie on every page.

### Provider 2: reCAPTCHA v3
- Cost: free within a quota of 1,000,000 calls a month per domain, per the reCAPTCHA FAQ.
- Gain: a simpler key setup.
- Loss: fewer signals, and Firebase advises v3 users to upgrade. The same cookie question applies.

### Provider 3: A custom provider
- Cost: an own attestation service to build and run.
- Gain: no third-party script.
- Loss: a web client cannot prove its integrity without a platform signal, so the attestation is weak.

### Provider 4: No App Check on the web
- Cost: none.
- Gain: no script and no cookie.
- Loss: any client with a valid ID token can call the Claude API proxy. Only per-learner limits guard the budget.

### Consent 1: No banner, Performance Monitoring after opt-in
- Cost: a settings toggle and a dynamic load of the Performance Monitoring SDK.
- Gain: sign-up has no consent step. The `_GRECAPTCHA` cookie counts as strictly necessary security storage.
- Loss: performance data covers only learners who opt in.

### Consent 2: A consent banner for all non-essential storage
- Cost: a banner, a consent record per device and a way to withdraw.
- Gain: Performance Monitoring can ask every learner on first load.
- Loss: friction on first load. App Check still runs without consent, so the banner covers only Performance Monitoring.

### Consent 3: No Performance Monitoring
- Cost: none.
- Gain: no consent question beyond App Check.
- Loss: no field data from real devices. Lighthouse CI measures only a lab profile.

## Decision
Use reCAPTCHA Enterprise as the App Check provider on the web, with a score-based key and no checkbox.
Keep the default token TTL of 1 hour.
Within the [design capacity](0008-claude-api-cost-guards.md#capacity) of ADR 0008, the TTL does not change the price band.
So the shorter leak window wins.
Review the TTL if monthly assessments approach 100,000.

Treat the `_GRECAPTCHA` cookie as strictly necessary security storage.
The app's only cookie is the `_GRECAPTCHA` cookie of App Check.
Treat the Firebase heartbeat database as strictly necessary SDK storage.
The privacy policy names the cookie and reCAPTCHA. The UI shows the reCAPTCHA branding text.
Load the Performance Monitoring SDK only after the learner opts in from the settings view. The default is off.
Show no consent banner.
Use no third-party analytics and no error vendor outside Google Cloud. Log storage follows ADR 0011.

## Consequences
- Positive: sign-up and the first lesson have no consent step.
- Positive: App Check costs nothing at 20, 75 and 100 learners.
- Negative: a leaked App Check token stays valid for up to 1 hour.
- Negative: the free assessments are shared with every other project of the same organization.
- Negative: performance data covers only learners who opt in.
- Negative: the position rests on treating `_GRECAPTCHA` and the Firebase heartbeat database as strictly necessary.
  Whether EU regulators accept that is a legal question. Issue #15 settles both with the privacy policy before the public launch.
- Follow-up: the cookie inventory of [the App MVP stage](../roadmap.md#stage-4-app-mvp) uses a fresh browser profile.
  App Check runs in monitor mode in that stage, so the inventory records its cookie before enforcement.
  It records every cookie and storage key, with its domain.
  It covers the first load, sign-in and one training session.
  This record becomes Accepted after that inventory.
  Storage that is not strictly necessary changes this record before it is accepted.

## Sources
- App Check overview and quotas: https://firebase.google.com/docs/app-check
- reCAPTCHA Enterprise provider and TTL: https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider
- reCAPTCHA v3 provider: https://firebase.google.com/docs/app-check/web/recaptcha-provider
- reCAPTCHA pricing: https://cloud.google.com/recaptcha/pricing
- reCAPTCHA cookie and badge: https://developers.google.com/recaptcha/docs/faq
- Data that Firebase services process: https://firebase.google.com/support/privacy
- Performance Monitoring opt-in: https://firebase.google.com/docs/perf-mon/disable-sdk
- ePrivacy Directive, Article 5(3): https://eur-lex.europa.eu/eli/dir/2002/58/oj

## Amendments

- 2026-12-07: The storage inventory of the follow-up ran. The table is in [Measured inventory](../specs/app-mvp.md#measured-inventory).
  - The app's only cookie stays `_GRECAPTCHA`.
  - The Google sign-in popup sets Google's own account cookies on Google domains. They are outside the app.
  - Two entries of the Performance Monitoring opt-in stay after an opt-out: its cached config keys and the installations database. Issue #684 deletes them.
  - The Firebase heartbeat database is SDK storage without an identifier. The app cannot turn it off.
- 2026-12-09: [ADR 0025](0025-heartbeat-database-consent.md) supersedes two sentences of the Decision.
  - The sentence 'Treat the Firebase heartbeat database as strictly necessary SDK storage.' no longer holds. The database needs consent.
  - The sentence 'Show no consent banner.' no longer holds. The app shows a banner before Firebase starts.
  - The consequence 'Positive: sign-up and the first lesson have no consent step.' no longer holds. The first launch has a consent step before sign-in.
  - The consequence 'Negative: the position rests on treating `_GRECAPTCHA` and the Firebase heartbeat database as strictly necessary.' no longer holds for the heartbeat database. It still holds for `_GRECAPTCHA`.
  - The rest stays in force, including the cookie and Performance Monitoring positions of the Decision.
