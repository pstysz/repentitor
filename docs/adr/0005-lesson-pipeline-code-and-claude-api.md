# 0005. Lesson pipeline as code plus the Claude API

## Status
Proposed

Date: 2026-11-05

## Context
The legacy sync is a scheduled Claude job that edits data directly.
A public service needs processing that is testable, versioned and reproducible.
A section with previous JSON is about 5k input and 4k output tokens.
The Setup checks recorded in [the Setup stage](../roadmap.md#stage-0-setup) bear on this design.
Values are as of the `Date:` line, and current values are in [Measured sizes](../parameters.md#measured-sizes) and [Project limits](../parameters.md#project-limits) of the parameter table.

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
A scheduled check runs every 6 hours. The "Refresh" button starts a sync on demand.
The input is a versioned prompt, the learner profile, the section text and the previous JSON.
The previous JSON keeps item ids stable.
Output is schema-validated before any write.
The first import is limited by the import cap in ADR 0008.
A model split marks boundaries when headings are missing and is stored for reuse.
Profile changes do not regenerate existing lessons. The section hash covers only the source text.
The model for each task class is set in ADR 0008.

### Prompt rules
The model gives extra weight to phrases in capitals and to phrases with a written explanation.
It infers what the lesson practised and adds exercises for it.
Homework yields new exercises in the style of the homework or on the same language problem.
The learner's interests set the topics of generated sentences.

## Consequences
- Positive: each step is testable and the prompt is versioned.
- Positive: unchanged sections cost no model call.
- Negative: the "Pipeline spike" stage may force a change to the import design.
- Follow-up: this record becomes Accepted after [the Pipeline spike stage](../roadmap.md#stage-2-pipeline-spike) meets its exit criteria.
