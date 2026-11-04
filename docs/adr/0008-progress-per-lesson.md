# 0008. Progress per lesson

## Status
Accepted

Date: 2026-11-04

## Context
One document per item makes an app load read one document per item.
That is hundreds of reads per load.

## Options

### Option 1: One progress document per item
- Cost: none, it matches the legacy model.
- Gain: simple writes per answer.
- Loss: hundreds of reads per load.

### Option 2: One document per lesson holding the review state of its items
- Cost: a migration of the legacy shape.
- Gain: a load reads tens of documents.
- Loss: a write touches a larger document.

## Decision
Use one document per lesson under `students/{uid}/progress/{lessonId}`.

## Consequences
- Positive: a load reads tens of documents instead of hundreds.
- Positive: the 1 MiB document limit is not a constraint at about 200 bytes per item.
- Negative: concurrent writes to one lesson need care.
- Negative: the daily free read quota of ADR 0003 is shared by the whole project.
- Negative: reads per load decide how many learners fit.

Sources: https://firebase.google.com/docs/firestore/quotas
