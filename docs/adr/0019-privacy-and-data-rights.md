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

## Decision
The operator is the data controller.
Data is stored in `europe-central2`.
Lesson notes and profile fields go to the Anthropic API, which the privacy policy names as a processor.
Learners can export all their own data as JSON.
A daily scheduled function exports all data as JSON to a bucket in the same region.
Account deletion by the learner or the admin removes every document of the account in every collection.
Logs carry no names, emails or lesson text.
The minimum age is 16.
The repository holds synthetic fixtures only.
Code is under the MIT license.

## Consequences
- Positive: data is stored in the EU and learners control their data.
- Positive: the public repository holds no real learner data.
- Negative: export and deletion need complete coverage of every collection.
- Negative: sending notes to the Anthropic API is a processor relationship to maintain.
