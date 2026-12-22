# Glossary

Terms of this project, one entry each. An `Avoid:` line names a synonym that causes confusion.
Where each term is stored is in [ADR 0007](adr/0007-data-model.md). How sources become lessons is in [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md).

## People and accounts

- **Learner**: a person who signs up and practises English. The role is in [Roles](architecture.md#roles). The `learners/{uid}` document holds the learner's training data.
  Avoid: student, user, owner.
- **Account**: one sign-in identity with one `uid`. The `accounts/{uid}` document holds the account's settings and consents.
  Avoid: user for the `accounts/{uid}` document.
- **Operator**: the person who runs the service: the Google Cloud project, its bill and the product.
  Avoid: owner for this role.
- **Owner**: the owner of the repository, who approves its changes. The same person holds the operator role.
  Avoid: operator for this role.
- **Admin**: an account with the `admin` claim. The operator holds it.
- **Tutor**: the teacher who writes the lesson notes. The app has no tutor role.
  Avoid: author.

## Sources

- **Source**: a lesson input that a learner links. The first kind is a Doc.
  Avoid: Doc for a source in general.
- **Doc**: a Google Doc with the tutor's notes.
  Avoid: document, which means a Firestore document.
- **Section**: one part of the source text that becomes one lesson.
  Avoid: lesson for the raw text.

## Lessons

- **Lesson**: the content generated from one section: items, grammar and exercises.
- **Item**: one learnable entry of a lesson, a vocabulary entry or a correction.
  Avoid: word, which means an own word the learner adds.
- **Exercise**: a task of a lesson. It may point to an item.
- **Card**: one item, exercise or own word shown for an answer in a training session.
  Avoid: card for the stored content.
- **Library**: the app tab that holds the lesson list. From stage 6 it also holds own words and hard entries.

## Progress

- **Due entry**: an entry answered at least once whose due date has passed.
- **Entry**: one item, exercise or own word that can hold a review state. Its key identifies it in progress, the review log and reports.
- **New entry**: an entry never answered. It has no review state, or a state without a review.
- **Own word**: a word or phrase the learner adds outside the lessons.
  Avoid: item.
- **Hard entry**: an entry marked hard. It comes back within 7 days. The rules are in [ADR 0014](adr/0014-repetition-algorithm.md). Its UI label is "Tricky".
  Avoid: hard item, and Hard, which is a rating.
- **Review state**: the spaced repetition state of one entry.
  Avoid: SRS record.
- **Review log**: the record of every answer and skip, kept for later weight training. See [ADR 0014](adr/0014-repetition-algorithm.md#review-log).
  Avoid: history, which legacy uses for the last 8 answers of one entry.
- **Rating**: the FSRS grade that an answer outcome maps to. See [ADR 0014](adr/0014-repetition-algorithm.md#rating).
  Avoid: grade, score.
- **Report**: a learner's error report on one entry, stored in `learners/{uid}/reports`. See [Error reports](architecture.md#error-reports).
  Avoid: bug report, and client error, which the client error sink receives.
- **Removed entry**: an entry the learner took out of training and review. Its review state stays. Its UI label is "Removed task". See [ADR 0017](adr/0017-removal-marks.md).
  Avoid: deleted entry.

## Service

- **Service state**: the platform-wide mode `normal`, `maintenance` or `hardStop` that the budget handler and admin set. See [ADR 0008](adr/0008-claude-api-cost-guards.md#service-state).

## Work

- **Stage**: one step of the work plan in [roadmap.md](roadmap.md).
  Avoid: phase, sprint.
- **Release**: a set of stages that ends in a change for its learners. See [Releases](roadmap.md#releases).
  Avoid: release for a version that release-please tags. Call that a version.
- **Backlog**: the open issues with no stage milestone and no `harness` label. A finding goes there unless it blocks an exit criterion of its stage, per [Main session](../AGENTS.md#main-session).
  Avoid: icebox, parking lot.

## Task flow

The rules are in [Task flow](specs/task-flow.md#groups).

- **Slot**: one of `slotCap` places for a live worker of the task flow, numbered from 1.
- **Slot record**: the record of one claimed issue under the flow state.
  Avoid: slot for the record.
- **Wait record**: the slot record of a worker that gave its slot back while it waits on the owner. It keeps the question and later the answer. See [Escalate](specs/task-flow.md#escalate).
  Avoid: slot record for it.
- **Label cap**: the most slots that the issues of one tracker label hold at once, per `labelCaps`.
  Avoid: cap alone, which is `slotCap`.
- **Trusted bot**: the one GitHub bot account whose issues the flow starts, per `trustedBotId`. Its comments add no scope. See [Pick](specs/task-flow.md#pick).
- **Group**: the direct parent issue of an issue, named by its title. An issue without a parent is a group of one.
  Avoid: group for a stage or a milestone.
- **Turn**: the right of a group to start its issues. At most `activeGroups` groups hold one.
  Avoid: turn alone for the turn end of a session or for the `turns` count.
- **Home slot**: the first slot of a group with a turn. Each further slot is borrowed and returns at its release.
- **Owner action**: an open issue that the owner can act on now, per [Proposal](specs/task-flow.md#proposal). It may block no other issue.
- **Owner queue**: the entries that only the owner can act on: a failed deploy job, an open approval, a stored question, an owner action and an unowned open PR with no failed check. See [Owner queue](specs/task-flow.md#owner-queue).
  Avoid: inbox.
- **Free-slot spell**: the ticks from a free slot with no ready issue to the next ready issue.
- **Proposal**: the ranked owner actions of one free-slot spell.
- **Config layer**: one source of task flow config values: the defaults, the project file, the user file or the local file. See [Config](specs/task-flow.md#layers).
  Avoid: level, tier.
- **Config scope**: `project` or `user`. It says which config layers may set a key.
  Avoid: scope alone, which names the Scope section of an issue.
- **Effective config**: the values of all config layers merged and validated.
