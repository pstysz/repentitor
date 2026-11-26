---
name: close-stage
description: Use when every issue of a stage milestone is closed. Checks the exit criteria, shrinks the stage in the roadmap and closes the milestone.
---

# Close a stage

## Steps

1. Read the stage's exit criteria in `docs/roadmap.md`.
2. A `reviewer` agent gives one verdict per criterion.
3. A `not met` criterion becomes an issue before the stage closes.
4. Shrink the stage section in `docs/roadmap.md` to its outcome and links, per the stage rules there. This goes in a docs PR.
5. Check the milestone's cleanup issues whose trigger is the stage close.
6. Run `ponytail-audit` in a new `general-purpose` agent that makes no edits.
7. Read the backlog: `gh issue list --state open --search no:milestone --json number,title,labels`. Show the owner a table with one row per backlog issue and per audit finding. Each row proposes one action: the milestone of a later stage, the backlog, or close. A finding proposed for close gets no issue. One question that follows `ask-owner` approves the table. Harness work stays without a milestone, per the stage rules.
8. Close the milestone: `gh api -X PATCH repos/<owner>/<repo>/milestones/<number> -f state=closed`.
