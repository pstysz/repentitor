# 0011. Privacy and data rights

## Status
Accepted

Date: 2026-11-05

## Context
The service is public and processes learners' lesson notes and profile data.
Learners are in the EU, so GDPR duties apply.
A tutor writes the notes. They may name the tutor and other people.
Account data lives in Firestore paths inside and outside the uid trees, per ADR 0007.
It also lives in Firebase Authentication, backups, logs and the model provider.
Values are as of the `Date:` line, and current values are in [Vendor limits](../parameters.md#vendor-limits) and [Project limits](../parameters.md#project-limits) of the parameter table.

Firebase offers a 2nd-gen `onUserDeleted` trigger. Its delivery is at least once through Eventarc.
The Auth triggers are a Preview release, with no SLA and no deprecation policy.
A bulk `deleteUsers()` call from the Admin SDK fires no deletion events.
The trigger runs only after the Auth user is gone.

## Options

### Option 1: Full data rights with minimal processors
- Cost: export and deletion features.
- Gain: compliance and learner trust.
- Loss: more features to build and test.

### Option 2: An EU-only sign-in provider instead of Firebase Authentication
- Cost: a new auth stack to build and run, and loss of the Firebase integration.
- Gain: account data would stay in the EU.
- Loss: the model provider stores data in the US either way.

### Deletion A: Cleanup in an `onUserDeleted` trigger
- Cost: one trigger.
- Gain: any Auth deletion starts the cleanup.
- Loss: a failed cleanup leaves data with no account to retry from. Bulk deletes skip it.
  The trigger is a Preview release and may change in incompatible ways.

### Deletion B: One callable that deletes data first, then the Auth user
- Cost: one function that knows every location.
- Gain: a failure leaves the Auth user in place, so the call can be retried by uid.
- Loss: an Auth deletion made outside the function skips the cleanup.

## Decision
Use option 1 and deletion B.

### Data locations and processors
The operator is the data controller.
Lesson content, progress, profile and settings are stored in Firestore in the EU region of ADR 0002.
Account data (email and sign-in identifiers) lives in Firebase Authentication, which runs in the US.
Logs go to a Cloud Logging bucket in an EU region.
Hosting, FCM, App Check and Performance Monitoring run on global Google infrastructure.

#### Text sent to the model
Anthropic stores text sent to the model in the US.
Requests keep the default `inference_geo` of `global`, so inference may run in any available geography.
That text is the lesson section text and the profile fields the task needs.
Those fields are the first name, native language, CEFR level and interests.
The first name is the profile's display name. Prompts use it in greetings and example sentences, as the legacy app does.
Prompts never carry the email or the uid.

#### Processor agreements
The privacy policy names Google and Anthropic as processors and lists the transfers outside the EU.
Accepting both data processing agreements is a task of [the Public launch stage](../roadmap.md#stage-11-public-launch).
The transfers rely on those agreements.

### Retention

| Data | Retention | Source |
|---|---|---|
| Firestore live data | until account deletion | this ADR |
| Firestore scheduled backups | 30 days | this ADR |
| Firestore PITR versions | 7 days | Firestore PITR page |
| Anthropic API inputs and outputs | deleted within 30 days | Anthropic privacy center |
| Firebase Authentication account data | until deletion, then out of live and backup systems within 180 days | Firebase privacy page |
| Firebase Authentication logged IP addresses | a few weeks | Firebase privacy page |
| Cloud Logging EU bucket | 30 days, the default of a user-defined bucket | Cloud Logging quotas page |
| Performance Monitoring | 30 days for IP-linked events, 60 days for installation data | Firebase privacy page |

Anthropic keeps inputs and outputs longer when a Usage Policy check or the law requires it.
A user-defined log bucket accepts 1 to 3,650 days. The project keeps the 30-day default.
The `_Required` bucket keeps admin activity audit logs for 400 days and is not configurable.
Whether Identity Platform writes learner events there is unverified.

### Backups and export
Firestore scheduled backups of ADR 0007 protect the database. They stay in the database location.
Learners can export all their own data as JSON, for access and portability.
The export covers the same locations as deletion.

### Deletion
One callable function deletes an account.
The learner's self-service deletion and the admin's deletion call the same function.
Self-service deletion requires a sign-in within the last 5 minutes.
The function disables the Auth user first. It deletes the Auth user only after the account's data.
Every step tolerates missing documents, so a retry completes a partial run.
A disabled learner cannot sign in to retry.
A failed run alerts the admin, who calls the same function with the uid.
An ID token issued before the disable stays valid for up to 1 hour.
So a second pass one hour later repeats the Firestore deletion.
Every server-side producer exits when `learners/{uid}` is absent, so no function recreates account data.
Its effect on the global month cost is in the [cost recording bounds](0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) of ADR 0008.
The [Platform stage spec](../specs/platform.md#account-deletion) holds the steps of both passes.

### Locations of account data
- `accounts/{uid}`: settings, push tokens and consents.
- `learners/{uid}` and every subcollection: sources, lessons, progress, review log, words, stats and reports.
- `usage/{uid}` and `usage/{uid}/months/*`.
- `docLinks/{sha256(docId)}` entries of the account.
- `platform/admin/reports/*` entries of the account's reports.
- `platform/admin/syncFailures/{uid}`.
- `auditLog` entries about the account.
- Firebase Authentication: the user record.

### What deletion keeps
`auditLog` entries stay, because the admin trail must stay complete.
Deletion removes their link to the account, so they no longer link to a person.
The new audit entry holds no uid of the deleted account.
The [Platform stage spec](../specs/platform.md#deletion-audit-entry) lists its fields.
A restore copies documents of named live accounts only, so it never brings back a deleted account.
Platform aggregates such as `platform/usage` and `platform/stats/days/*` hold no uid and stay.

### Deletion outside the function
Accounts are deleted only through the deletion function, never in the Firebase console.
A 2nd-gen `onUserDeleted` trigger runs the same idempotent cleanup as a safety net.
The design does not rely on it, because it is a Preview release.
It covers an Auth user deleted in the console by mistake.

### Consent record
A callable function records consent per privacy policy version and terms version.
Consent entries are append-only.
Deletion of `accounts/{uid}` removes the record with the account.
The [Data stage spec](../specs/data.md#onboarding-and-consent) holds the key, the fields and the checks.

### People named in the notes
The service processes the notes as instructed by the learner, who links the Doc.
The tutor grants access by sharing the Doc with a named permission, per ADR 0009.
Names of the tutor and other people in the notes are incidental to the language content.
Firestore stores section hashes and generated content, not the full note text.
The lesson prompt drops personal content as a privacy control.
The pipeline prompt that the app ships tells the model to leave out private stories, gossip and offensive content.
The model keeps only the language points. Every version of the pipeline prompt keeps this rule.
Example sentences from the notes stay verbatim in the `context` field, because they show the language point in use.
Generated content names nobody outside a language point, except the learner's own first name.
Logs never quote a name.

### Other rules
Logs, issues and commits carry no names, emails, profile values or lesson text.
Function logs carry ids only.
The minimum age is 16.
The repository holds synthetic fixtures only.

## Consequences
- Positive: content is stored in the EU, prompts carry no email or uid, and learners control their data.
- Positive: the public repository holds no real learner data.
- Positive: a failed deletion can be retried, because the account outlives its data.
- Negative: export and deletion need complete coverage of every location in ADR 0007.
- Negative: a new collection must be added to the deletion and export lists.
- Negative: sending notes to the Anthropic API is a processor relationship to maintain.
- Negative: account data and model text leave the EU, so the policy must say so.
- Negative: deleted data stays in backups for up to 30 days and in Auth backups for up to 180 days.
- Negative: a `context` sentence copied from the notes can still carry a name.
- Negative: the learner's first name reaches the model provider.
- Negative: a deleted account's queued writes can stay in Firestore for up to one hour, until the second pass.
- Follow-up: the deletion check is an exit criterion of [the Platform stage](../roadmap.md#stage-9-platform).

## Sources
- https://firebase.google.com/support/privacy (Authentication is US-only, its retention after deletion, Performance Monitoring retention, Firestore honours a chosen location)
- https://firebase.google.com/docs/firestore/pitr (7-day PITR window)
- https://platform.claude.com/docs/en/build-with-claude/data-residency (the workspace geo for storage is `us`, with no EU option)
- https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data (API inputs and outputs deleted within 30 days)
- https://cloud.google.com/logging/quotas (bucket retention defaults and limits)
- https://firebase.google.com/docs/functions/auth-events (`onUserDeleted`, at-least-once delivery, bulk deletes fire no event)

## Amendments

- 2026-11-25: The interactive features of the [Claude integration stage](../roadmap.md#stage-7-claude-integration) send more text to the model than [Text sent to the model](#text-sent-to-the-model) names.
  - They send card and entry fields, the learner's answers and own words.
  - The level suggestion sends stored lessons with their homework.
  - Prompts still never carry the email or the uid.
- 2026-11-25: [ADR 0016](0016-required-log-bucket-location.md) supersedes the log location of [Data locations and processors](#data-locations-and-processors) and the `_Required` lines of [Retention](#retention).
- 2026-11-27: [ADR 0017](0017-removal-marks.md) adds the `removed` subcollection. [Locations of account data](#locations-of-account-data) includes it under `learners/{uid}`.
- 2026-11-30: The report patch of the [Error reports stage spec](../specs/error-reports.md#request) sends the report fields to the model.
  - They are the reason, the learner's comment and answer, the local verdict and the snapshot of the entry.
  - It also sends the reported lesson or own word.
  - Prompts still never carry the email or the uid.
- 2026-12-10: [ADR 0024](0024-learner-grant-for-doc-reads.md) adds `grants/{uid}`. [Locations of account data](#locations-of-account-data) includes it. The export leaves out its `token` ciphertext.
- 2026-12-28: The project setting for end-user deletion of the Auth user is off, per the operator step of the [Platform stage spec](../specs/platform.md#account-deletion). The trigger of [Deletion outside the function](#deletion-outside-the-function) also enqueues the second pass, per [Safety net trigger](../specs/platform.md#safety-net-trigger).
- 2026-12-29: By default an account can delete its own Auth user through the Auth API, outside the deletion function. The setting of the entry of 2026-12-28 turns that off. The vendor page is in the [Sources](../specs/platform.md#sources) of the Platform stage spec.
- 2026-12-29: The first pass of [Deletion](#deletion) marks the Auth user as in deletion after the disable.
  - The second pass also deletes an Auth user that is in deletion, after the account's data, and then writes the audit entry.
  - The second pass acts only when the Auth user is gone or in deletion, per [Second pass](../specs/platform.md#second-pass).
  - The trigger of [Deletion outside the function](#deletion-outside-the-function) acts only when the Auth user is gone, per [Safety net trigger](../specs/platform.md#safety-net-trigger).
