# Core Scheduler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the FSRS scheduler, the entry state, the review log record, the legacy mapping with its fixture, and answer checking to `packages/core`.

**Architecture:** `packages/core/src/srs/` wraps `ts-fsrs` and is the only place that imports it. Core functions are pure. They take `now` and every id as inputs and pass times as epoch milliseconds. `packages/core/src/legacy/` maps legacy review states through the `srs/` API. `packages/core/src/answer/` ports the legacy answer checking.

**Tech Stack:** TypeScript 7, `ts-fsrs` 6.0.0 (FSRS-7), Vitest 5, Biome 2.6.6, knip 6.

**Spec:** `docs/superpowers/specs/stage-1-core-logic.md`, row 4 of Pull requests, sections Scheduler, Entry state, Legacy mapping, Review log record and Answer checking. Issue #42.

## Global Constraints

- Code, comments, tests and fixtures in English. No comments except for a hack.
- Subagents never commit. Each task ends by reporting its changed files. The main session commits.
- `npm run check` passes after every task.
- Core imports nothing from Firebase and nothing from Node. Only files under `packages/core/src/srs/` import `ts-fsrs`.
- Core functions never call `Date.now()`, `Math.random()` or `crypto`. The caller passes `now` and every `reviewId`.
- Times cross the core boundary as epoch milliseconds. Only `srs/` converts them to `Date`.
- A name gets `export` only in the task where another file first imports it. A test counts as an importer. knip reports an export used only in its own file.
- `packages/core/src/index.ts` re-exports only names that a test of the same task imports through it. knip reports any other re-export, types included.
- Tests are deterministic. Each uses a fixed `now`. The fuzz seed is `cardId` plus `reps`, and `cardId` is the entry key, so a fixed key and state give a fixed due date.
- Test constants: `NOW = Date.parse('2026-11-16T10:00:00Z')`, `DAY = 86_400_000`.
- A measured value in a test that differs at run time is a stop. Report it. Do not edit the expected value.

## Facts

Spec and ADR:
- `documented: docs/superpowers/specs/stage-1-core-logic.md:25-38` scheduler rules: `DefaultScheduler()` with FSRS-7, `desiredRetention` 0.9, `enableFuzz` on, created once and passed in, `review(scheduler, state, outcome, now)`, exercise plus linked item, generated card, override, 7-day hard cap, epoch ms.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:42-48` entry state: the installed card fields plus `v`, `recent` (last 8 `{t, o}`) and `hard`. Every field is present. Full entry measured on the fixture against ADR 0007.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:54-69` legacy mapping table and the fixture cases.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:73-83` review log record fields `k`, `t`, `g`, `o`, `ms`, `fix`, keyed by `reviewId`.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:87-88` answer checking follows `docs/legacy-app.md:26-33`. Tests cover each verdict, both typo lengths and both strict flags.
- `documented: docs/adr/0012-repetition-algorithm.md:58-64` rating: wrong or skip is Again, typo or hint is Hard, correct or alt is Good. Easy is unused.
- `documented: docs/adr/0012-repetition-algorithm.md:69` a legacy hard entry keeps its due date. The cap applies from its next answer.
- `documented: docs/superpowers/specs/stage-3-data.md:109` every field is present in every entry state.
- `documented: docs/superpowers/specs/stage-3-data.md:224-225` `v` is the entry shape version. Code validates it on read.
- `documented: docs/roadmap.md:50-51` the mapping test passes on the fixture and shows every mapped entry keeps its legacy due date.
- `documented: docs/architecture.md:115` `ts-fsrs` 6 is in the stack.
- `documented: docs/adr/0007-data-model.md:176` a progress document is about 13.5 KB for 45 entries, so about 300 bytes an entry. ADR 0007 names no size unit.
- `documented: docs/adr/0001-record-architecture-decisions.md:44-46` ADRs are revisable in place until the first application code merges. Then an accepted body is immutable.

Legacy code:
- `documented: app/index.html:289` `BOX_DAYS = [0, 1, 3, 7, 16, 35, 90]`.
- `documented: app/index.html:369-378` `nextSrs`: due is `now + days * DAY - 3600000`, or `now` after wrong. `right` counts every outcome except wrong. `history` keeps the last 8 `{t, o}`. `updatedAt` is `now`.
- `documented: app/index.html:835-836` the stored outcome is `correct` for correct and alt, `typo` for typo and for a hinted correct answer, else `wrong`.
- `documented: app/index.html:840-852` an answer reviews `srsKey` (the linked item) and the exercise entry, then runs auto-removal on `hardKeyOf(c)` only.
- `documented: app/index.html:855-867` the override reruns `nextSrs(prevSrs, "correct")` for `srsKey` only.
- `documented: app/index.html:953` `hardKeyOf(c)` is `c.origKey || c.key`, the card's own entry.
- `documented: app/index.html:962-965` `capHard` caps a hard entry above box 3 at `updatedAt + 7 d - 1 h`.
- `documented: app/index.html:966-970` suggestion: not hard, and at least 3 `wrong` in `history` after `hard.at`.
- `documented: app/index.html:978-985` auto-removal: the last 3 are `correct`, the first is not before `hard.at`, each gap is at least `3 * DAY - 3 * 3600000`. It sets `{state: "off", at: now, auto: true}`.
- `documented: app/index.html:1036` a generated card has `srsKey: x.k`, the hard entry it came from, which may be an exercise or own word key.
- `documented: app/index.html:1391` the legacy backup holds `srs` and `hard` maps keyed by entry key, with `schemaVersion: 1`.
- `documented: app/index.html:1525-1531` keys are `{lessonId}:{itemId}`, `{lessonId}:ex:{exerciseId}` and `own:{wordId}`.
- `documented: app/index.html:820` a choice exercise compares the picked option with `===`. `docs/legacy-app.md` does not list it.

ts-fsrs 6.0.0, scratch install, probe scripts run with `node <probe> <ts-fsrs dist/index.mjs>`:
- `measured: probe -> Rating {"Manual":0,"Again":1,"Hard":2,"Good":3,"Easy":4} State {"New":0,"Learning":1,"Review":2,"Relearning":3}`. So the log `g` equals the library rating number.
- `measured: probe -> newCard({ now, cardId: 'L01:i1' })` keeps the given `cardId`. A number `cardId` is also accepted.
- `measured: probe -> new 'L01:i1' + Good at NOW` gives state 2, scheduleStatus `review`, stability 3.9221, stabilityFast 3.13768, difficulty 3.53072398, scheduledDays 6, reps 1, dueAt `2026-11-22T10:00:00Z`.
- `measured: probe -> new 'L01:i1' + Again at NOW` gives state 1, scheduleStatus `learning`, stability 0.1104, stabilityFast 0.08832, difficulty 6.1686, dueAt NOW + 1 min.
- `measured: probe -> new 'L01:i1' + Hard at NOW` gives stability 2.2395, stabilityFast 1.7916, difficulty 5.26127831.
- `measured: probe ->` the Good card above, then Again at NOW + 4 d, gives state 3, scheduleStatus `learning`, lapses 1, difficulty 8.76766248, dueAt + 600000 ms.
- `measured: probe ->` a built review card `'L01:i2'` (stability 35, stabilityFast 35, difficulty 5, lastReviewAt NOW - 35 d, reps 4, lapses 1) + Good at NOW gives dueAt `2027-04-20T10:00:00Z`, scheduledDays 155.
- `measured: probe ->` built cards `'L01:i3'` and `'L01:i4'` (stability 7, lastReviewAt NOW - 7 d, reps 4) + Good give dueAt `2026-12-15T10:00:00Z` and `2026-12-18T10:00:00Z`. Fuzz differs per key and repeats per input.
- `measured: probe ->` `scheduledDays` 0, 7 or 30 on the input card gives the same result. `lapses` 1 or 9 gives the same result. `reps` 0 instead of 4 moves dueAt by 3 days. `stabilityFast` 2 instead of 7 moves the next stability from 16.80 to 17.09.
- `measured:` the first-rating stabilityFast to stability ratio is 0.8 for Again, Hard and Good (0.08832 / 0.1104, 1.7916 / 2.2395, 3.13768 / 3.9221).
- `measured:` caller probe: a card passed through `JSON.parse(JSON.stringify(card))` is rejected with "Expected valid Date fields".
- `measured: grep -n seed dist/middlewares-DSIyRr_E.mjs -> 455: const seed = \`${card.cardId}${reps}\``.
- `measured: sed -n 56,63p dist/models/fsrs-7.d.mts ->` FSRS-7 bounds: difficulty 1 to 10, stability and stabilityFast 0.0001 to 36500.

Tooling, scratch trees with the repository settings:
- `measured: biome lint (2.6.6)` with a root `noRestrictedImports` for `ts-fsrs`, a `packages/core/**` override listing Firebase and `ts-fsrs`, and a `packages/core/src/srs/**` override listing Firebase only: `app/src/c.ts` and `packages/core/src/b.ts` fail on `ts-fsrs`, `packages/core/src/srs/a.ts` fails only on `firebase/app`. A later override replaces the options of an earlier one.
- `measured: tsc -b (7.0.2)` with `packages/core/tsconfig.json` unchanged: `import fixture from '../../../seed/legacy-review-state.json' with { type: 'json' }` compiles. The import is typed: assigning a number field to `string` fails with TS2322.
- `measured: knip (6.44.1)` with `includeEntryExports`: a re-export in `index.ts` that nothing imports is reported, types included. An export used only in its own file is reported. A module export that only a test imports is not.
- `measured: tsc -b (7.0.2)` with ts-fsrs 6.0.0 under the core tsconfig: `type Scheduler = DefaultScheduler<'FSRS-7'>` compiles. A mapped type that swaps `Date` for `number` on `DefaultSchedulerCard<'FSRS-7'>`, and back into `DefaultSchedulerCardInput<'FSRS-7'>`, compiles. A JSON import types `"state": "hard"` as `string`, so `'hard' | 'off'` fails with TS2322.
- `documented: biome.json:5` Biome ignores `seed/`.

Legacy answer checking, `measured:` lines 304-366 of `app/index.html` run in a scratch script. Input, accept list, flags, verdict:
- `'   '`, `['wake up']` -> `empty`. `'Wake up!'` -> `correct`. `'to wake up'` -> `correct`. `'get up'` -> `wrong`. `'get up'` with alt `['get up']` -> `alt`. `'get upp'` with that alt -> `wrong`.
- `'a deadline'`, `['deadline']` -> `correct`. `'an apple'`, `['apple']` -> `correct`.
- `'drinkk'`, `['drinks']` -> `typo`. `'deadlne'`, `['deadline']` -> `typo`. `'dedlne'`, `['deadline']` -> `wrong`. `'liev'`, `['live']` -> `wrong`.
- `'beutifull'`, `['beautiful']` -> `typo`. `'butifull'`, `['beautiful']` -> `wrong`. `'comfrtable'`, `['comfortable']` -> `typo`. `'comftble'`, `['comfortable']` -> `wrong`.
- `'I wake up at sevn.'`, `['I wake up at seven.']` -> `typo`. `'Shee goess to work by bus.'`, `['She goes to work by bus.']` -> `wrong`.
- `'deadlne'` with `strictSpelling` -> `wrong`. `'deadlne'` with `strictPunct` -> `wrong`.
- `'Yes I do'`, `['Yes, I do.']` with `strictPunct` -> `wrong`. `'Yes, I do'` with `strictPunct` -> `correct`. `'Yes I do'` without it -> `correct`.
- `"I don't know"`, `'I dont know'` and `'I don’t know'`, `['I do not know']` -> `correct`. `'ill go'`, `["I'll go"]` -> `wrong`. `'I can not swim'`, `["I can't swim"]` -> `correct`.
- `'café'`, `['cafe']` -> `wrong`. Legacy has no accent folding. `'skip'` typed, `['wake up']` -> `wrong`.
- `measured:` `seed/L01.json` and `seed/H01.json` hold no `alt` entry, no strict flag and no target word of 9 or more letters. So the answer checking tests use an inline case table.

Size:
- `measured: node entry-size.mjs -> firestore full 420, json full 572`. A full entry with 8 `recent` answers and a `hard` flag is about 420 bytes in Firestore storage size, above 300. The caller's 284 bytes excluded `recent` and `hard`.
- `documented: https://firebase.google.com/docs/firestore/storage-size` a string is UTF-8 bytes + 1, a number 8, a boolean 1, a null 1, a field name a string. A map is "calculated the same way as document size", which adds 32 bytes for a document.

## Spec vs legacy

The spec is the authority. Each row is a ruling the plan takes.

| Topic | Legacy | Spec | Ruling |
|---|---|---|---|
| Hard cap | due `updatedAt + 7 d - 1 h`, only above box 3 (`app/index.html:962-965`) | due capped at last review + 7 d (`stage-1-core-logic.md:37`) | `dueAt = min(dueAt, now + 7 * DAY)` while `hard.state` is `hard`. `scheduledDays` becomes 7 when capped |
| Override scope | recomputes `srsKey` only (`app/index.html:861-865`) | every touched entry, from its state before the answer (`:34`, `:36`) | `overrideAnswer` recomputes every target |
| Override outcome | `correct` (`:862`) | `alt`, with records whose `fix` names the corrected `reviewId` (`:35`) | outcome `alt`. New records only. The original records stay |
| Outcomes | stored `correct`, `typo`, `wrong` (`:835-836`) | `correct`, `alt`, `typo`, `hint`, `wrong`, `skip` (`:79`) | `recent` and the log keep the six values. The hard rules read alt as correct, hint as typo, skip as wrong (`:46`) |
| Entry fields | `box`, `due`, `seen`, `right`, `history`, `updatedAt` | card fields plus `v`, `recent`, `hard` (`:42`) | library field names, so `dueAt` and `lastReviewAt`, as epoch ms |
| Hard flag | separate `hard/{key}` doc, `auto` optional | `hard: {state, at, auto}` in the entry (`:62`) | `hard` is `{state, at, auto}` or `null`. `auto` is always a boolean |
| Review log | none | one record per entry per answer (`:73-83`) | `reviewAnswer` returns one record per target |
| Mapping of `typo` | a hinted correct answer was also stored as `typo` | `typo` maps to Hard (`docs/adr/0012-repetition-algorithm.md:61`) | imported `typo` stays `o: 'typo'`, `g: 2`. A legacy hint is not recoverable |
| Accept list | item cards use `accept` as stored, exercises default to `[answer]` and drop `strictSpelling` (`app/index.html:470`, `:482`) | rules of `docs/legacy-app.md:26-33` | `checkAnswer` takes the target's `accept`, `alt` and flags as given. Building them per card type is a UI concern |
| Choice exercises | exact `===` (`app/index.html:820`) | not in `docs/legacy-app.md:26-33` | out of this PR. The UI stage ports it |

## Rulings on spec gaps that users do not see

- `cardId` is the entry key. It fixes the fuzz seed and is equal on every device. `assumed:` the caller passes a stable key (not load-bearing: core treats the key as opaque, and the key format belongs to the migration).
- A never-marked entry has `hard: null`.
- A hinted correct, alt or typo answer gets outcome `hint`. A hinted wrong answer stays `wrong`. Both `typo` and `hint` rate Hard.
- `scheduledDays` of a mapped box entry is the box interval (not load-bearing: measured no effect on the next review).
- The override reviews at the original answer time and keeps its `ms`. The caller passes both.
- An imported record's `reviewId` is `${key}@${t}`.
- `v` is 1.

## Review Focus

- A state read back from Firestore is plain JSON with numbers. `review` must accept it. Task 2 tests a `JSON.parse(JSON.stringify(state))` input.
- An entry answered for the first time has no state. `reviewAnswer` must create it with `newEntry`. Task 4 tests a `null` state.
- A hard entry answered wrong keeps its relearning due date of minutes, not 7 days. Task 3 tests that the cap never raises a due date.
- A legacy history `o` outside `correct`, `typo`, `wrong` must fail loudly with the key, not map silently. Task 7 tests it.
- Two imports of the same legacy entry must give the same `reviewId`s. Task 7 tests it.

## File map

- `packages/core/src/srs/scheduler.ts`: `createScheduler`, `Scheduler`, `firstRatings`.
- `packages/core/src/srs/state.ts`: `EntryState`, `HardFlag`, `RecentAnswer`, `ENTRY_VERSION`, `newEntry`, and the internal `toCard` and `fromCard`.
- `packages/core/src/srs/outcome.ts`: `Outcome`, `LogRating`, `ratingOf`.
- `packages/core/src/srs/review.ts`: `review`, `ReviewCore`.
- `packages/core/src/srs/hard.ts`: `suggestHard`, `autoRemoveHard`, `AUTO_REMOVE_GAP`.
- `packages/core/src/srs/answer.ts`: `reviewAnswer`, `overrideAnswer` and their input types.
- `packages/core/src/log/record.ts`: `ReviewLogRecord`, `liveRecords`.
- `packages/core/src/legacy/map.ts`: `importLegacyEntry`, `LegacySrs`, `LegacyHard`.
- `packages/core/src/answer/check.ts`: `checkAnswer`, `Verdict`, `CheckTarget`, `outcomeOf`.
- `seed/legacy-review-state.json`: the legacy fixture.
- Tests sit next to each file as `*.test.ts`.

---

### Task 1: Dependency, import rule, scheduler and entry state

**Files:**
- Modify: `packages/core/package.json` (add `"dependencies": { "ts-fsrs": "6.0.0" }`), `package-lock.json`
- Modify: `biome.json:9-21` (root rule) and `biome.json:22-41` (overrides)
- Create: `packages/core/src/srs/scheduler.ts`, `packages/core/src/srs/state.ts`, `packages/core/src/srs/outcome.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/srs/state.test.ts`

**Interfaces:**
- Produces:
  - `type Scheduler = DefaultScheduler<'FSRS-7'>` and `createScheduler(): Promise<Scheduler>` with `{ desiredRetention: 0.9, enableFuzz: true }` and nothing else.
  - `ENTRY_VERSION = 1`.
  - `type RecentAnswer = { readonly t: number; readonly o: Outcome }`. Task 2 defines `Outcome`. Declare it in this task in `srs/outcome.ts` as the six-value union.
  - `type HardFlag = { readonly state: 'hard' | 'off'; readonly at: number; readonly auto: boolean }`.
  - `type EntryState`: every key of `DefaultSchedulerCard<'FSRS-7'>`, with `Date` replaced by `number` and `Date | null` by `number | null`, and `cardId: string`. Plus `v: typeof ENTRY_VERSION`, `recent: readonly RecentAnswer[]`, `hard: HardFlag | null`.
  - `newEntry(scheduler: Scheduler, key: string, now: number): EntryState` from `newCard({ now: new Date(now), cardId: key })`, with `recent: []` and `hard: null`.
  - In `state.ts`: `toCard(state)` and `fromCard(card, rest)` convert between epoch ms and `Date`. They get `export` in Task 2, when `review.ts` imports them.

- [ ] **Step 1: Write the failing tests** in `state.test.ts`
  - `newEntry holds every card field and the entry fields`: `Object.keys(newEntry(s, 'L01:i1', NOW)).sort()` equals `['cardId', 'difficulty', 'dueAt', 'hard', 'lapses', 'lastReviewAt', 'learningStep', 'reps', 'recent', 'scheduleStatus', 'scheduledDays', 'stability', 'stabilityFast', 'state', 'v'].sort()`. No value is `undefined`.
  - `newEntry uses the key as cardId and epoch ms`: `cardId` `'L01:i1'`, `dueAt` `NOW`, `lastReviewAt` `null`, `state` 0, `v` 1, `hard` `null`.
  - `EntryState keys match the installed card type`: `expectTypeOf<keyof EntryState>().toEqualTypeOf<keyof DefaultSchedulerCard<'FSRS-7'> | 'v' | 'recent' | 'hard'>()`.
  - `createScheduler` is imported through `../index.ts`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/srs/state.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Install** with `npm install ts-fsrs@6.0.0 --save-exact -w packages/core`. Check that `packages/core/package.json` reads `"ts-fsrs": "6.0.0"`.
- [ ] **Step 4: Implement** `scheduler.ts`, `outcome.ts` (type only), `state.ts`. Re-export `createScheduler`, `newEntry`, `ENTRY_VERSION` and the types from `index.ts`.
- [ ] **Step 5: Add the import rule** in `biome.json`:
  - Root `linter.rules.style.noRestrictedImports`: `paths: { "ts-fsrs": "Only packages/core/src/srs imports ts-fsrs." }`.
  - The `packages/core/**` override adds the same `ts-fsrs` entry to its `paths`.
  - A new last override for `packages/core/src/srs/**` repeats the full Firebase `paths` (`firebase`, `firebase-admin`, `firebase-functions`) and the `firebase/*` pattern, without `ts-fsrs`.
- [ ] **Step 6: Prove the rule.** Add `import { Rating } from 'ts-fsrs';` to `packages/core/src/index.ts`. Run `npx biome lint packages/core/src/index.ts`. Expected: `lint/style/noRestrictedImports` with the message above. Remove the line.
- [ ] **Step 7: Run** `npm run check`. Expected: PASS.
- [ ] **Step 8: Report** the changed files.

### Task 2: `review` with the rating table and `recent`

**Files:**
- Modify: `packages/core/src/srs/outcome.ts`
- Create: `packages/core/src/srs/review.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/srs/review.test.ts`

**Interfaces:**
- Consumes: Task 1 `Scheduler`, `EntryState`, `newEntry`, `toCard`, `fromCard`.
- Produces:
  - `type Outcome = 'correct' | 'alt' | 'typo' | 'hint' | 'wrong' | 'skip'`.
  - `type LogRating = 1 | 2 | 3` and `ratingOf(outcome: Outcome): LogRating`.
  - `type ReviewCore = { readonly k: string; readonly t: number; readonly g: LogRating; readonly o: Outcome }`.
  - `review(scheduler: Scheduler, state: EntryState, outcome: Outcome, now: number): { state: EntryState; record: ReviewCore }`. `k` is `state.cardId`. `recent` appends `{ t: now, o: outcome }` and keeps the last 8. `v` and `hard` pass through. Task 3 adds the cap.

- [ ] **Step 1: Write the failing tests**
  - `maps each outcome to its rating`: `it.each` `correct` 3, `alt` 3, `typo` 2, `hint` 2, `wrong` 1, `skip` 1.
  - `first correct answer schedules six days`: `review(s, newEntry(s, 'L01:i1', NOW), 'correct', NOW).state` has `state` 2, `scheduleStatus` `'review'`, `stability` 3.9221, `stabilityFast` 3.13768, `difficulty` 3.53072398, `scheduledDays` 6, `reps` 1, `lastReviewAt` `NOW`, `dueAt` `Date.parse('2026-11-22T10:00:00Z')`.
  - `a wrong answer four days later relearns`: review that state with `'wrong'` at `NOW + 4 * DAY`. Expect `state` 3, `scheduleStatus` `'learning'`, `lapses` 1, `difficulty` 8.76766248, `dueAt` `NOW + 4 * DAY + 10 * 60_000`.
  - `typo and hint rate Hard`: from `newEntry`, `'typo'` and `'hint'` each give `stability` 2.2395, `difficulty` 5.26127831.
  - `returns the record core`: `record` equals `{ k: 'L01:i1', t: NOW, g: 3, o: 'correct' }`.
  - `keeps the last 8 answers`: nine reviews one day apart. `recent` has length 8. Its first `t` is the second answer's time. Its last `o` is the ninth outcome.
  - `accepts a state read back as JSON`: `review(s, JSON.parse(JSON.stringify(state)), 'correct', NOW + 6 * DAY)` returns without throwing and equals the result for `state`.
  - `fuzz is fixed per key`: built review states `'L01:i3'` and `'L01:i4'` (stability 7, stabilityFast 7, difficulty 5, `lastReviewAt` `NOW - 7 * DAY`, `dueAt` `NOW`, reps 4, lapses 1, state 2, scheduleStatus `'review'`, scheduledDays 7, learningStep 0) reviewed `'correct'` at `NOW` give `dueAt` `Date.parse('2026-12-15T10:00:00Z')` and `Date.parse('2026-12-18T10:00:00Z')`. A second call repeats each value.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/srs/review.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `ratingOf` and `review`. Pass the library `Rating` value equal to `ratingOf(outcome)`.
- [ ] **Step 4: Run** the test file, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 3: Hard cap, suggestion and auto-removal

**Files:**
- Create: `packages/core/src/srs/hard.ts`
- Modify: `packages/core/src/srs/review.ts`, `packages/core/src/index.ts`
- Test: `packages/core/src/srs/hard.test.ts`

**Interfaces:**
- Consumes: Task 2 `review`, `Outcome`.
- Produces:
  - A local `HARD_MAX_DAYS = 7` in `review.ts`. `review` sets `dueAt = min(dueAt, now + 7 * DAY)` and then `scheduledDays = 7` when `state.hard?.state === 'hard'` and the due date was later.
  - `suggestHard(state: EntryState): boolean`. True when `hard?.state` is not `'hard'` and at least 3 `recent` answers with `o` `wrong` or `skip` have `t > (hard?.at ?? 0)`.
  - `autoRemoveHard(state: EntryState, now: number): EntryState`. When `hard.state` is `'hard'`, the last 3 `recent` have `o` `correct` or `alt`, the first of them has `t >= hard.at`, and each gap is at least `AUTO_REMOVE_GAP`, it returns the state with `hard: { state: 'off', at: now, auto: true }`. Else it returns the state unchanged.
  - `AUTO_REMOVE_GAP = 3 * DAY - 3 * 3_600_000`, exported for the test, per decision 4.
  - The answer path of Task 4 runs `autoRemoveHard`. The override path of Task 5 runs it too, per decision 6.

- [ ] **Step 1: Write the failing tests**
  - `caps a hard entry at seven days`: the built state `'L01:i2'` (stability 35, stabilityFast 35, difficulty 5, `lastReviewAt` `NOW - 35 * DAY`, reps 4, lapses 1, review state) with `hard: { state: 'hard', at: NOW - DAY, auto: false }`, reviewed `'correct'` at `NOW`. Expect `dueAt` `NOW + 7 * DAY`, `scheduledDays` 7.
  - `leaves an entry without the flag uncapped`: the same state with `hard: null` gives `dueAt` `Date.parse('2027-04-20T10:00:00Z')`, `scheduledDays` 155.
  - `leaves an off flag uncapped`: `hard.state` `'off'` gives the uncapped date.
  - `never raises a due date`: the hard state reviewed `'wrong'` keeps the library due date, which is under 7 days.
  - `suggests after three wrong answers`: `recent` with 3 `wrong` → true. 2 `wrong` and 1 `skip` → true. 2 `wrong` and 1 `hint` → false.
  - `counts only answers after the last flag change`: 3 `wrong` all before `hard: { state: 'off', at, auto: true }` → false.
  - `never suggests a hard entry`: `hard.state` `'hard'` with 3 `wrong` → false.
  - `removes the flag after three spaced correct answers`: `hard.at` `NOW`, answers `correct`, `alt`, `correct` at `NOW`, `NOW + AUTO_REMOVE_GAP`, `NOW + 2 * AUTO_REMOVE_GAP`. Expect `hard` `{ state: 'off', at: NOW + 3 * DAY, auto: true }` for `now` `NOW + 3 * DAY`.
  - `keeps the flag when a gap is short`: the same with the last gap `AUTO_REMOVE_GAP - 1` keeps `hard` unchanged.
  - `keeps the flag when an answer is a hint`: `hint` in the last 3 keeps it.
  - `keeps the flag when the run starts before the flag`: first answer `t` `hard.at - 1` keeps it.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/srs/hard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `hard.ts` and the cap in `review`.
- [ ] **Step 4: Run** the test file, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 4: Review log record and the answer path

**Files:**
- Create: `packages/core/src/log/record.ts`, `packages/core/src/srs/answer.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/log/record.test.ts`, `packages/core/src/srs/answer.test.ts`

**Interfaces:**
- Consumes: Task 2 `review`, Task 3 `autoRemoveHard`, Task 1 `newEntry`.
- Produces:
  - `type ReviewLogRecord = ReviewCore & { readonly ms: number | null; readonly fix: string | null }`.
  - `liveRecords(log: Readonly<Record<string, ReviewLogRecord>>): Record<string, ReviewLogRecord>` drops every record whose `reviewId` another record names in `fix`.
  - `type AnswerTarget = { readonly key: string; readonly state: EntryState | null; readonly reviewId: string }`.
  - `type AnswerInput = { readonly targets: readonly [AnswerTarget, ...AnswerTarget[]]; readonly outcome: Outcome; readonly now: number; readonly ms: number }`. The first target is the card's own entry. An exercise answer passes the exercise entry, then its linked item. A generated card passes only the entry it came from.
  - `type AnswerResult = { readonly states: Readonly<Record<string, EntryState>>; readonly records: Readonly<Record<string, ReviewLogRecord>> }`.
  - `reviewAnswer(scheduler: Scheduler, input: AnswerInput): AnswerResult`. Each target is reviewed from its state, or from `newEntry` when it is `null`. Each gets one record under its `reviewId` with `ms` and `fix: null`. `autoRemoveHard` runs on the first target only, as legacy `hardKeyOf`.

- [ ] **Step 1: Write the failing tests**
  - `drops a corrected record`: log `{ a: {..., fix: null}, b: {..., fix: 'a'} }` gives keys `['b']`.
  - `keeps records nobody corrects`: two records with `fix: null` stay.
  - `reviews the exercise entry and its linked item`: targets `L01:ex:L01-e01` (state `null`, id `r1`) and `L01:L01-c01` (state `null`, id `r2`), outcome `'correct'`, `ms` 4200. `states` has both keys. `records` is `{ r1: { k: 'L01:ex:L01-e01', t: NOW, g: 3, o: 'correct', ms: 4200, fix: null }, r2: { k: 'L01:L01-c01', ... } }`.
  - `a generated card reviews only its origin entry`: one target `L01:ex:L01-e03`. `states` and `records` each have one key.
  - `creates the state of a first answer`: a `null` state gives `reps` 1 and `recent` `[{ t: NOW, o: 'correct' }]`.
  - `runs auto-removal on the card's own entry only`: both targets hard and due for removal. Only the first gets `hard.state` `'off'`.
- [ ] **Step 2: Run** both test files. Expected: FAIL.
- [ ] **Step 3: Implement** `record.ts` and `answer.ts`.
- [ ] **Step 4: Run** both test files, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 5: Override

**Files:**
- Modify: `packages/core/src/srs/answer.ts`, `packages/core/src/index.ts`
- Test: `packages/core/src/srs/answer.test.ts`

**Interfaces:**
- Consumes: Task 4 `reviewAnswer`, `AnswerResult`.
- Produces:
  - `type OverrideTarget = { readonly key: string; readonly before: EntryState | null; readonly corrects: string; readonly reviewId: string }`. `before` is the state before the answer. `corrects` is the `reviewId` of the record being corrected.
  - `type OverrideInput = { readonly targets: readonly [OverrideTarget, ...OverrideTarget[]]; readonly answeredAt: number; readonly ms: number }`.
  - `overrideAnswer(scheduler: Scheduler, input: OverrideInput): AnswerResult`. It recomputes each target from `before` with outcome `'alt'` at `answeredAt`. Each new record has `o: 'alt'`, `g: 3` and `fix: corrects`.

- [ ] **Step 1: Write the failing tests**
  - `recomputes every touched entry from its state before the answer`: answer two targets `'wrong'` with ids `r1`, `r2`. Override with `before` set to the prior states and ids `r3`, `r4`. Each new state equals `reviewAnswer` on the prior states with `'alt'` at the same time.
  - `appends records that name the corrected ones`: `records.r3.fix` is `'r1'`, `records.r4.fix` is `'r2'`, both `o: 'alt'`, `g: 3`, `t` `answeredAt`.
  - `the log reader keeps only the corrections`: `liveRecords({ ...wrongRecords, ...overrideRecords })` has keys `['r3', 'r4']`.
  - `recomputes the exercise entry too`: the exercise target's new state has `recent` ending in `{ o: 'alt' }`, not `wrong`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/srs/answer.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** `overrideAnswer` on top of the shared per-target review of Task 4, with `fix` set per target.
- [ ] **Step 4: Run** the test file, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 6: Legacy review-state fixture

**Files:**
- Create: `seed/legacy-review-state.json`

**Interfaces:**
- Produces: `{ "schemaVersion": 1, "srs": { [key]: { box, due, seen, right, history: [{ t, o }], updatedAt } }, "hard": { [key]: { state, at, auto? } } }`, the subset of the legacy backup at `app/index.html:1391`.

Build it by replaying legacy `nextSrs` (`app/index.html:369-378`) and `capHard` (`:962-965`) in a scratch script, not by hand. The first answer of every entry is at `2026-10-01T08:00:00Z`. Each next answer is at the previous `due`, or one hour later when that `due` equals the answer time. Keys come from `seed/L01.json` and `seed/H01.json`.

| Key | Outcomes, oldest first | Hard | Result |
|---|---|---|---|
| `L01:L01-v01` | none | none | box 0, seen 0, `history` empty, `due` and `updatedAt` at the start time |
| `L01:L01-c01` | wrong, correct, wrong | none | box 0, seen 3, right 1 |
| `L01:ex:L01-e01` | correct | none | box 1, seen 1 |
| `L01:ex:L01-e02` | correct, correct | none | box 2, seen 2 |
| `L01:ex:L01-e03` | wrong, correct, typo, correct, correct, correct | `hard` from before the second answer | box 3 after the cap, seen 6, right 5 |
| `L01:ex:L01-e04` | correct x4 | none | box 4, seen 4, right 4 |
| `H01:H01-v01` | correct x5 | none | box 5, seen 5, right 5 |
| `H01:H01-c01` | wrong, typo, correct, wrong, then correct x6 | none | box 6, seen 10, right 8, 8 in `history` |
| `H01:ex:H01-e01` | correct x3 | `off`, `auto: true`, after the third answer | box 3, seen 3, right 3 |

- [ ] **Step 1: Write** the replay script in the scratchpad. Print the JSON.
- [ ] **Step 2: Save** the output as `seed/legacy-review-state.json`. Format it with 2-space indent.
- [ ] **Step 3: Check** each row of the table against the file: `box`, `seen`, `right`, `history.length`. Every box 1 to 6 `due` is `updatedAt + BOX_DAYS[box] * DAY - 3_600_000`.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the file and the replay script path.

### Task 7: Legacy mapping

**Files:**
- Modify: `packages/core/src/srs/scheduler.ts`
- Create: `packages/core/src/legacy/map.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/legacy/map.test.ts`, `packages/core/src/srs/scheduler.test.ts`

**Interfaces:**
- Consumes: Task 1 `newEntry`, `EntryState`, Task 2 `ratingOf`, `review`, Task 4 `ReviewLogRecord`, Task 6 fixture.
- Produces:
  - `firstRatings(scheduler: Scheduler): { readonly againStability: number; readonly againStabilityFast: number; readonly goodDifficulty: number }` in `srs/scheduler.ts`, from a new card rated Again and a new card rated Good.
  - `type LegacySrs = { readonly box: number; readonly due: number; readonly seen: number; readonly right: number; readonly history: readonly { readonly t: number; readonly o: string }[]; readonly updatedAt: number }`.
  - `type LegacyHard = { readonly state: string; readonly at: number; readonly auto?: boolean; readonly explain?: unknown }`. `state` is a `string` because the JSON import types it so. The mapping checks it.
  - `importLegacyEntry(scheduler: Scheduler, key: string, srs: LegacySrs, hard: LegacyHard | null): { state: EntryState; records: Record<string, ReviewLogRecord>; explain: unknown }`.

Mapping rules:
- Every entry: `cardId` key, `dueAt` legacy `due`, `v` 1, `recent` the legacy `history`, `hard` `{ state, at, auto: auto ?? false }` or `null`. `explain` is the legacy `explain` or `null`.
- Box 0, seen 0: `newEntry(scheduler, key, due)`. `lastReviewAt` stays `null`.
- Box 0, seen above 0: `state` 3, `scheduleStatus` `'learning'`, `stability` and `stabilityFast` from `firstRatings`, `scheduledDays` 0, `learningStep` 0.
- Box 1 to 6: `state` 2, `scheduleStatus` `'review'`, `stability` `BOX_DAYS[box]`, `stabilityFast` `0.8 * stability` per decision 1, `scheduledDays` `BOX_DAYS[box]`, `learningStep` 0.
- Seen above 0: `lastReviewAt` `updatedAt`, `reps` `seen`, `lapses` `seen - right` per decision 1.
- Difficulty: seen 0 keeps the new-card 0. Seen 1 or 2 is `goodDifficulty`. Seen 3 or more is `1 + 9 * (seen - right) / seen`.
- Records: one per `history` answer under `${key}@${t}`: `{ k: key, t, g: ratingOf(o), o, ms: null, fix: null }`.
- A history `o` other than `correct`, `typo` or `wrong` throws an `Error` whose message holds the key and the value. So does a hard `state` other than `hard` or `off`.

- [ ] **Step 1: Write the failing tests**
  - `first ratings come from the library`: `firstRatings(s)` is `{ againStability: 0.1104, againStabilityFast: 0.08832, goodDifficulty: 3.53072398 }`.
  - `every mapped entry keeps its legacy due date`: for every key of the fixture `srs`, `state.dueAt` equals `due`. The test name matches the exit criterion of `docs/roadmap.md:51`.
  - `maps boxes 1 to 6 to review state with the box interval`: `it.each` over the six box keys. `state` 2, `stability` 1, 3, 7, 16, 35, 90, `lastReviewAt` `updatedAt`.
  - `maps box 0 without answers to a new entry`: `L01:L01-v01` has `state` 0, `difficulty` 0, `lastReviewAt` `null`, `records` `{}`.
  - `maps box 0 with answers to relearning`: `L01:L01-c01` has `state` 3, `stability` 0.1104, `stabilityFast` 0.08832, `difficulty` 7.
  - `maps the error rate onto difficulty`: `L01:ex:L01-e03` 2.5, `L01:ex:L01-e04` 1, `H01:H01-c01` 2.8, `H01:ex:H01-e01` 1. `L01:ex:L01-e01` and `L01:ex:L01-e02` have 3.53072398.
  - `keeps the hard flag and its due date`: `L01:ex:L01-e03` has `hard` `{ state: 'hard', at, auto: false }` and `dueAt` legacy `due`. `H01:ex:H01-e01` has `{ state: 'off', at, auto: true }`.
  - `imports the last 8 answers as records`: `H01:H01-c01` has 8 records and `recent` of length 8. Each record has `ms: null`, `fix: null`, and `g` 3 for `correct`, 2 for `typo`, 1 for `wrong`.
  - `a repeated import adds nothing`: two imports of `H01:H01-c01` give equal `records` keys.
  - `every mapped state holds every field`: each state has the 15 keys of Task 1 and no `undefined`.
  - `sets the unmapped card fields`: `L01:ex:L01-e04` has `stabilityFast` 12.8, `reps` 4, `lapses` 0. `H01:H01-c01` has `stabilityFast` 72, `reps` 10, `lapses` 2.
  - `rejects an unknown legacy outcome`: history `o: 'maybe'` throws with `'L01:x'` and `'maybe'` in the message.
  - `rejects an unknown hard state`: hard `state: 'maybe'` throws with the key and `'maybe'` in the message.
  - `a mapped entry reviews normally`: `review` of mapped `L01:ex:L01-e04` with `'correct'` at its `dueAt` returns `state` 2 and `dueAt` above its old `dueAt`.
- [ ] **Step 2: Run** both test files. Expected: FAIL.
- [ ] **Step 3: Implement** `firstRatings` and `map.ts`. Import the fixture with `with { type: 'json' }`.
- [ ] **Step 4: Run** both test files, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 8: Entry size against ADR 0007

The size unit follows decision 2. The ADR revision follows decision 3.

**Files:**
- Test: `packages/core/src/legacy/size.test.ts`
- Modify: `docs/adr/0007-data-model.md:37`, `:58`, `:176`, `:179`, `:181`, `:184`, `:185`
- Modify: `docs/superpowers/specs/stage-3-data.md:165-170` and `:192-201`
- Modify: `docs/superpowers/specs/stage-1-core-logic.md:47`

**Interfaces:**
- Consumes: Task 7 `importLegacyEntry`, Task 2 `review`.

- [ ] **Step 1: Write the measurement.** Map every fixture entry and review each once with `'wrong'` at its `dueAt`, so `recent` grows. Compute the Firestore storage size of `{ [itemId]: state }`, where `itemId` is the key part after its last `:`. Use a local `firestoreSize(value: unknown): number`: string `new TextEncoder().encode(s).length` + 1, number 8, boolean 1, null 1, array the sum of its values, map the sum of key size and value size. Print the maximum with `console.info`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/legacy/size.test.ts`. Record the printed size. The estimate was 420 bytes.
- [ ] **Step 3: Re-estimate** when the size is above 300 bytes. Recompute the progress document size for 45 entries. Then recompute each listed line from the documented inputs below. Keep every other input. Revise ADR 0007 in place, per decision 3. This is the last in-place revision. From this PR's merge on, ADR bodies are immutable per `docs/adr/0001-record-architecture-decisions.md:46`.
  - `documented: docs/adr/0007-data-model.md:172-177` reference learners: 2 starts and 100 answers a day, 100 lessons, 45 entries a progress document, about 15 progress documents a session.
  - `documented: docs/superpowers/specs/stage-3-data.md:161-212` full-start table, daily writes, cost split and review log inputs.
  - `documented: docs/superpowers/specs/stage-3-data.md:134-151` delta loading rules. They hold no byte arithmetic.
  - A listed number whose arithmetic these inputs do not reproduce is a stop. Report it to the main session with the inputs tried. Do not guess a derivation.
- [ ] **Step 4: Pin the bound.** Name the test `the largest mapped entry fits the ADR 0007 entry size`. Assert the maximum is at most the per-entry figure that ADR 0007 states after Step 3.
- [ ] **Step 5: Update** `stage-1-core-logic.md:47` to the new figure.
- [ ] **Step 6: Run** `npm run check`. Expected: PASS.
- [ ] **Step 7: Report** the changed files and the arithmetic of each recomputed number.

### Task 9: Answer checking

**Files:**
- Create: `packages/core/src/answer/check.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/answer/check.test.ts`

**Interfaces:**
- Consumes: Task 2 `Outcome`.
- Produces:
  - `type Verdict = 'empty' | 'correct' | 'alt' | 'typo' | 'wrong'`.
  - `type CheckTarget = { readonly accept: readonly string[]; readonly alt: readonly string[]; readonly strictPunct: boolean; readonly strictSpelling: boolean }`.
  - `checkAnswer(input: string, target: CheckTarget): Verdict`, a port of `app/index.html:304-366`: the contraction table, `base`, `expand`, `norm`, `lev`, `variants`, `checkText` and `isTypo`.
  - `outcomeOf(verdict: Exclude<Verdict, 'empty'> | 'skip', hinted: boolean): Outcome`. `'skip'` gives `skip`. `wrong` gives `wrong`. A hinted `correct`, `alt` or `typo` gives `hint`. Else the verdict.

- [ ] **Step 1: Write the failing tests**
  - `matches the legacy verdicts`: `it.each` over every row of the measured case table in Facts, with the same input, target and verdict.
  - `derives the outcome`: `skip` → `skip`, `wrong` hinted → `wrong`, `correct` hinted → `hint`, `alt` hinted → `hint`, `typo` hinted → `hint`, `alt` → `alt`, `typo` → `typo`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/answer/check.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `check.ts`. Port the regular expressions and the contraction table of `app/index.html:304-342` as they are.
- [ ] **Step 4: Run** the test file, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 10: Spec wording

The spec wording follows the decisions and the measured library behaviour. The section structure stays.

**Files:**
- Modify: `docs/superpowers/specs/stage-1-core-logic.md:29`, `:32`, `:34`, `:45`, `:56`, `:59`, `:60`, `:67`
- Modify: `docs/legacy-app.md:19`: `at ≥3-day intervals` becomes `at intervals of at least 3 days minus 3 hours`, which is what `app/index.html:982` does.

Line changes, each a short sentence with no em-dash and no semicolon:
- `:29`: `review(scheduler, state, outcome, now)` returns the next entry state and the `k`, `t`, `g` and `o` of its record. The answer path adds `ms`, `reviewId` and `fix`.
- `:32`: a generated card reviews only the entry it came from, as in legacy. That entry can be an item, an exercise or an own word. Per decision 5.
- `:34`: append that the recompute runs the answer path, auto-removal included. Per decision 6.
- `:45`: append that the auto-removal gap is 3 days minus 3 hours, as in the legacy code. Per decision 4.
- `:56`: the row reads `due` | `dueAt`, unchanged.
- `:59`: the row reads `box` 0, `seen` above 0 | state Relearning, with the stability and fast stability of the library's first Again rating.
- `:60`: the row reads `seen`, `right` | difficulty from the error rate `(seen - right) / seen`, `reps` equal to `seen`, `lapses` equal to `seen - right`. Per decision 1.
- After `:65`: one line, box 1 to 6 sets the fast stability to 0.8 times the stability, the library's ratio on a first rating. Per decision 1.
- `:67`: `lastReviewAt` is the legacy `updatedAt`, which `nextSrs` sets at each answer.

- [ ] **Step 1: Edit** the lines above from the last line up, so the earlier line numbers stay valid.
- [ ] **Step 2: Check** that each changed section keeps its table or list form, and that no prose section exceeds 150 words.
- [ ] **Step 3: Run** `npm run check`. Expected: PASS, the docs link check included.
- [ ] **Step 4: Report** the changed file.

## Acceptance criteria

The branch review gives one verdict per line.

- `ts-fsrs` is pinned to 6.0.0 in `packages/core/package.json` (`stage-1-core-logic.md:25`).
- Biome rejects a `ts-fsrs` import outside `packages/core/src/srs/` (`:25`).
- The scheduler uses FSRS-7, retention 0.9 and fuzz on, created once (`:26-28`).
- `review` maps outcomes per the rating table and returns the state and its record (`:29-30`).
- An exercise answer reviews two entries in one result. A generated card reviews one (`:31-32`).
- The override recomputes every touched entry with `alt` and `fix` records (`:34-36`).
- A hard entry's due date is capped at 7 days (`:37`).
- Times cross the boundary as epoch ms (`:38`).
- The entry state has the card fields plus `v`, `recent`, `hard`, all present (`:42-44`).
- The hard rules read `recent` with the outcome classes of `:46`.
- The entry size is measured on the fixture and ADR 0007 is re-estimated when larger (`:47-48`).
- The mapping follows the table and keeps every due date (`:54-68`, `docs/roadmap.md:50-51`).
- The fixture covers each box, a hard entry, an entry without history and one with 8 answers (`:69`).
- Log records have the fields of `:73-81`. The reader drops corrected records (`:83`).
- Answer checking matches legacy for each verdict, both typo lengths and both strict flags (`:87-88`).
- The spec wording matches the six decisions and the library field names (Task 10).

## Self-review

- Spec coverage: every line of `stage-1-core-logic.md:21-88` maps to a task. `:33` is UI timing, and the override API needs the states before the answer, which only exist while the result is shown.
- Types: `EntryState`, `Outcome`, `LogRating`, `ReviewCore`, `ReviewLogRecord`, `AnswerResult` keep one name across tasks.
- Proportion: the plan holds signatures, rules and test values. The only algorithm text is the mapping rules and the fixture replay.

## Decisions

1. `documented: owner decision 2026-11-16` mapped entries get `stabilityFast = 0.8 * stability`, `reps = seen` and `lapses = seen - right`. Task 7.
2. Ruling of the controller, 2026-11-16: the ADR 0007 size unit is the Firestore storage size. Nested maps count without the 32-byte document overhead. Task 8.
3. `documented: owner decision 2026-11-16` ADR 0007 is revised in place in this PR. #40 counts as tooling, so this PR is the first application code. From this PR's merge on, ADR bodies are immutable per `docs/adr/0001-record-architecture-decisions.md:46`. Task 8.
4. Ruling of the controller, 2026-11-16: the auto-removal gap is the code value, 3 days minus 3 hours (`app/index.html:982`), not the "at least 3 days" of `docs/legacy-app.md:19`. Task 3.
5. Ruling of the controller, 2026-11-16: a generated card reviews its origin entry of any kind, as legacy does (`app/index.html:1036`). Tasks 4 and 10.
6. `documented: owner decision 2026-11-16` the override runs the answer path, auto-removal included. Tasks 3 and 5.
