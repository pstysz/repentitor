# 0001. Record architecture decisions

## Status
Accepted

Date: 2026-11-05

## Context
Architecture decisions need a durable record of their reasons.
A later reader must see why a choice was made and what was rejected.
Pull request threads and commits scatter this information.
Many decisions are cheap to change and have no real alternative.
A record per such decision adds files that must stay consistent.
Before the first application code exists, no code depends on a decision yet.

## Options

### Option 1: No records
- Cost: none.
- Gain: no upkeep.
- Loss: reasons live only in pull requests and commits, which are hard to find.

### Option 2: One running log in `docs/architecture.md`
- Cost: low, one file to edit.
- Gain: everything sits in one place.
- Loss: the file grows without bound and edits blur the history of each decision.

### Option 3: One immutable ADR for every architecture decision
- Cost: a short file per decision, including small ones.
- Gain: each decision is small, linkable and has its own status.
- Loss: many files to keep consistent, and an early mistake needs a superseding ADR.

### Option 4: An ADR only for decisions that are hard to reverse, revisable until code exists
- Cost: a judgement per decision on whether it needs an ADR.
- Gain: few records, each about a choice that is costly to undo.
- Loss: smaller decisions have no status of their own.

## Decision
Use option 4.
An ADR records a decision that is hard to reverse and has real alternatives.
Other decisions go into `docs/architecture.md`, each with its reason.
Name files `NNNN-kebab-title.md` and use the sections of `0000-template.md`.
The status values are `Proposed`, `Accepted` and `Superseded by NNNN`.
Until the first application code merges in the "Core logic" stage, an ADR may be revised in place, removed or renumbered.
The records were renumbered on 2026-11-05.
From that merge on, an ADR keeps its number and file name, and the body of an accepted ADR is immutable.
A new ADR supersedes an old one and changes only the old status line. The old `Date:` line stays.
`docs/architecture.md` links to ADRs and does not repeat their rationale.

## Consequences
- Positive: each costly decision has a status and a recorded set of alternatives.
- Positive: from the first application code merge, each ADR has a stable link.
- Positive: changes of direction after the first code stay visible through superseding ADRs.
- Positive: early mistakes are fixed in place, before any code depends on them.
- Negative: an edit before the first code leaves its history only in git.
- Negative: a link to an ADR made before that merge can break through a renumbering.
- Negative: the line between an ADR and an entry in `docs/architecture.md` is a judgement call.
