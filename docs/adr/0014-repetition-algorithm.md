# 0014. Repetition algorithm

## Status
Accepted

Date: 2026-11-23

## Context
This ADR supersedes [ADR 0012](0012-repetition-algorithm.md).
It changes the skip rule and, through #260, the hint rows. The owner decided in the #220 mockup review that a skip has no penalty.
It stayed Proposed until the [Stage 4](../roadmap.md#stage-4-app-mvp) exit checks in #237, because #260 revised the hint rows in place.

The repetition algorithm decides when each item, exercise and own word comes back.
It fixes the shape of the entry state of ADR 0007, the legacy mapping and the box-based stats.
Values are as of the `Date:` line, and current values are in [Models and versions](../parameters.md#models-and-versions), [Measured sizes](../parameters.md#measured-sizes) and [Project limits](../parameters.md#project-limits) of the parameter table.

Facts of the legacy app, from [legacy-app.md](../legacy-app.md):
- Leitner boxes 0 to 6 with intervals of 0, 1, 3, 7, 16, 35 and 90 days.
- A correct answer moves up one box. A wrong answer goes to box 0. A typo or a hinted answer keeps the box.
- A hard entry stays at box 3 or lower, so its interval is at most 7 days.
- Each entry keeps its last 8 answers. No full answer log exists.
- Stats store a box histogram per day. "Mastered" counts entries with an interval of at least 7 days.

The learner types each answer, so answer checking gives the outcome. The learner never rates own recall.

Facts of `ts-fsrs` 6.0.0, released on 2026-10-28:
- It implements FSRS-3 to FSRS-7 and defaults to FSRS-7.
- It schedules for a desired retention and caps intervals with a maximum interval.
- It ships default weights per model version. Weight training needs a separate package and full review logs.
- It requires Node 24 or newer. Cloud Run functions run Node 24 as GA until 2028-04-30.
- Firebase CLI 15.35.0 deploys `nodejs24` as GA. The Firebase guide still lists Node 22 as the newest.

## Options

### Option 1: Port the Leitner boxes
- Cost: low. The legacy code ports one to one.
- Gain: stats, mapping and the cutover check stay as they are.
- Loss: fixed intervals ignore how well each entry is remembered, and no setting targets a retention.

### Option 2: FSRS with default weights and no answer log
- Cost: a lossy legacy mapping and new interval-based stats.
- Gain: per-entry stability and difficulty, and a retention target.
- Loss: weights can never be trained, because no answer history exists.

### Option 3: FSRS with default weights and a review log from the first answer
- Cost: option 2 plus one more write per answer and the log storage.
- Gain: option 2, and a log that later weight training can read.
- Loss: more writes, storage and backup volume, see the bounds below.

## Decision
Use option 3.
FSRS adapts each interval to the entry, and the log keeps per-learner training possible without a later data model change.
The [Core logic stage spec](../specs/core-logic.md#scheduler) holds the mechanisms and tests.

### Scheduler
- `ts-fsrs` 6 with the FSRS-7 model, its default weights and a desired retention of 0.9.
- Fuzz is on, so entries answered together do not fall due together.
- An entry marked hard has an interval of at most 7 days, as in the legacy app.
- Only `packages/core` imports `ts-fsrs`. The app and functions call `packages/core`.
- The repository and the functions runtime use Node 24.

### Rating
| Answer outcome | Rating |
|---|---|
| wrong, or an accepted answer after more letters or Describe | Again |
| typo without a hint, or an accepted answer after the first letters only | Hard |
| correct, including an accepted alternative, without a hint | Good |

Easy is not used, because a typed answer gives no signal for it.

A skip is not a review. It leaves the entry state unchanged. The log keeps a skip record without a rating.

FSRS has no rating that keeps the state.
Hard is a passing rating and raises stability. A typo without a hint is unaided recall with a spelling slip, so it stays Hard.
First letters within half the letters leave the recall to the learner, so an accepted answer after them stays Hard, even with a typo.
First letters above half the letters count as more letters.
An answer after more letters or Describe is not unaided recall, so it rates as a lapse, even with a typo.
Entries hinted with more letters or Describe return sooner than in the legacy app, where the box stayed.
The log keeps the outcome, so a later re-rating stays possible.

### Legacy mapping
- Each mapped entry keeps its legacy due date.
- Stability starts at the interval of the legacy box. Box 0 maps to the new or relearning state.
- A legacy hard entry keeps its due date. The 7-day cap applies from its next answer, as in the legacy app.
- Difficulty comes from the legacy error rate, with the default for entries with few answers.
- The last 8 legacy answers of each entry enter the review log with the ratings above.
- Legacy answers carry no hint, because the legacy app saved a hinted answer as `typo`. A legacy `typo` maps to Hard.
- Legacy saved a skip as `wrong`. The import cannot tell it from a wrong answer, so it maps to Again.
- The entry state keeps its last 8 answers, because the hard-entry rules read them and no start reads the log.

### Review log
- Each answer or skip appends one record per entry it touches to the learner's review log.
- A skip record has no rating. The replay drops it.
- Records never change. A correction appends a record that names the corrected one.
- The app never reads the log at start. Export, deletion and restore cover it.
- Replaying the log rebuilds the memory state of an entry after a model or weights change: stability, difficulty, reps and lapses.
- The replay does not reproduce fuzzed due dates or the hard flag.
- The log of a mapped entry starts at the import, because it holds only the last 8 legacy answers.
- A model change re-runs the legacy mapping on the final legacy export of the cutover. It then replays only the records written after the import. The imported records are skipped.
- The layout and the write rules are in [ADR 0007](0007-data-model.md#layout).

### Stats
- "Mastered" counts entries with a scheduled interval of at least 7 days.
- The box histogram becomes an interval histogram with the legacy box limits as bucket edges.

## Consequences
- Positive: intervals follow each entry's memory state, and retention is one setting.
- Positive: the cutover due-count check of [migration.md](../migration.md#cutover) still holds, because due dates survive the mapping.
- Positive: the log allows weight training later without a data model change.
- Positive: one package owns the scheduler, so a model change touches only `packages/core` and the memory state of the stored entries, which the replay rebuilds.
- Positive: a skip no longer lowers stability, so skipping a card does not bring it back sooner.
- Negative: skip records add log writes with no scheduling value.
- Negative: the review log adds 100 writes a day per active learner and about 3.2 MiB per one-year learner. The totals are in the [bounds of ADR 0007](0007-data-model.md#bounds).
- Negative: at 75 learners, writes reach 19,500 a day, near the free 20,000, per [Cost at scale](../parameters.md#cost-at-scale). The design capacity is about 36 typical learners, per the 2026-11-20 amendment of [ADR 0008](0008-claude-api-cost-guards.md#amendments).
- Negative: the legacy mapping is lossy. Stability and difficulty are estimates until the entry is reviewed again. Legacy hinted answers map to Hard, because legacy saved them as `typo`.
- Negative: stats keep the legacy counters but not the box histogram.
- Negative: `ts-fsrs` 6 is a recent major version and needs Node 24.
- Follow-up: weight training is a later decision. It needs the binding package, which is outside the [stack](../architecture.md#stack).
- Follow-up: a change of model version or weights needs a new ADR.

## Sources
- https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md (model versions, `DefaultScheduler`, desired retention, maximum interval, fuzz, review log)
- https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/binding/README.md (weight training from review logs)
- https://www.npmjs.com/package/ts-fsrs (version 6.0.0, release date, MIT license, Node 24 engine)
- https://cloud.google.com/functions/docs/runtime-support (Node 24 runtime and its deprecation date)
- https://github.com/firebase/firebase-tools/blob/master/src/deploy/functions/runtimes/supported/types.ts (`nodejs24` GA in the Firebase CLI)
- https://firebase.google.com/docs/functions/manage-functions (the Firebase guide's Node version list)
- https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm (Hard is a passing rating, Again a lapse)
