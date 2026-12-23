---
name: close-stage
description: Use when a stage has a spec with an Order of work, each section of it that holds work of the stage is covered by an issue and every issue of its milestone is closed. Checks the exit criteria, shrinks the stage in the roadmap and closes the milestone.
---

# Close a stage

## Earlier run

A stage can need more than one run. The close record is each comment that starts with `Stage close:` on the exit checks issue of the stage. A stage without that issue keeps it on the lowest-numbered issue of its milestone.

Do this before any agent starts:

1. Read that issue with [Issue read](../flow/skills/start-issue/SKILL.md#issue-read). Read the open PRs and `git worktree list`. Step 4 continues in a worktree or an open PR that an earlier run of this close left. It opens no second one.
2. Without a close record, run every step below.
3. With a close record, run only what it leaves open:
   - Steps 1 to 4 do not run again once the stage section is shrunk on `origin/main`.
   - Step 2 covers the criteria that were not met, and those whose proof changed in `git diff <last checked commit> origin/main`.
   - Step 6 does not run again after a table is approved.
   - An approved table is final. First apply each row that is not applied yet. For a finding row with a milestone, search the open and closed issues and create its issue only when none covers it. Then step 7 shows only backlog issues created after that table that need a milestone or a close. Without such a row it asks nothing.

## Steps

1. Read the stage's exit criteria in `docs/roadmap.md`.
2. A `reviewer` agent gives one verdict per criterion. Post the verdicts and the checked commit as a close record.
3. A `not met` criterion becomes an issue before the stage closes. Each issue this skill creates has a Done when that follows [Machine load](../flow/skills/start-issue/SKILL.md#machine-load) of `flow:start-issue`.
4. Once every criterion is met, shrink the stage section in `docs/roadmap.md` to its outcome and links, per the stage rules there. This goes in a docs PR.
5. Check the milestone's cleanup issues whose trigger is the stage close.
6. Run `ponytail-audit` in a new `general-purpose` agent that makes no edits.
7. Read the backlog: `gh issue list --state open --search no:milestone --limit 500 --json number,title,labels`. Show the owner a table with one row per backlog issue and per audit finding. The row of a backlog issue proposes one action: the milestone of a stage whose exit criterion it blocks, the backlog, or close. The row of a finding proposes the milestone of a stage whose exit criterion it blocks, or close. A finding proposed for close gets no issue. One question that follows `ask-owner` approves the table. Post the table and the answer as a close record. After the approval, apply each row: create an issue with its milestone for a finding that has one, set the milestone of a backlog issue with `gh issue edit <N> --milestone "<title>"` and close a backlog issue with `gh issue close <N>`. Harness work stays without a milestone, per the stage rules.
8. Close the milestone only when it holds no open issue: `gh api -X PATCH repos/<owner>/<repo>/milestones/<number> -f state=closed`. A milestone with an open issue stays open and the skill ends here.
