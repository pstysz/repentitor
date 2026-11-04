# 0005. Lesson pipeline as code plus the Claude API

## Status
Accepted

Date: 2026-11-04

## Context
The legacy sync is a scheduled Claude job that edits data directly.
This ADR supersedes the earlier decision to sync lessons with a scheduled Claude agent job.
A public service needs processing that is testable, versioned and reproducible.
A section with previous JSON is about 5k input and 4k output tokens.
Four checks stay open for the Setup stage.
They are the Doc sharing settings, the real Doc export format, the silent-failure alert and the learner-shared Doc read test.

## Options

### Option 1: A scheduled Claude agent job
- Cost: low to build.
- Gain: flexible handling of odd documents.
- Loss: not reproducible, hard to test and able to write bad data.

### Option 2: Code that splits and hashes, then one Messages API call per changed section
- Cost: code to write and a versioned prompt to maintain.
- Gain: deterministic splitting, testable steps and schema-validated output.
- Loss: more upfront work.

### Option 3: Everything in functions without a model
- Cost: rules for every note format.
- Gain: no model cost.
- Loss: free-form tutor notes cannot be turned into exercises by rules alone.

## Decision
Use option 2 with structured outputs (`output_config.format` with a JSON schema).
The input is a versioned prompt, the learner profile, the section text and the previous JSON.
The previous JSON keeps item ids stable.
Output is schema-validated before any write.
The first import is limited by the import cap in ADR 0012.
A model split marks boundaries when headings are missing and is stored for reuse.
Profile changes do not regenerate existing lessons.
The model for each task class is set in ADR 0012.

## Consequences
- Positive: each step is testable and the prompt is versioned.
- Positive: unchanged sections cost no model call.
- Negative: the open checks may force a change to the import design.
