# 0019. Reminder schedule

## Status
Proposed

Date: 2026-11-30

## Context
This ADR extends [Layout](0007-data-model.md#layout) and [Invariants](0007-data-model.md#invariants) of ADR 0007.
The rest of ADR 0007 stays in force.
It stays Proposed until the [App complete stage](../roadmap.md#stage-6-app-complete) meets its exit criteria, because a reminder on real devices proves it.

A learner picks weekdays and a time for a study reminder, in the account timezone.
A scheduled function sends the push. No signal tells it which learner's time has come, so it must find them itself.
The Firestore free quota is 50,000 reads a day for the whole project, per [Prices](../parameters.md#prices).
App starts and sync share it.
Cloud Scheduler bills per job, not per run, and the job count is fixed in [Project limits](../parameters.md#project-limits).

## Options

### Option A: A next reminder time in the account
- Cost: the reminder function writes one field of `accounts/{uid}`, which ADR 0007 gives to the learner.
- Gain: each run reads only the accounts whose time has passed. A run with none bills 2 reads, `platform/config` and the empty query, so 576 a day at a 5-minute check.
- Gain: a sent push adds a few reads of its own account, listed in the stage spec.
- Loss: the field has two writers, the app and the function.

### Option B: A scan of every account with reminders on
- Cost: no new field and no function write.
- Gain: the simplest function.
- Loss: reads grow with learners. At a 5-minute check: 5,760 a day at 20 learners, 21,600 at 75 and 28,800 at 100.

### Option C: One Cloud Tasks task per reminder
- Cost: each settings change cancels and replaces a task.
- Gain: a reminder fires at its exact minute.
- Loss: the most code. A lost or duplicate task after fast edits sends no push or two.

## Decision
Use option A.
Its idle reads are fixed, and its other reads grow with the pushes sent, not with the learners who have reminders on. It needs no queue.
The [App complete stage spec](../specs/app-complete.md#reminder-function) holds the function steps.

### Invariants
- `accounts/{uid}.reminders.nextAt` holds the next reminder time in epoch milliseconds. It exists only while `reminders.on` is true.
- The app and the function compute it with one function in `packages/core`, from the reminder settings, the account timezone and the current time.
- The app writes it with the whole `reminders` map. The function writes only `reminders.nextAt` and removes rejected ids from `pushTokens`.
- The function advances `nextAt` and removes rejected ids in one transaction.
- When the learner changed `reminders.on`, `time` or `days` after the function's query, the learner's `nextAt` wins. A write of another account field does not stop the advance.
- The function only updates, so it never creates `accounts/{uid}`. It skips an account without `learners/{uid}`, per [Deletion](0011-privacy-and-data-rights.md#deletion) of ADR 0011.

### Bounds
- The time picker steps by the interval of the [Reminder check](../parameters.md#project-limits), 5 minutes on this date, so a reminder fires in the run of its minute.
- A `nextAt` older than the [stale reminder limit](../parameters.md#project-limits) advances without a push. A paused job therefore never sends a burst of old reminders.
- The account listener of the app fires once for each advance of `nextAt`.

## Consequences
- Positive: the idle read cost of reminders does not depend on the learner count.
- Positive: the app shows the next reminder from the stored value.
- Negative: `accounts/{uid}` gets a second writer for one field.
- Negative: reminder times are limited to the steps of the check.
