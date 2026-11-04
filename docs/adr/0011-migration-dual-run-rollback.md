# 0011. Migration: dual run and rollback

## Status
Accepted

Date: 2026-11-04

## Context
The legacy app runs on its own database.
The operator's data must move to the operator's account in the new app.

## Options

### Option 1: A one-shot cutover
- Cost: low effort.
- Gain: no period of two systems.
- Loss: a failure has no safe fallback.

### Option 2: A two-week dual run with a success criterion and a rollback
- Cost: two systems for two weeks.
- Gain: problems surface while the old app still works.
- Loss: the operator uses two apps for a time.

## Decision
Use the dual run.
Success means three things.
Due counts match within a day.
One full session works on the phone.
One sync round trip works.
Rollback keeps the old page read-only and keeps the final export.
The import is idempotent.
The import accepts the legacy export by `schemaVersion` and shape, not by its format id.

## Consequences
- Positive: a tested path back to the old app.
- Positive: an idempotent import can run again after a fix.
- Negative: two weeks of double effort.
- Negative: the old page needs to stay available during that time.
