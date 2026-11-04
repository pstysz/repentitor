# 0014. Learner profile

## Status
Accepted

Date: 2026-11-04

## Context
Prompts need facts about the learner, such as level and native language.
The repository is public, so those facts must not live in code.

## Options

### Option 1: Profile facts in prompts or code
- Cost: none.
- Gain: simple.
- Loss: personal data in the repository and no support for other learners.

### Option 2: An admin-maintained profile
- Cost: manual work per learner.
- Gain: consistent data.
- Loss: no self-service.

### Option 3: A profile the learner owns and edits
- Cost: a profile screen and rules.
- Gain: self-service and no personal data in the repository.
- Loss: self-reported data can be wrong.

## Decision
The learner owns and edits the profile under `students/{uid}`.
Timezone, UI language and reminder time and days are account settings under `users/{uid}`.
Functions read both with the Admin SDK.
Profile fields are display name, origin, native language, CEFR level and interests.
Settings fields are timezone, UI language, reminder time and days.
The CEFR level is picked from the list `A1`, `A2`, `B1`, `B2`, `C1` and `C2`.
The model suggests a level from imported lessons and homework.
It never overwrites the learner's choice.
A "Suggest my level" button repeats the estimate within limits.

## Consequences
- Positive: no personal data in the repository and a self-service profile.
- Positive: the learner stays in control of the level.
- Negative: a wrong self-chosen level can weaken generated content.
- Negative: the suggestion costs model calls, which the limits in ADR 0012 bound.
