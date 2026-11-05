# 0011. Privacy and data rights

## Status
Accepted

Date: 2026-11-05

## Context
The service is public and processes learners' lesson notes and profile data.
Users are in the EU, so GDPR duties apply.
A tutor writes the notes. They may name the tutor and other people.
Account data lives in Firestore paths inside and outside the uid trees, per ADR 0007.
It also lives in Firebase Authentication, backups, logs and the model provider.

Firebase offers a 2nd-gen `onUserDeleted` trigger. Its delivery is at least once through Eventarc.
The Auth triggers are a Preview release, with no SLA and no deprecation policy.
A bulk `deleteUsers()` call from the Admin SDK fires no deletion events.
The trigger runs only after the Auth user is gone.

## Options

### Option 1: Minimal policy with retained data and third-party analytics
- Cost: little work.
- Gain: more data for product decisions.
- Loss: deleted accounts' data stays, and analytics adds processors and consent needs.

### Option 2: Full data rights with minimal processors
- Cost: export and deletion features.
- Gain: compliance and learner trust.
- Loss: more features to build and test.

### Option 3: An EU-only sign-in provider instead of Firebase Authentication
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
Use option 2 and deletion B.

### Data locations and processors
The operator is the data controller.
Lesson content, progress, profile and settings are stored in Firestore in the EU region of ADR 0002.
Account data (email and sign-in identifiers) lives in Firebase Authentication, which runs in the US.
Anthropic stores text sent to the model in the US.
Requests keep the default `inference_geo` of `global`, so inference may run in any available geography.
That text is the lesson section text and the profile fields the task needs.
Those fields are the first name, native language, CEFR level and interests.
The first name is the profile's display name. Prompts use it in greetings and example sentences, as the legacy app does.
Prompts never carry the email or the uid.
Logs go to a Cloud Logging bucket in an EU region.
Hosting, FCM, App Check and Performance Monitoring run on global Google infrastructure.
The privacy policy names Google and Anthropic as processors and lists the transfers outside the EU.
Accepting both data processing agreements is a task of the "Public launch" stage.
The transfers rely on those agreements.

### Retention

| Data | Retention | Source |
|---|---|---|
| Firestore live data | until account deletion | this ADR |
| Firestore scheduled backups | 30 days | ADR 0007 |
| Firestore PITR versions | 7 days | ADR 0007 |
| Anthropic API inputs and outputs | deleted within 30 days | Anthropic privacy center |
| Firebase Authentication account data | until deletion, then out of live and backup systems within 180 days | Firebase privacy page |
| Firebase Authentication logged IP addresses | a few weeks | Firebase privacy page |
| Cloud Logging EU bucket | 30 days, the default of a user-defined bucket | Cloud Logging quotas page |
| Performance Monitoring | 30 days for IP-linked events, 60 days for installation data | ADR 0010 |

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
The function first disables the Auth user and revokes its refresh tokens.
It then deletes the account's data in every location, then the Auth user, then writes an audit entry.
Every step tolerates missing documents, so a retry completes a partial run.
A disabled learner cannot sign in to retry. So a failed run logs an error that alerts the admin.
The admin then calls the same function with the uid.
An ID token issued before the disable stays valid for up to 1 hour.
A queued write with such a token can recreate a document after the tree deletion.
So the function enqueues a second pass as a task one hour later. It is not a Cloud Scheduler job.
The second pass repeats the Firestore deletion for the uid. By then every ID token of the account has expired.
A failed second pass logs an error that alerts the admin.

Every server-side producer reads `students/{uid}` first and exits if it is absent.
The producers are the deferred first-import task, the daily retry of `limited` reports, sync and the report trigger.
So no function recreates account data after the first pass.
The second pass stays, because a queued client write can still recreate a document.

Before it deletes `usage/{uid}`, the function adds the account's current-month cost to `deletedCost` in `platform/usage`.
One transaction does both, so a retry cannot add the cost twice.
The daily rebuild of `platform/usage` includes `deletedCost`, per ADR 0008.
So a deleted account's spend stays in the global month cost.

Locations of account data:
- `users/{uid}`: settings, push tokens and consents.
- `students/{uid}` and every subcollection: sources, lessons, progress, words, stats and reports.
- `usage/{uid}` and `usage/{uid}/months/*`.
- `docLinks/{sha256(docId)}`: the function queries `docLinks` for `uid` equal to the account uid.
  It deletes those entries before the sources, so a retry still finds them after a partial run.
- `platform/admin/reports/*` entries of the account's reports. Each mirror carries the `uid`.
- `platform/admin/syncFailures/{uid}`.
- `auditLog` entries about the account. Each entry carries the subject in a `subjectUid` field.
- Firebase Authentication: the user record.

`auditLog` entries stay, because the admin trail must stay complete.
Deletion removes their `subjectUid`, so they no longer link to a person.
The new audit entry holds a random id, the time and the document count per location.
It holds the actor kind, `self` or `admin`, and the admin uid only when an admin acted.
It holds no uid of the deleted account.

A restore copies documents of named live accounts only, so it never brings back a deleted account.
Platform aggregates such as `platform/usage` and `platform/stats/days/*` hold no uid and stay.
`deletedCost` is a sum without a uid.
A sync run that is in progress stops when its source document is gone.
Other signed-in devices fail their next token refresh and clear the local cache.

Accounts are deleted only through the deletion function, never in the Firebase console.
A 2nd-gen `onUserDeleted` trigger runs the same idempotent cleanup as a safety net.
The design does not rely on it, because it is a Preview release.
It covers an Auth user deleted in the console by mistake. For a deletion through the function it finds nothing.

### Consent record
A callable function records consent in `users/{uid}.consents.{policyVersion}_{termsVersion}`.
The key names the privacy policy version and the terms version.
The entry holds `acceptedAt`, the server time of acceptance.
The function checks both versions against `platform/config` before it writes.
Rules deny learner writes to `consents`, so entries stay append-only.
Deletion of `users/{uid}` removes the record with the account.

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
Logs carry no names, emails or lesson text.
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
- Follow-up: emulator tests check that a deleted account leaves no document in any listed path.

## Sources
- https://firebase.google.com/support/privacy (Authentication is US-only, its retention after deletion, Firestore honours a chosen location)
- https://platform.claude.com/docs/en/build-with-claude/data-residency (the workspace geo for storage is `us`, with no EU option)
- https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data (API inputs and outputs deleted within 30 days)
- https://cloud.google.com/logging/quotas (bucket retention defaults and limits)
- https://firebase.google.com/docs/functions/auth-events (`onUserDeleted`, at-least-once delivery, bulk deletes fire no event)
