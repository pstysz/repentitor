# 0020. Error report writers

## Status
Proposed

Date: 2026-11-30

## Context
This ADR supersedes the writers of `learners/{uid}`, `learners/{uid}/words/{pageId}` and `learners/{uid}/reports/r{reportSeq}` in [Layout](0007-data-model.md#layout) of ADR 0007.
The rest of ADR 0007 stays in force.

A learner reports an error on a lesson entry or on an own word, per [Error reports](../architecture.md#error-reports).
Functions write lesson content, so a model patch of a lesson entry fits ADR 0007.
The learner writes own words. Functions write only the `explanations` of a word page.
So ADR 0007 gives a report on an own word no writer for its fix.

The goal of the [Error reports stage](../roadmap.md#stage-15-error-reports) is that a report gets a content fix or reaches the admin.

## Options

### Option A: The report patch fixes the own word
- Cost: one more write target in the patch and its test.
- Gain: the learner gets the fix as with a lesson entry.
- Loss: a function writes learner fields of a word page.

### Option B: The patch answers with a suggested fix only
- Cost: none on the server.
- Gain: own words keep a single writer.
- Loss: the learner copies the fix by hand. The word stays wrong until then.

### Option C: No model call for an own word
- Cost: the least code and no model cost.
- Gain: own words keep a single writer.
- Loss: the learner learns nothing about the error.

## Decision
Use option A.
The owner chose it on 2026-11-30, because it meets the stage goal for every report.
The [Error reports stage spec](../specs/error-reports.md) holds the mechanisms.

### Invariants
- The report patch writes only `en`, `example`, `note` and `accept` of the reported `words.{id}`, and `updatedAt`.
- It never creates or removes a word.
- Functions write `answeredReports` in `learners/{uid}`. It only grows. The learner never writes it.
- Until the admin panel of the [Platform stage](../roadmap.md#stage-9-platform) exists, an admin script updates the status and resolution of a queued report.

### Bounds
- A later learner edit of the word wins over the patch.
- An edit of the word during the model call drops the patch.

## Consequences
- Positive: a report on an own word gets a fix without learner work.
- Negative: word pages have a second writer of learner fields.
- Follow-up: the [Error reports stage](../roadmap.md#stage-15-error-reports) proves the invariants in emulator tests.
