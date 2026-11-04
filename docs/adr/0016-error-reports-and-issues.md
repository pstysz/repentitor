# 0016. Error reports and GitHub issues

## Status
Accepted

Date: 2026-11-04

## Context
Learners will report wrong exercises and bugs.
The GitHub repository is public, so reports must not leak personal data or attract spam.

## Options

### Option 1: Automatic issues from every report
- Cost: little work.
- Gain: fast triage.
- Loss: spam from strangers in a public repository.

### Option 2: Copy learner text into issues
- Cost: little work.
- Gain: full context for the fix.
- Loss: personal data becomes public.

### Option 3: Reports in the database with an approval queue
- Cost: a trigger, a queue and an admin screen.
- Gain: content fixes are automatic and code issues are gated.
- Loss: the admin must review the queue.

## Decision
A report is a document under the learner's content.
A Firestore trigger processes it.
The model returns a schema-validated patch, which is applied to the learner's content.
A report that needs code goes to an approval queue.
The admin creates the issue from `bug.md` or rejects it.
The issue carries only ids, category and exercise type.

## Consequences
- Positive: no spam and no personal data in the public repository.
- Positive: content errors can be fixed without code.
- Negative: the admin must clear the queue.
- Negative: an issue holds less context than the original report.
