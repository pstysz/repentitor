# Core Stats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the day counters, the interval histogram, the rebuilt days, the session mix and `mergeProgress` to `packages/core`, without the two legacy daily-stats bugs.

**Architecture:** `packages/core/src/stats/` holds the day counters, their flush writes, the rebuilt days and the interval histogram. `packages/core/src/session/mix.ts` ports the legacy session mix. `packages/core/src/progress/merge.ts` merges a recovered copy into live data. All of it is pure. The caller passes `now`, the timezone and a random source.

**Tech Stack:** TypeScript 7, Vitest 5, Biome 2.6.6, knip 6. No new dependency.

**Spec:** `docs/superpowers/specs/stage-1-core-logic.md`, sections Stats and Session mix. `docs/superpowers/specs/stage-3-data.md`, sections Writes across devices and Tests. Issues #44 and #9.

## Global Constraints

- Code, comments, tests and fixtures in English. No comments except for a hack.
- Subagents never commit. Each task ends by reporting its changed files. The main session commits.
- `npm run check` passes after every task.
- Core imports nothing from Firebase and nothing from Node. Only `packages/core/src/srs/` imports `ts-fsrs`.
- Core never calls `Date.now()`, `Math.random()` or `crypto`. The caller passes `now`, every id, the timezone and the `random` source.
- Times cross the core boundary as epoch milliseconds. Reuse `DAY` from `packages/core/src/srs/time.ts`.
- A name gets `export` only in the task where another file first imports it. A test counts as an importer.
- `packages/core/src/index.ts` re-exports only names that a test of the same task imports through it. Types included.
- Tests are deterministic. `NOW = Date.parse('2026-11-16T10:00:00Z')`, `DAY = 86_400_000`. Tests pass the timezone `'Europe/Berlin'` explicitly.
- A measured value in a test that differs at run time is a stop. Report it. Do not edit the expected value.
- Biome `noExcessiveCognitiveComplexity` is on. Split `buildMix` into helpers.
- Expected scale is at most 100 learners. A one-year learner has 100 lessons and 200 own words (`docs/adr/0007-data-model.md:175`). Linear passes are enough.
- A type listed under Produces gets `export` in the task whose file first imports it. That task lists the source file under Modify. Types that no other file imports stay unexported.

## Facts

Spec and ADRs:
- `documented: docs/superpowers/specs/stage-1-core-logic.md:97` the day counters `n`, `ok`, `typo`, `wrong`, `hint`, `ms` and `cat` match legacy on the synthetic fixtures.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:98-99` the interval is due date minus last review, rounded to whole days. A mapped box 3 entry counts as mastered.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:100-102` 7 buckets with edges 1, 3, 7, 16, 35 and 90 days. Each flush stores them as `buckets`. Mastered is an interval of at least 7 days.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:103` tests cover both bugs of #9.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:107-109` the shares and hard weight come from legacy-app.md. The port weights by bucket instead of `box`. A mapped entry keeps its legacy bucket, so the mix matches legacy on the fixture.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:87` a log reader drops every record that a later record names in `fix`.
- `documented: docs/architecture.md:238` while model features are off, exercises whose grading needs the model, such as `translate`, leave the session mix.
- `documented: docs/roadmap.md:49` answer checking and the stats counters match legacy on the synthetic fixtures.
- `documented: docs/superpowers/specs/stage-3-data.md:34` `stats/{YYYY-MM}` holds `days.{DD}` counters, written by increments.
- `documented: docs/superpowers/specs/stage-3-data.md:114-115` increments target `days.{DD}.{counter}`. Map keys go into field paths as `FieldPath` segments.
- `documented: docs/superpowers/specs/stage-3-data.md:120-122` the app flushes every 20 answers, at session end and on hide. Each flush also sets `days.{DD}.buckets` as a snapshot.
- `documented: docs/superpowers/specs/stage-3-data.md:246-247` `packages/core/src/progress/merge.test.ts` covers the same-entry conflict, disjoint entries and the union of review log records.
- `documented: docs/adr/0007-data-model.md:160` day counters are `increment()` writes.
- `documented: docs/adr/0007-data-model.md:165` day keys `YYYY-MM-DD` use the account timezone.
- `documented: docs/adr/0007-data-model.md:167-168` `mergeProgress` keeps the later review per entry, the larger value per counter and the union of review log records.
- `documented: docs/adr/0012-repetition-algorithm.md:77` the app never reads the review log at start.
- `documented: docs/legacy-app.md:17` shares ~50% items, ~33% grammar, ~17% translations, hard items +3 weight.
- `documented: docs/legacy-app.md:20` day fields `{n, ok, typo, wrong, hint, ms, cat{vocab|corr|gram:{n,ok}}, boxes[7]}`. Days before 2026-11-02 are rebuilt from the per-entry answers and marked approximate.
- `documented: docs/legacy-app.md:33` alt counts as correct, a hinted correct answer as typo, skip as wrong.

Legacy code, `app/index.html`:
- `documented: app/index.html:494` seconds per card type: vocab 20, cloze 25, fix 40, gap 30, choice 20, translate 60.
- `documented: app/index.html:502-509` staleness: no state gives `3 + random`. Else `2` if the last answer is `wrong`, plus `min(ageDays / 7, 2)` from `updatedAt || 0`, plus `random * 0.8`.
- `documented: app/index.html:513` item weight: state present gives 2 if due else 0, no state gives 1.5. Plus `(6 - box) * 0.3`, plus 3 if hard, plus `random`.
- `documented: app/index.html:515-516` grammar is every non-translate exercise with staleness plus 3 if hard. Translate uses staleness only and exists only while the model is available.
- `documented: app/index.html:519-540` shares `item 0.5`, `gram 0.33` or `0.5`, `trans 0.17` or `0`. The pick loop takes the pool with the lowest spent over share. The interleave takes the pool with most cards left, other than the previous pool.
- `documented: app/index.html:532` the interleave empties the `picked` arrays, so the returned `counts` are always 0. Callers at `:547` and `:1650` read only `cards`.
- `documented: app/index.html:840-852` an answer reviews the linked item first, then the exercise, each with its own `Date.now()`.
- `documented: app/index.html:860` the override moves one answer from `wrong` to `ok` and adds 1 to the category `ok`.
- `documented: app/index.html:1071` the legacy day key uses the browser timezone.
- `documented: app/index.html:1079-1082` category: a key with `:ex:` is `gram`, `own:` is `vocab`, an item of kind `correction` is `corr`, anything else `vocab`.
- `documented: app/index.html:1086-1089` `todayDoc` copies the stored day once per day.
- `documented: app/index.html:1091-1100` `logAnswer`: `n + 1`, the outcome counter + 1, `hint + 1` for any hinted answer, `ms` clamped to 0 to 120000, `cat[c].n + 1`, `cat[c].ok + 1` only for `correct`.
- `documented: app/index.html:1103-1113` `flushDay` writes the whole day document with `boxes` over items and own words.
- `documented: app/index.html:1115-1133` `statDays` rebuilds days from `history`. It drops an item answer when any exercise answer has the same rounded second or the second before. Stored days and today replace rebuilt days.
- `documented: app/index.html:1234` mastered counts items and own words with box 3 or more, out of all items.

Legacy measured. Script `legacy-stats.mjs` in the session scratchpad evaluates `app/index.html` lines 289-290, 455-540, 950-953, 1071, 1078-1133 and 1525-1532 with the seed lessons `L01`, `H01` and `seed/legacy-review-state.json`. Run with `TZ=Europe/Berlin` (`measured: the days and bug1 outputs are byte-identical to a run in the machine zone`), with `Date.now = NOW` and `Math.random` cycling `SEQ = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.0]`:
- `measured: node legacy-stats.mjs <root> days ->` `LEGACY_DAYS`, 16 days, every one with `hint 0`, `ms 0`, `approx: true`:
  `2026-09-01 {n 8, ok 7, typo 0, wrong 1, cat gram {7, 6}, corr {1, 1}}`, `2026-09-02 {6, 4, 1, 1, gram {4, 3}, corr {2, 1}}`,
  `2026-09-03 {2, 2, 0, 0, gram {1, 1}, corr {1, 1}}`, `2026-09-04 {1, 1, 0, 0, gram {1, 1}}`, `2026-09-05 {2, 1, 1, 0, gram {2, 1}}`,
  `2026-09-06 {2, 2, 0, 0, gram {1, 1}, corr {1, 1}}`, `2026-09-07 {1, 1, 0, 0, gram {1, 1}}`, `2026-09-08 {1, 1, 0, 0, gram {1, 1}}`,
  `2026-09-12 {1, 1, 0, 0, gram {1, 1}}`, `2026-09-13 {2, 2, 0, 0, gram {1, 1}, corr {1, 1}}`, `2026-09-15 {1, 1, 0, 0, gram {1, 1}}`,
  `2026-09-22 {2, 1, 0, 1, gram {2, 1}}`, `2026-09-23 {1, 1, 0, 0, gram {1, 1}}`, `2026-09-28 {1, 1, 0, 0, vocab {1, 1}}`,
  `2026-09-29 {1, 1, 0, 0, corr {1, 1}}`, `2026-11-03 {1, 1, 0, 0, corr {1, 1}}`. The order inside braces is `n, ok, typo, wrong`, then `cat` as `{n, ok}`.
- `measured: python3 summary of seed/legacy-review-state.json ->` `H01:H01-v01` answers at 4 times equal to `L01:ex:L01-e04` answers, and every `L01:L01-c01` answer time equals an exercise answer. The time-only rule drops 7 of 40 answers. Deduced from those times: a linked-only rule keeps 6 of them, the 4 `H01:H01-v01` answers and the `L01:L01-c01` answers at `1788253200000` and `1788336000000`, which match only the unlinked `L01:ex:L01-e03`. That changes the days 2026-09-01, 09-02, 09-05 and 09-12.
- `measured: node legacy-stats.mjs <root> fixed ->` `fixture equal true`. Checking the second after instead of before gives the same 16 days on the fixture.
- `measured: node legacy-stats.mjs <root> bug1 ->` case A, item at `1_788_249_600_400` and its exercise at `1_788_249_600_600`: legacy `n 2`, the item counted twice. Case B, an item at `1_788_253_201_000` one second after an unrelated exercise at `1_788_253_200_000`: legacy `n 1`, the item dropped.
- `measured: node legacy-stats.mjs <root> log ->` answers `(L01:ex:L01-e01, correct, 5000)`, `(L01:L01-c01, correct, 130000)`, `(L01:L01-v01, typo, hinted, 4000)`, `(own:w1, wrong, hinted, 3000)`, `(L01:ex:L01-e03, wrong, -5)` give `{n 5, ok 2, typo 1, wrong 2, hint 2, ms 132000, cat gram {2, 1}, corr {1, 1}, vocab {2, 0}}`.
- `measured: node legacy-stats.mjs <root> bug2 ->` `2026-11-16 n 3 ok 3`. Two devices load the day, answer 2 and 3 times, and flush. The stored day keeps 3, not 5.
- `measured: node legacy-stats.mjs <root> boxes ->` items `L01:L01-v01 L01:L01-c01 H01:H01-v01 H01:H01-c01`, boxes `[2,0,0,0,0,1,1]`, mastered 2 of 4.
- `measured: node legacy-stats.mjs <root> mix ->` and `mix2 ->` with items in seed order and exercises in seed order:
  - model off, 3 min: `L01:L01-c01 L01:ex:L01-e03 L01:L01-v01 H01:ex:H01-e02 H01:H01-v01 H01:ex:H01-e03 H01:H01-c01`, 190 s, 10 draws.
  - model off, 10 min: `L01:ex:L01-e03 L01:L01-c01 H01:ex:H01-e02 L01:L01-v01 H01:ex:H01-e03 H01:H01-v01 L01:ex:L01-e01 H01:H01-c01 H01:ex:H01-e01 L01:ex:L01-e02`, 270 s, 10 draws.
  - model on, 4 min: `L01:L01-c01 L01:ex:L01-e03 L01:L01-v01 H01:ex:H01-e02 H01:H01-v01 H01:ex:H01-e03 H01:H01-c01 H01:ex:H01-e04`, 250 s, 12 draws.
  - model on, 10 min: `L01:ex:L01-e03 L01:L01-c01 H01:ex:H01-e02 L01:L01-v01 H01:ex:H01-e03 H01:H01-v01 L01:ex:L01-e01 H01:ex:H01-e04 H01:ex:H01-e01 H01:H01-c01 L01:ex:L01-e02 L01:ex:L01-e04`, 390 s, 12 draws.

Port measured:
- `measured: node port-intervals.mts <root> ->` rounded `(dueAt - lastReviewAt) / DAY` of every imported fixture entry equals its legacy box interval: box 1 to 6 give 1, 3, 7, 16, 35, 90 (raw 0.9583 to 89.9583). Box 0 with answers gives 0. Box 0 without answers has `lastReviewAt null`.
- `measured: node -e <dayKey probe> ->` `Intl.DateTimeFormat('en-US', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts` gives `2026-11-16` for `2026-11-15T23:30:00Z` in `Europe/Berlin`, `2026-11-15` in `UTC`, `2026-03-29` for `2026-03-28T23:30:00Z` in `Europe/Berlin`, `2026-11-15` for `2026-11-16T07:00:00Z` in `America/Los_Angeles`. `Mars/Base` throws `RangeError`.
- `documented: packages/core/src/srs/answer.ts:46-49` the port reviews every target of one answer with the same `now`, so an exercise and its item share `t`.
- `documented: packages/core/src/legacy/map.ts:58-61` an imported entry keeps the legacy `history` as `recent`.
- `documented: tools/check-docs-links.mjs:7` backticked paths under `docs/superpowers/` are not checked.

## Spec vs legacy

The spec is the authority. Each row is a ruling the plan takes.

| Topic | Legacy | Spec | Ruling |
|---|---|---|---|
| #9 bug 1: duplicate second | drops an item answer at the exercise second or the second before (`app/index.html:1122`). Items are answered first (`:840-852`) | tests cover the bug (`stage-1-core-logic.md:103`) | drop at the same second or the second after. Fixture result unchanged (measured) |
| Duplicate scope | any exercise answer, linked or not | counters match legacy on the fixture (`:97`) | keep the time-only rule. A linked-only rule changes 4 fixture days |
| #9 bug 2: whole-day write | one copy per day, whole document written (`:1086-1089`, `:1103-1110`) | increments per counter (`stage-3-data.md:114`, `adr/0007:160`) | core returns increments per counter path. Only `buckets` is a set |
| Day key | browser timezone (`:1071`) | account timezone (`adr/0007:165`) | `dayKey(t, timeZone)` |
| Flush cadence | 1.5 s debounce (`:1102`) | every 20 answers, session end, hide (`stage-3-data.md:120`) | an app concern. Core gives the writes of one flush |
| Outcomes | `correct`, `typo`, `wrong` | six outcomes (`stage-1-core-logic.md:83`) | `alt` counts as `ok`, `hint` as `typo`, `skip` as `wrong` (`legacy-app.md:33`) |
| `hint` counter | any hinted answer, wrong included (`:1094`) | match legacy (`:97`) | `answerCounters` takes `hinted`. `hint` counts when `hinted` or outcome `hint` |
| Rebuilt `hint` and `ms` | always 0 | silent | `hint` counts outcome `hint`. `ms` is 0, because `recent` has no duration |
| Rebuilt source | `history` per entry | log never read at start (`adr/0012:77`) | rebuild from `recent` of the entry states |
| Histogram | box per item and own word, no exercises (`:1107-1108`) | interval buckets (`:98-101`) | bucket per entry state. The caller passes items and own words, as legacy |
| Mastered | box 3 or more over items and own words (`:1234`) | interval of at least 7 days (`:102`) | `masteredCount` over the same entries |
| Mix weight | `(6 - box) * 0.3` | bucket instead of box (`:108`) | `(6 - intervalBucket(state)) * 0.3` |
| Mix random | `Math.random()` | core is pure | `random` parameter, drawn in legacy order |
| Translate pool | only while `S.sample` exists | model-graded exercises leave the mix (`architecture.md:238`) | `modelGrading` flag. Type `translate` is model-graded |
| Hard bonus | items and grammar +3, translate none (`:513-516`) | `legacy-app.md:17` says hard items +3 | every hard entry gets +3, `translate` included. Owner decision 1. The fixture has no hard `translate`, so fixture parity holds |
| `wrong` boost | last `history` answer `wrong`, skip stored as wrong | silent | last `recent` answer `wrong` or `skip` |
| Mix `counts` | always 0, unused (`:532`, `:547`, `:1650`) | silent | not ported |
| Mix guard | 500 rounds (`:523`) | silent | dropped (not load-bearing: each round removes one card) |
| Override day counters | `wrong - 1`, `ok + 1`, category `ok + 1` (`:860`) | match legacy (`:97`) | `overrideCounters(category)`, a delta with `-1` |
| Restore merge | none | `adr/0007:167-168` | `mergeProgress` per the rules below |

## Rulings on spec gaps that learners do not see

- `mergeProgress` keeps the live entry when both review times are equal. The live copy holds the newer hard flag.
- An entry with `lastReviewAt` null loses to any reviewed entry.
- A review log record present in both copies keeps the live one. Records never change (`docs/adr/0012-repetition-algorithm.md:76`).
- A day present in both copies keeps the live `buckets`, else the recovered ones. `buckets` is a snapshot, not a counter.
- The larger-counter rule undoes an override delta when the recovered copy predates the override. One overridden answer then reads `n 1, ok 1, wrong 1`. The plan follows `docs/adr/0007-data-model.md:168` as written. Owner decision 3. Task 7 names the limit in the Data stage spec.
- A key whose item kind is unknown counts as `vocab`, as legacy did for a removed lesson.
- `intervalBucket` gives 0 for a null state, a null `lastReviewAt` and a negative interval.

## Decisions

1. `documented: owner decision 2026-11-16` every hard entry gets +3 in the session mix, `translate` exercises included. This deviates from `app/index.html:513-516`. The fixture hard entries are `L01:ex:L01-e03` (fix) and `H01:ex:H01-e02` (choice), none `translate` (`measured: python3 summary of seed/legacy-review-state.json`). So the measured fixture mix stays the expected value. Task 5 pins a hard `translate` at +3. Task 7 updates the spec and `docs/legacy-app.md:17`.
2. `documented: owner decision 2026-11-16` the legacy import copies the legacy stored days from 2026-11-02 on into the stats months. Older days are rebuilt from the per-entry answers. The core code stays as planned. Task 7 adds this to `docs/migration.md`.
3. `documented: owner decision 2026-11-16` `mergeProgress` keeps the larger value per counter, as `docs/adr/0007-data-model.md:168` says. A restore from a copy taken between an answer and its override can keep one extra `wrong` in that day. Task 7 names this limit in `docs/superpowers/specs/stage-3-data.md`.

## Review Focus

1. An entry key whose lesson is gone. It counts as `vocab`. Task 1 test.
2. An unknown timezone name. `dayKey` throws `RangeError`, never falls back to UTC. Task 3 test.
3. An answer near local midnight and on a DST change day. The day key follows the account timezone. Task 3 test.
4. A learning or relearning entry due minutes after its review. It sits in bucket 0. Task 2 test.
5. A session with no cards. `buildMix` returns no cards and 0 seconds. Task 5 test.

---

## File structure

- Create `packages/core/src/stats/day.ts`: categories and day counter arithmetic.
- Create `packages/core/src/stats/interval.ts`: interval bucket, histogram, mastered.
- Create `packages/core/src/stats/flush.ts`: day key and the writes of one flush.
- Create `packages/core/src/stats/rebuild.ts`: rebuilt days from `recent`.
- Create `packages/core/src/session/mix.ts`: the session mix.
- Create `packages/core/src/progress/merge.ts`: `mergeProgress`.
- Each file gets a `.test.ts` next to it.
- Modify `packages/core/src/index.ts`: re-exports per task.

### Task 1: Day counters per answer

**Files:**
- Create: `packages/core/src/stats/day.ts`
- Test: `packages/core/src/stats/day.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `Outcome` from `packages/core/src/srs/outcome.ts`.
- Produces:
  - `type Category = 'vocab' | 'corr' | 'gram'`
  - `type ItemKind = 'vocab' | 'correction'`
  - `type DayCounters = { readonly n: number; readonly ok: number; readonly typo: number; readonly wrong: number; readonly hint: number; readonly ms: number; readonly cat: Readonly<Partial<Record<Category, { readonly n: number; readonly ok: number }>>> }`
  - `emptyCounters(): DayCounters`
  - `categoryOf(key: string, kind: ItemKind | undefined): Category`
  - `answerCounters(answer: { readonly outcome: Outcome; readonly hinted: boolean; readonly ms: number; readonly category: Category }): DayCounters`
  - `overrideCounters(category: Category): DayCounters`
  - `addCounters(a: DayCounters, b: DayCounters): DayCounters`

- [ ] **Step 1: Write the failing tests** in `day.test.ts`. Import the functions through `../index.ts`.
  - `test('the legacy answer table sums to the legacy day')`: fold `addCounters` from `emptyCounters()` over
    `answerCounters` of `(gram, 'correct', false, 5000)`, `(corr, 'alt', false, 130000)`, `(vocab, 'hint', true, 4000)`, `(vocab, 'wrong', true, 3000)`, `(gram, 'skip', false, -5)`.
    Expect `{ n: 5, ok: 2, typo: 1, wrong: 2, hint: 2, ms: 132000, cat: { gram: { n: 2, ok: 1 }, corr: { n: 1, ok: 1 }, vocab: { n: 2, ok: 0 } } }`.
  - `test.each` over the six outcomes: `correct` and `alt` add `ok`, `typo` and `hint` add `typo`, `wrong` and `skip` add `wrong`. Each gives `n: 1`.
  - `test('a hinted wrong answer counts a hint')`: `answerCounters({ outcome: 'wrong', hinted: true, ... }).hint` is 1.
  - `test('clamps the duration to 0 and 120000 ms')`: `-5` gives `ms: 0`, `130000` gives `ms: 120000`.
  - `test('an override moves one answer from wrong to ok')`: `addCounters(answerCounters(gram wrong), overrideCounters('gram'))` gives `n: 1, ok: 1, wrong: 0, cat: { gram: { n: 1, ok: 1 } }`.
  - `test.each` for `categoryOf`: `('L01:ex:L01-e01', undefined) -> 'gram'`, `('own:w1', undefined) -> 'vocab'`, `('L01:L01-c01', 'correction') -> 'corr'`, `('L01:L01-v01', 'vocab') -> 'vocab'`, `('L99:L99-c01', undefined) -> 'vocab'`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/stats/day.test.ts`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement** the signatures above in `day.ts`. `addCounters` adds every field and adds `cat` per category over the union of keys. Re-export the five functions from `index.ts`. The test imports `type DayCounters` from `./day.ts` for its expected values, so `DayCounters` is exported here.
- [ ] **Step 4: Run** the test, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 2: Interval histogram and mastered

**Files:**
- Create: `packages/core/src/stats/interval.ts`
- Test: `packages/core/src/stats/interval.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `EntryState` from `packages/core/src/srs/state.ts`, `DAY`, `importLegacyEntry` and `createScheduler`.
- Produces:
  - `type Buckets = readonly [number, number, number, number, number, number, number]`
  - `intervalBucket(state: EntryState | null): number`, 0 to 6. Exported for Task 5.
  - `intervalHistogram(states: readonly (EntryState | null)[]): Buckets`
  - `masteredCount(states: readonly (EntryState | null)[]): number`

- [ ] **Step 1: Write the failing tests.** Import `intervalBucket` from `./interval.ts`. Import the other two through `../index.ts`.
  - `test.each` over the 10 fixture keys: `intervalBucket(imported state)` equals the legacy `box`.
  - `test('the fixture items give the legacy histogram')`: states of `L01:L01-v01`, `L01:L01-c01`, `H01:H01-v01`, `H01:H01-c01` give `[2, 0, 0, 0, 0, 1, 1]`. `masteredCount` gives 2.
  - `test.each` on built states with `lastReviewAt = NOW` and `dueAt = NOW + d * DAY`: `d` of `0.4 -> 0`, `0.5 -> 1`, `1 -> 1`, `2.6 -> 2`, `3 -> 2`, `6.4 -> 2`, `6.5 -> 3`, `7 -> 3`, `16 -> 4`, `35 -> 5`, `89.4 -> 5`, `90 -> 6`, `400 -> 6`.
  - `test('a state without a review is in bucket 0')`: `null` and a `newEntry` state give 0.
  - `test('an entry due minutes after its review is in bucket 0')`: `dueAt = NOW + 600_000` gives 0. `dueAt = NOW - DAY` gives 0.
  - `test('mastered counts an interval of at least 7 days')`: `d` of `6.4` is not mastered, `6.5` and `7` are.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/stats/interval.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Interval days are `Math.round((dueAt - lastReviewAt) / DAY)`. The bucket is the number of edges `[1, 3, 7, 16, 35, 90]` at or below the interval. `masteredCount` counts states with an interval of at least 7. Re-export `intervalHistogram` and `masteredCount`.
- [ ] **Step 4: Run** the test, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 3: Day key and flush writes (#9 bug 2)

**Files:**
- Create: `packages/core/src/stats/flush.ts`
- Test: `packages/core/src/stats/flush.test.ts`
- Modify: `packages/core/src/stats/interval.ts` (export `Buckets`), `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `DayCounters`, `answerCounters`, `addCounters`, `emptyCounters` from Task 1. `Buckets` from Task 2.
- Produces:
  - `type StoredDay = DayCounters & { readonly buckets?: Buckets }`
  - `type FieldWrite<T> = { readonly path: readonly string[]; readonly value: T }`
  - `dayKey(t: number, timeZone: string): string`, `YYYY-MM-DD`
  - `dayWrites(day: string, counters: DayCounters, buckets: Buckets): { readonly month: string; readonly increments: readonly FieldWrite<number>[]; readonly buckets: FieldWrite<Buckets> }`

- [ ] **Step 1: Write the failing tests.** Import through `../index.ts`.
  - `test.each` for `dayKey`: `('2026-11-15T23:30:00Z', 'Europe/Berlin') -> '2026-11-16'`, `(same, 'UTC') -> '2026-11-15'`, `('2026-03-28T23:30:00Z', 'Europe/Berlin') -> '2026-03-29'`, `('2026-11-16T07:00:00Z', 'America/Los_Angeles') -> '2026-11-15'`.
  - `test('an unknown timezone throws')`: `dayKey(NOW, 'Mars/Base')` throws `RangeError`.
  - `test('a flush writes one increment per non-zero counter')`: the Task 1 legacy table counters, `dayWrites('2026-11-16', counters, [2, 0, 0, 0, 0, 1, 1])`. Expect `month: '2026-11'`. Expect 11 increments, among them `{ path: ['days', '16', 'n'], value: 5 }`, `{ path: ['days', '16', 'ms'], value: 132000 }`, `{ path: ['days', '16', 'cat', 'gram', 'ok'], value: 1 }`. Expect no path ending in `'cat', 'vocab', 'ok'`. Expect `buckets` to be `{ path: ['days', '16', 'buckets'], value: [2, 0, 0, 0, 0, 1, 1] }`.
  - `test('an override flush decrements wrong')`: `dayWrites` of `overrideCounters('gram')` holds `{ path: ['days', '16', 'wrong'], value: -1 }`.
  - `test('two devices add their answers to the same day')`: device A flushes 2 `correct` vocab answers, device B flushes 3. A test helper applies every increment of both to one empty object by path. Expect `days.16.n` 5 and `days.16.ok` 5. Legacy kept 3 (measured).
- [ ] **Step 2: Run** `npx vitest run packages/core/src/stats/flush.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `dayKey` reads `year`, `month` and `day` from `Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t)`. `dayWrites` splits `day` into month `YYYY-MM` and segment `DD`. Re-export `dayKey` and `dayWrites`.
- [ ] **Step 4: Run** the test, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 4: Rebuilt days (#9 bug 1)

**Files:**
- Create: `packages/core/src/stats/rebuild.ts`
- Test: `packages/core/src/stats/rebuild.test.ts`
- Modify: `packages/core/src/stats/day.ts` (export `ItemKind`), `packages/core/src/stats/flush.ts` (export `StoredDay`), `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `EntryState`, `categoryOf`, `answerCounters`, `addCounters`, `emptyCounters`, `ItemKind`, `dayKey`, `StoredDay`.
- Produces:
  - `type RebuiltDay = DayCounters & { readonly approx: true }`
  - `rebuildDays(input: { readonly entries: Readonly<Record<string, EntryState>>; readonly stored: Readonly<Record<string, StoredDay>>; readonly timeZone: string; readonly kinds: Readonly<Record<string, ItemKind>> }): Record<string, RebuiltDay | StoredDay>`

- [ ] **Step 1: Write the failing tests.** Import `rebuildDays` through `../index.ts`. Build `entries` with `importLegacyEntry` over the fixture. Build `kinds` from the `items` of `seed/L01.json` and `seed/H01.json` as `{lessonId}:{itemId} -> kind`.
  - `test('the fixture rebuilds the legacy days')`: `rebuildDays({ entries, stored: {}, timeZone: 'Europe/Berlin', kinds })` equals `LEGACY_DAYS` from Facts, 16 days, `hint: 0`, `ms: 0`, `approx: true`.
  - `test('an item answer just before its exercise second counts once')`: case A of Facts. Expect `n: 1`. Legacy gave 2.
  - `test('an item answer one second after an exercise counts')`: case B of Facts. Expect `n: 2`. Legacy gave 1.
  - `test('a port answer and its linked item count once')`: exercise and item `recent` with the same `t`. Expect `n: 1`, category `gram`.
  - `test('port outcomes count as their legacy outcome')`: one entry with `recent` `alt`, `hint`, `skip` on one day. Expect `ok: 1, typo: 1, wrong: 1, hint: 1`.
  - `test('a stored day replaces the rebuilt day')`: `stored` holds `'2026-09-01'` with `n: 99`. The result for that key is the stored day, with no `approx`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/stats/rebuild.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Collect `Math.round(t / 1000)` of every `recent` answer of a key with `:ex:`. Skip an answer of any other key when that set holds its second `s` or `s + 1`. Count each kept answer with `answerCounters({ outcome, hinted: false, ms: 0, category })` under `dayKey(t, timeZone)`. Mark each rebuilt day `approx: true`. Then each stored day replaces its key. Re-export `rebuildDays`.
- [ ] **Step 4: Run** the test, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 5: Session mix

**Files:**
- Create: `packages/core/src/session/mix.ts`
- Test: `packages/core/src/session/mix.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `EntryState`, `DAY`, `intervalBucket` from Task 2.
- Produces:
  - `type CardType = 'vocab' | 'cloze' | 'fix' | 'gap' | 'choice' | 'translate'`
  - `type MixCard = { readonly key: string; readonly type: CardType; readonly state: EntryState | null }`
  - `buildMix(input: { readonly items: readonly MixCard[]; readonly exercises: readonly MixCard[]; readonly minutes: number; readonly now: number; readonly modelGrading: boolean }, random: () => number): { readonly cards: readonly MixCard[]; readonly seconds: number }`

- [ ] **Step 1: Write the failing tests.** Import `buildMix` through `../index.ts`. Items are the seed items in lesson order `L01`, `H01`, typed `vocab` for kind `vocab` and `cloze` for kind `correction`. Exercises are the seed exercises in lesson order, typed by their `type`. States come from `importLegacyEntry` over the fixture. `H01:ex:H01-e03` and `H01:ex:H01-e04` are not in the fixture, so their state is `null`, as legacy had no entry. `random` cycles `SEQ` from Facts and counts its draws. `now` is `NOW`.
  - `test.each` over the four measured mix cases of Facts: the keys of `cards`, `seconds` and the draw count equal the legacy values.
  - `test('translate leaves the mix while model grading is off')`: no card has type `translate` in the model-off cases.
  - `test('a hard translate exercise gets the hard bonus')`: no items, `modelGrading` true, 10 minutes, `random` always 0. Two translate exercises with equal states except the hard flag, the hard one second in input. The hard one comes first. Decision 1.
  - `test('a session with no cards is empty')`: empty `items` and `exercises` give `{ cards: [], seconds: 0 }`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/session/mix.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The rules are not fixed by the signature:
  - Seconds per type: vocab 20, cloze 25, fix 40, gap 30, choice 20, translate 60. The budget is `minutes * 60`.
  - Draw `random` once per card, in this order: every item, then every non-translate exercise, then every translate exercise only when `modelGrading`.
  - Item weight: `(state ? (state.dueAt <= now ? 2 : 0) : 1.5) + (6 - intervalBucket(state)) * 0.3 + (hard ? 3 : 0) + random()`.
  - Staleness: no state gives `3 + random()`. Else `(last recent answer is wrong or skip ? 2 : 0) + Math.min((now - (lastReviewAt ?? 0)) / DAY / 7, 2) + random() * 0.8`.
  - Grammar and translate weight is staleness plus 3 if hard. Legacy gave `translate` no hard bonus. Decision 1.
  - `hard` means `state?.hard?.state === 'hard'`. Each pool sorts by weight, highest first, stable.
  - Shares: item 0.5. Grammar 0.33 with a non-empty translate pool, else 0.5. Translate 0.17 or 0.
  - Pick while the total is below the budget: the non-empty pool with the lowest spent over share, ties in the order item, grammar, translate. Stop when every pool is empty.
  - Interleave the picked cards. Each step takes the next picked card of the kind with most picked cards left, other than the previous kind if another kind has picked cards left. Ties in the order item, grammar, translate.
  - Re-export `buildMix`.
- [ ] **Step 4: Run** the test, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 6: mergeProgress

**Files:**
- Create: `packages/core/src/progress/merge.ts`
- Test: `packages/core/src/progress/merge.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `EntryState`, `ReviewLogRecord` from `packages/core/src/log/record.ts`, `StoredDay` from Task 3.
- Produces:
  - `type ProgressCopy = { readonly entries: Readonly<Record<string, EntryState>>; readonly log: Readonly<Record<string, ReviewLogRecord>>; readonly days: Readonly<Record<string, StoredDay>> }`
  - `mergeProgress(live: ProgressCopy, recovered: ProgressCopy): ProgressCopy`

- [ ] **Step 1: Write the failing tests.** Import `mergeProgress` through `../index.ts`. Build states with `newEntry` and spread fields.
  - `test('keeps the later review of the same entry')`: live `lastReviewAt NOW - DAY`, recovered `NOW` keeps recovered. Swapped, it keeps live.
  - `test('keeps the entries of both copies when they are disjoint')`: live `a`, recovered `b` give `a` and `b`.
  - `test('a reviewed entry wins over one never reviewed')`: recovered `lastReviewAt NOW`, live `null` keeps recovered.
  - `test('an equal review time keeps the live entry')`: live hard flag `hard`, recovered `null`. The result has `hard`.
  - `test('merges the review log records of two copies as a union')`: ids `r1, r2` and `r2, r3` give `r1, r2, r3`. `r2` is the live record.
  - `test('keeps the larger value of each day counter')`: live `{ n: 5, ok: 2, cat: { gram: { n: 2, ok: 1 } } }`, recovered `{ n: 3, ok: 3, cat: { gram: { n: 1, ok: 1 }, corr: { n: 1, ok: 1 } } }`. Expect `n: 5, ok: 3, cat: { gram: { n: 2, ok: 1 }, corr: { n: 1, ok: 1 } }`. Other counters are 0 in both.
  - `test('keeps the live buckets of a day, else the recovered ones')`.
  - `test('keeps a day that only one copy holds')`.
- [ ] **Step 2: Run** `npx vitest run packages/core/src/progress/merge.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `mergeProgress` per the rulings above. Re-export it.
- [ ] **Step 4: Run** the test, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Report** the changed files.

### Task 7: Docs for the owner decisions

**Files:**
- Modify: `docs/superpowers/specs/stage-1-core-logic.md:109`
- Modify: `docs/legacy-app.md:17`
- Modify: `docs/migration.md:11`
- Modify: `docs/superpowers/specs/stage-3-data.md:220`

Docs rules: short sentences, one idea each, no em-dashes, no semicolons, at most 150 words per prose section. Read `docs/glossary.md` first.

- [ ] **Step 1: Spec, decision 1.** After line 109 of `stage-1-core-logic.md` add the bullet: ``- The port gives +3 to every hard entry. Legacy skipped `translate` exercises.``
- [ ] **Step 2: Legacy reference, decision 1.** In `docs/legacy-app.md:17` replace `; hard items +3 weight.` with `. Hard items and hard grammar exercises +3 weight, hard translations none.`
- [ ] **Step 3: Migration, decision 2.** Under step 6 of "Before cutover" in `docs/migration.md`, add the indented lines `The import copies the legacy stored days from 2026-11-02 on into the stats months.` and `Older days are rebuilt from the per-entry answers.`
- [ ] **Step 4: Data spec, decision 3.** After line 220 of `stage-3-data.md`, in "Backup and restore", add the bullet: ``- A restore from a copy taken between an answer and its override can keep one extra `wrong` in that day.``
- [ ] **Step 5: Run** `npm run docs:links`, then `npm run check`. Expected: PASS.
- [ ] **Step 6: Report** the changed files.

## Acceptance criteria

- [ ] `stage-1-core-logic.md:97`: day counters match legacy on the fixtures. Tasks 1 and 4.
- [ ] `stage-1-core-logic.md:98`: the interval is due minus last review, rounded. Task 2.
- [ ] `stage-1-core-logic.md:99`: a mapped box 3 entry counts as mastered. Task 2.
- [ ] `stage-1-core-logic.md:100`: 7 buckets with edges 1, 3, 7, 16, 35, 90. Task 2.
- [ ] `stage-1-core-logic.md:101`: a flush carries the histogram as `buckets`. Task 3.
- [ ] `stage-1-core-logic.md:102`: mastered is an interval of at least 7 days. Task 2.
- [ ] `stage-1-core-logic.md:103`: tests cover both #9 bugs. Tasks 3 and 4.
- [ ] `stage-1-core-logic.md:107`: shares and hard weight as legacy. Task 5.
- [ ] `stage-1-core-logic.md:108`: the weight uses the bucket instead of `box`. Task 5.
- [ ] `stage-1-core-logic.md:109`: the mix matches legacy on the fixture. Task 5.
- [ ] `architecture.md:238`: model-graded exercises leave the mix while model features are off. Task 5.
- [ ] `stage-3-data.md:114-115`: increments target `days.{DD}.{counter}` as path segments. Task 3.
- [ ] `stage-3-data.md:121`: `buckets` is a set, not an increment. Task 3.
- [ ] `adr/0007-data-model.md:165`: day keys use the account timezone. Task 3.
- [ ] `adr/0007-data-model.md:167-168`: later review, larger counter, log union. Task 6.
- [ ] `stage-3-data.md:246-247`: `packages/core/src/progress/merge.test.ts` covers the conflict, disjoint entries and the log union. Task 6.
- [ ] Decision 1: every hard entry gets +3 in the mix. The spec and `docs/legacy-app.md:17` say so. Tasks 5 and 7.
- [ ] Decision 2: `docs/migration.md` names the copy of the legacy stored days. Task 7.
- [ ] Decision 3: `stage-3-data.md` names the override limit of a restore. Task 7.
- [ ] #9: day counters merge with increments, never whole-document writes. Task 3.
- [ ] #44: each rule has a test on the synthetic fixtures. `npm run check` passes.

## Review

To be filled after execution.
