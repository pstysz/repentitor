# 0001. Record architecture decisions

## Status
Accepted

Date: 2026-11-04

## Context
Architecture decisions need a durable record of their reasons.
A later reader must see why a choice was made and what was rejected.
Pull request threads and commits scatter this information.

## Options

### Option 1: No records
- Cost: none.
- Gain: no upkeep.
- Loss: reasons live only in pull requests and commits, which are hard to find.

### Option 2: One running log in `docs/architecture.md`
- Cost: low, one file to edit.
- Gain: everything sits in one place.
- Loss: the file grows without bound and edits blur the history of each decision.

### Option 3: One ADR file per decision
- Cost: a short file per decision.
- Gain: each decision is small, linkable and has its own status.
- Loss: more files to keep consistent.

## Decision
Record each architecture decision as a short Markdown ADR in `docs/adr/`.
Name files `NNNN-kebab-title.md` and use the sections of `0000-template.md`.
The body is immutable after acceptance.
The status values are `Proposed`, `Accepted` and `Superseded by NNNN`.
A new ADR supersedes an old one and changes only the old status line.
The old `Date:` line stays.
`docs/architecture.md` links to ADRs and does not repeat their rationale.

## Consequences
- Positive: each decision has a stable link, a status and a recorded set of alternatives.
- Positive: changes of direction stay visible through superseding ADRs.
- Negative: every architecture decision needs a short write-up before or with its change.
