# 0017. Removal marks

## Status
Accepted

Date: 2026-11-27

## Context
This ADR extends [Layout](0007-data-model.md#layout) and [Invariants](0007-data-model.md#invariants) of ADR 0007.
The rest of ADR 0007 stays in force.

A learner removes an entry for good and restores it later.
Restore keeps the review state.

An older build parses progress documents strictly with `z.strictObject` in `packages/core/src/store/progress.ts`.
It drops a document with an unknown field as absent.
Its next answer then overwrites the real state.
A new field in a progress document would cause this loss on every device that has not updated.

## Options

### Option A: A collection `learners/{uid}/removed/{lessonId}`
- Cost: one more collection in rules, loading and docs.
- Gain: an older build never reads it, so progress documents and their parse stay unchanged.
- Loss: an older build shows removed entries until it updates.

### Option B: A `removed` map in the progress document with `schemaVersion` 2
- Cost: the version constant is shared, so the bump reaches every document type. It needs a v1 migration function.
- Gain: one read as today.
- Loss: answers of an older build are rejected until it updates.

### Option C: A field in the entry state
- Cost: an unanswered entry needs an artificial state.
- Gain: no new collection.
- Loss: a whole-state answer write from another device erases the mark.
- Loss: an older build drops the progress document and overwrites it on its next answer. No rule rejects that write.

## Decision
Use option A.
An older build parses progress strictly, and a progress document with an unknown field reads as absent there.
The next answer then overwrites real state.
A separate collection is invisible to older builds, so they keep syncing without loss.
The [Data stage spec](../specs/data.md#fields-per-document) holds the fields.
[Delta loading](../specs/data.md#delta-loading) holds the load of the collection.

### Invariants
- One document per lesson, at `learners/{uid}/removed/{lessonId}`.
- A learner writes only learner fields: the marks, `updatedAt` and `schemaVersion`.
- `updatedAt` equals `request.time`.
- `schemaVersion` never drops.
- Restore removes the mark with `deleteField()` and keeps the document.
- Removal writes no review log record and no day counter.
- A removed entry leaves every card set and every learner count.
- Removal and restore leave its review state untouched.

### Bounds
- Last write wins per mark across devices.
- A restore on one device and a removal on another resolve by write order.
- An older build shows removed entries until it updates.

## Consequences
- Positive: an older build keeps syncing and never loses or overwrites progress because of removal.
- Positive: progress documents, their parse and the shared `schemaVersion` stay unchanged.
- Negative: one more collection in rules, loading and docs.
- Negative: an older build shows removed entries until it updates.
