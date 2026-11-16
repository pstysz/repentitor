# Stage spec: Core logic

Status: Draft. It holds the mechanisms of stage "Core logic" in [roadmap.md](../../roadmap.md#stage-1-core-logic).

The roadmap holds the deliverables and the exit criteria of the stage.
This file holds the tool settings, the core mechanisms and the checks behind them.

## Pull requests

Each PR closes its own issue in the "Stage 1: Core logic" milestone.

| Order | PR | Issues |
|---|---|---|
| 1 | ADR 0012 and this spec | #30 |
| 2 | Workspace, Biome, Vitest, `npm run check`, CI, Dependabot, `npm audit`, hook tests, agent tooling | #34, #31 |
| 3 | Harness fixes | #8, #10, #12 |
| 4 | Legacy review-state fixture, scheduler, legacy mapping, answer checking | #42 |
| 5 | Stats, session mix, `mergeProgress` | #9, #44 |
| 6 | Split, hash, the zod lesson schema, the `crossword` builder | #45 |

## Scheduler

The decision and its bounds are in [ADR 0012](../../adr/0012-repetition-algorithm.md).

- `packages/core/src/srs/` wraps `ts-fsrs`. A Biome `noRestrictedImports` rule allows `ts-fsrs` only there.
- The scheduler uses `DefaultScheduler()` with FSRS-7, `desiredRetention` 0.9 and `enableFuzz` on.
- Default weights, learning steps and the maximum interval come from the library.
- `DefaultScheduler()` is async, so core creates the scheduler once at start and passes it in.
- `review(scheduler, state, outcome, now)` returns the next entry state and the `k`, `t`, `g` and `o` of its record. The answer path adds `ms`, `reviewId` and `fix`.
- It maps the outcome to a rating per the [rating table](../../adr/0012-repetition-algorithm.md#rating).
- An exercise answer reviews the exercise entry and its linked item, as in legacy. Both records go into one write.
- A generated card reviews only the entry it came from, as in legacy. That entry can be an item, an exercise or an own word.
- The override is offered only while the answer's result is shown, as in legacy. So no later review exists.
- The override of a wrong verdict recomputes every entry the answer touched from its state before the answer.
- The recompute runs the answer path, auto-removal included.
- The override keeps the entry's current hard flag, so a flag set on the result screen survives it.
- The override uses the outcome `alt` and appends records whose `fix` names the corrected `reviewId`.
- Legacy recomputed only the linked item on an override. The port also recomputes the exercise entry.
- A hard entry's due date is capped at its last review plus 7 days.
- Times cross the core boundary as epoch milliseconds. Core converts them to the library's `Date` values.

## Entry state

- The entry state holds the FSRS-7 card fields of the installed `ts-fsrs` type, plus `v`, `recent` and `hard`.
- `recent` holds the last 8 answers as `{t, o}`, time and outcome, as the legacy `history` did.
- Every field is present in every state, per the [Data stage spec](stage-3-data.md#writes-across-devices).
- The hard-entry suggestion and auto-removal port the legacy rules and read `recent`.
- The auto-removal gap is 3 days minus 3 hours, as in the legacy code.
- Those rules count `alt` as correct, `hint` as typo and `skip` as wrong, as the legacy outcome did.
- ADR 0007 sizes a progress entry at about 440 bytes. The scheduler PR measures a full entry on the fixture.
- A larger entry re-estimates the [bounds of ADR 0007](../../adr/0007-data-model.md#bounds) in the same PR.

## Legacy mapping

The source shape is `data/users/{uid}/profile/srs/{key}` in [legacy-app.md](../../legacy-app.md#data-model-artifact-db).

| Legacy | Entry state |
|---|---|
| `due` | `due`, unchanged |
| `box` 1 to 6 | review state, stability equal to the box interval in days |
| `box` 0, `seen` 0 | new |
| `box` 0, `seen` above 0 | state Relearning, with the stability and fast stability of the library's first Again rating |
| `seen`, `right` | difficulty from the error rate `(seen - right) / seen`, `reps` equal to `seen`, `lapses` equal to `seen - right` |
| `history` | `recent`, and one review log record per answer |
| `hard/{key}` `state`, `at`, `auto` | `hard: {state, at, auto}`, due date unchanged |
| `hard/{key}` `explain` | the `explanations` entry of the lesson or word page |

- Difficulty maps the error rate linearly onto the library range.
- Below 3 answers difficulty is the library's initial difficulty for a first Good rating.
- Box 1 to 6 sets the fast stability to 0.8 times the stability, the library's ratio on a first rating.
- `lastReviewAt` is the legacy `updatedAt`, which `nextSrs` sets at each answer.
- Imported records get a `reviewId` derived from the entry key and the time, so a repeated import adds nothing.
- The fixture `seed/legacy-review-state.json` covers each box, a hard entry, an entry without history and one with 8 answers.

## Review log record

| Field | Content |
|---|---|
| map key | `reviewId`, generated on the client |
| `k` | entry key |
| `t` | answer time, epoch milliseconds |
| `g` | rating, 1 to 3 |
| `o` | outcome: `correct`, `alt`, `typo`, `hint`, `wrong` or `skip` |
| `ms` | answer duration, or `null` for an imported record |
| `fix` | the `reviewId` this record corrects, or `null` |

A reader of the log drops every record that a later record names in `fix`.

## Answer checking

- The rules are in [Answer checking](../../legacy-app.md#answer-checking) of legacy-app.md.
- The fixture tests cover each verdict, both typo lengths and both strict flags.
- The port reads the contraction tables by own keys only. Legacy also matched prototype names such as `constructor`.

## Stats

- The day counters `n`, `ok`, `typo`, `wrong`, `hint`, `ms` and `cat` match legacy on the synthetic fixtures.
- The interval of an entry is its due date minus its last review, rounded to whole days.
- Rounding absorbs the legacy due dates, which sit one hour early. A mapped box 3 entry then counts as mastered.
- The interval histogram has 7 buckets with the edges 1, 3, 7, 16, 35 and 90 days.
- Each day flush stores the histogram as `buckets` in its day, as legacy stored `boxes`.
- "Mastered" counts entries with an interval of at least 7 days.
- Tests cover both legacy daily-stats bugs of issue #9.

## Session mix

- The shares and the hard-entry weight are in [Features](../../legacy-app.md#features-version-6-2026-11-02) of legacy-app.md.
- Legacy weights an entry by `(6 - box) * 0.3`. The port uses the histogram bucket of the entry instead of `box`.
- A mapped entry keeps its legacy bucket, so the mix matches legacy on the fixture.
- The port gives +3 to every hard entry. Legacy skipped `translate` exercises.

## Checks

- `npm run check` runs Biome, typecheck and unit tests, identically in `pre-commit` and CI.
- `npm run check` includes a docs link check. It resolves every relative link and every backticked repository path.

## CI

- CI checks the PR title with commitlint and the PR body with gitleaks. gitleaks scans full history in CI.
- CI workflows set `permissions: contents: read`, a `concurrency` group that cancels older runs, and `timeout-minutes`.

## Dependency updates

- The Dependabot schedule and grouping are in [Repository and delivery](../../architecture.md#repository-and-delivery).
- Dependabot uses the commit prefixes `build:` for npm and `ci:` for GitHub Actions.
- A weekly `npm audit` workflow opens an issue on failure, or updates the open one.

## Lint and types

- Biome turns on its a11y and React hooks rules, and its floating-promise rule if the installed version has one.
- A Biome `noRestrictedImports` rule keeps Firebase and Node imports out of `packages/core`.
- `tsconfig.base.json` adds `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` and `noImplicitReturns`.
- knip runs with `includeEntryExports`.
- The repository adds coverage, `.editorconfig`, `engines` and `.nvmrc`. `engines` and `.nvmrc` name Node 24.
- `commitlint.config.js` becomes `commitlint.config.cjs`, because the tooling PR sets `"type": "module"` in the root `package.json`.
- The language server for agents is `tsc --lsp` of TypeScript 7, through a project plugin.
- dependency-cruiser is a later option, once a third workspace lands.

## Hooks

- Vitest tests run the `commit-msg`, `pre-commit` and `pre-push` hooks as subprocesses.
- A PostToolUse hook runs `biome check --write` on each file an agent edits.

## Branch review

- The branch review gives a verdict per acceptance criterion: `met` with `file:line` or a test, `not met` or `not verifiable`.
- It extends the reviewer report contract of the `commit-changes` skill.
- A defect found after the first review gets a test, a lint rule or a hook in the same PR.
