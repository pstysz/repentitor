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

### Option 3: an EU-only sign-in provider instead of Firebase Authentication
- Cost: a new auth stack to build and run, and loss of the Firebase integration.
- Gain: account data would stay in the EU.
- Loss: it loses, because the model provider is in the US either way.

## Decision
The operator is the data controller.
Lesson content, progress, profile and settings are stored in Firestore in the EU region of ADR 0002.
Account data (email and sign-in identifiers) lives in Firebase Authentication, which runs in the US.
Text sent to the model is processed and stored by Anthropic in the US.
That text is the lesson section text and the profile fields the task needs.
Prompts never carry the email or the uid.
Logs go to a Cloud Logging bucket in an EU region.
The privacy policy names Google and Anthropic as processors, the US transfers and the data processing terms.
Both data processing agreements are accepted before the "Public launch" stage, as a Public launch task.
Both providers offer standard contractual clauses for transfers out of the EU.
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
- Negative: account data and model text are processed in the US, so the policy must say so.

## Sources
- https://firebase.google.com/support/privacy (Authentication is US-only, Firestore honours a chosen location)
- https://platform.claude.com/docs/en/build-with-claude/data-residency (the workspace geo for storage is `us`, with no EU option)
