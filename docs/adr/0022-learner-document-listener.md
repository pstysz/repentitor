# 0022. Listener on the learner document

## Status
Accepted

Date: 2026-12-06

## Context
This ADR supersedes the sentence on root document listeners in [Layout](0007-data-model.md#layout) of ADR 0007.
The rest of ADR 0007 stays in force.

The app reads the profile, the report counters and `levelSuggestion` from `learners/{uid}`.
Facts of the learner document:
- The app shows the profile and `levelSuggestion`. The report form checks `openReports` against the report cap.
- The learner raises `openReports` and `reportSeq` by 1 in the batch that files a report. Rules accept that batch only with the stored counters plus 1, per [Report counters](../specs/data.md#report-counters).
- `suggestLevel` writes `levelSuggestion`, per [Level suggestion](../specs/claude-integration.md#level-suggestion).
- The learner also writes the profile fields.
- From [Stage 15: Error reports](../roadmap.md#stage-15-error-reports) on, the report trigger also lowers `openReports` and raises `answeredReports`, per [Report lifecycle](../specs/error-reports.md#report-lifecycle).
- Listener billing is in the [Sources of ADR 0007](0007-data-model.md#sources). Read prices are in [Prices](../parameters.md#prices).

## Options

### Option 1: A listener on `learners/{uid}`
- Cost: at most one read for each change of the document while the app is open.
- Gain: the report counters and `levelSuggestion` stay current. A second report in one session passes the rules.
- Loss: reads grow with writes to the document.

### Option 2: One read at start
- Cost: none beyond the start read.
- Gain: no reads after the start.
- Loss: a second report in one session sends stale counters and fails the rules. Only more code that applies own writes to the read copy avoids that.
- Loss: a level suggestion and a change from another device show only at the next start.

## Decision
Use option 1.
The report batch needs the stored counters, and the learner raises them during a session.
A listener keeps them current, so each report in a session passes the rules.
It also shows a new `levelSuggestion` without a restart.
The current listener set is in [Delta loading](../specs/data.md#delta-loading).

## Consequences
- Positive: the report form holds the stored counters while the app is online.
- Positive: a level suggestion and a change from another device show at once.
- Positive: the app needs no code that applies own writes to a read copy.
- Negative: changes of `learners/{uid}`, by the learner on any device or by a function, cost at most one read per change.
- Negative: a disconnect over the listener limit of [Vendor limits](../parameters.md#vendor-limits) bills a read again.
