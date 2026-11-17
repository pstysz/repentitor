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
ADRs also hold numbers: prices, limits, model ids and measured sizes.
These numbers change with code and with vendors.
A full freeze of the ADR body turned each number change into an exception.
The first exception came on 2026-11-16, the day the freeze began.
PR #47 revised ADR 0007 in place to change its entry size.
PR #50 revised its restore merge rule in place.

## Options
Options 1 to 4 set which decisions get an ADR.
Options 5 to 7 set how an accepted ADR changes.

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

### Option 4: An ADR only for decisions that are hard to reverse
- Cost: a judgement per decision on whether it needs an ADR.
- Gain: few records, each about a choice that is costly to undo.
- Loss: smaller decisions have no status of their own.

### Option 5: A fully immutable body
- Cost: a superseding ADR for every change, numbers included. This was the rule from the first application code merge.
- Gain: the text of an accepted ADR never changes.
- Loss: a new ADR per price or size change, or silent exceptions.

### Option 6: Free edits, history only in git
- Cost: none beyond the edit.
- Gain: each ADR shows current text and numbers.
- Loss: a reader cannot tell what was decided from what was later changed. Links point at changing text.

### Option 7: Immutable decision, dated numbers, one parameter table
- Cost: one more file and a link per number.
- Gain: decisions stay stable. Numbers have one current home. Dated amendments record later facts.
- Loss: a number in an ADR ages, and its current value sits in another file.

## Decision
Use option 4 for which decisions get an ADR and option 7 for how an accepted ADR changes.
Option 7 keeps each decision stable and lets a number change without a new ADR.
An ADR records a decision that is hard to reverse and has real alternatives.
Other decisions go into `docs/architecture.md`, each with its reason.
Name files `NNNN-kebab-title.md` and use the sections of `0000-template.md`.
The status values are `Proposed`, `Accepted` and `Superseded by NNNN`.
The records were renumbered on 2026-11-05.

### Lifecycle
- An ADR keeps its number and file name.
- Until the merge that closes issue #69, an ADR may still be revised in place.
- From that merge on, the Decision and Options of an accepted ADR are immutable. A changed decision needs a new ADR that supersedes the old one.
- An accepted ADR allows only these edits: the status line, link targets and dated amendments.
- A dated amendment goes under an `## Amendments` section after the template sections. Each entry starts with its date. It records a later fact, such as a new measured value. It never changes the decision or the options.
- A number in an ADR describes the state on its `Date:` line, or on the date of the amendment that adds it.
- Current values of prices, limits, model ids, versions and measured sizes live in one [parameter table](../parameters.md).
- A row marked `table edit` changes in the table without an ADR. A row marked `new ADR` needs a superseding ADR once its ADR is accepted. A proposed ADR is still revised in place.
- An ADR whose decision a later stage must prove stays Proposed until that stage meets its exit criteria in [roadmap.md](../roadmap.md).
- A superseding ADR changes only the old status line. The old `Date:` line stays.
- `docs/architecture.md` links to ADRs and does not repeat their rationale.

## Consequences
- Positive: each costly decision has a status and a recorded set of alternatives.
- Positive: from the merge that closes issue #69, links to an accepted ADR and its sections stay stable.
- Positive: changes of direction stay visible through superseding ADRs.
- Positive: a number changes without a new ADR.
- Negative: a reader of an ADR finds the current value only in the parameter table.
- Negative: an edit before the merge that closes issue #69 leaves its history only in git.
- Negative: the line between an ADR and an entry in `docs/architecture.md` is a judgement call.
