# 0019. Privacy and data rights

## Status
Accepted

Date: 2026-11-04

## Context
The service is public and processes learners' lesson notes and profile data.
Users are in the EU, so GDPR duties apply.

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

## Decision
The operator is the data controller.
Lesson content, progress, profile and settings are stored in Firestore in the EU region of ADR 0002.
Account data (email and sign-in identifiers) lives in Firebase Authentication, which runs in the US.
Anthropic stores text sent to the model in the US.
Requests keep the default `inference_geo` of `global`, so inference may run in any available geography.
That text is the lesson section text and the profile fields the task needs.
Prompts never carry the email or the uid.
Logs go to a Cloud Logging bucket in an EU region.
Hosting, FCM, App Check and Performance Monitoring run on global Google infrastructure.
The privacy policy names Google and Anthropic as processors and lists the transfers outside the EU.
Accepting both data processing agreements is a task of the "Public launch" stage.
The transfers rely on those agreements.
Learners can export all their own data as JSON.
A daily scheduled function exports all data as JSON to a bucket in the same region.
Account deletion by the learner or the admin removes every document of the account in every collection.
Logs carry no names, emails or lesson text.
The minimum age is 16.
The repository holds synthetic fixtures only.
Code is under the MIT license.

## Consequences
- Positive: content is stored in the EU, prompts carry no identifiers, and learners control their data.
- Positive: the public repository holds no real learner data.
- Negative: export and deletion need complete coverage of every collection.
- Negative: sending notes to the Anthropic API is a processor relationship to maintain.
- Negative: account data and model text leave the EU, so the policy must say so.

## Sources
- https://firebase.google.com/support/privacy (Authentication is US-only, Firestore honours a chosen location)
- https://platform.claude.com/docs/en/build-with-claude/data-residency (the workspace geo for storage is `us`, with no EU option)
