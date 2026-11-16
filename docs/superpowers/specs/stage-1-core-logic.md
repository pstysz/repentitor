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
| 7 | Guard gaps after #43 | #46 |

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

## Lesson split

The heading strategy of [Lesson sources](../../architecture.md#lesson-sources) ports step 2 of `sync/PROMPT.md`.

- `splitSections(text)` returns the sections, the preamble and the repeated ids.
- Line ends `\r\n` and `\r` become `\n` first. Lines split at `\n` only, so `\v` and other breaks stay inside a line.
- A heading is a line that matches `^# (Lesson|HOMEWORK) (\d+)`. The match is case-sensitive, as in legacy.
- The section id is `L` or `H` plus the number, zero-padded to 2 digits.
- A section's text runs from its heading line to the line before the next heading. The lines join with `\n`.
- The text is then stripped with the whitespace set of Python `str.strip()`, as in the legacy job.
- That set differs from `String.prototype.trim()` on U+001C to U+001F, U+0085 and U+FEFF.
- A section holds `id`, `kind`, `number`, `text` and `chars`.
- `chars` counts the code points of the text after the heading line, stripped the same way.
- Text before the first heading is the preamble. It is not a section.
- A repeated id is an error. The result then names the repeated ids and holds no sections.
- A text without a heading yields no sections. The model split of [Stage 7](../../roadmap.md#stage-7-claude-integration) handles it.
- The legacy rule that skips a changed section of under 300 characters stays in sync. Core only reports `chars`.

## Section hash

- `hashSection(text)` returns the first 16 lowercase hex characters of SHA-256 over the UTF-8 bytes of the text.
- It matches the legacy `sync.sections` hash, so the import of [migration.md](../../migration.md#before-cutover) can seed hashes.
- It uses Web Crypto `crypto.subtle.digest`, which browsers and Node 24 provide. So it is async and adds no dependency.
- The tests compare it with hashes that Python `hashlib` computes on the synthetic source fixture.
- A section whose hash differs from legacy is regenerated by the first sync. The cutover check of [migration.md](../../migration.md#cutover) shows it.

## Lesson schema

- `lessonSchema` is a zod 4 schema of the lesson content of `schemaVersion` 1.
- `lessonShape` holds the structure: types, enums, literals, required keys and strict objects.
- The stage that first calls the model converts `lessonShape` to the JSON schema of [ADR 0005](../../adr/0005-lesson-pipeline-code-and-claude-api.md#decision) and tests it.
- `lessonSchema` adds the value rules and the cross-field rules to `lessonShape`.
- Objects are strict, so an unknown key fails.
- The import of [migration.md](../../migration.md#before-cutover) parses the legacy export with `lessonSchema`.
- The stored fields of [`lessons/{lessonId}`](stage-3-data.md#fields-per-document), such as `promptVersion`, are outside it.

| Object | Required | Optional |
|---|---|---|
| lesson | `schemaVersion`, `id`, `kind`, `number`, `title`, `topic`, `date`, `dateApprox`, `order`, `items`, `grammar`, `exercises` | none |
| `vocab` item | `id`, `kind`, `pl`, `en`, `accept`, `alt`, `context`, `note`, `tags`, `source` | `strictPunct`, `strictSpelling` |
| `correction` item | `id`, `kind`, `pl`, `full`, `answer`, `accept`, `alt`, `note`, `tags`, `source`, and exactly one of `cloze` or `wrong` | `context`, `strictPunct`, `strictSpelling` |
| grammar | `id`, `title`, `rule`, `examples` of `{en, ok}`, `source` | none |
| `gap` and `fix` exercise | `id`, `type`, `prompt`, `sentence`, `answer`, `accept`, `alt`, `explain` | `itemId`, `strictPunct` |
| `choice` exercise | `id`, `type`, `prompt`, `sentence`, `options`, `answer`, `explain` | `accept`, `alt`, `itemId`, `strictPunct` |
| `translate` exercise | `id`, `type`, `prompt`, `pl`, `answer`, `accept`, `explain` | `alt`, `itemId`, `strictPunct` |

- `id` matches `^[LH]\d{2,}$`. `L` goes with kind `lesson` and `H` with `homework`. The digits equal `number`, zero-padded to 2 digits, as the split builds them.
- `date` is a calendar date `YYYY-MM-DD`. `order` is above 0.
- `source` is `tutor`, `homework` or `claude`.
- Strings are non-empty, except an item `note`, which may be empty. `accept` holds at least 1 entry, `options` at least 2 and `examples` at least 1.

The cross-field rules port the validation of step 4 of `sync/PROMPT.md`.

- Ids are unique within `items`, within `grammar` and within `exercises`.
- A `correction` item has exactly one of `cloze` and `wrong`. The shape has both as optional.
- Every `itemId` names an item of the same lesson.
- A `choice` answer is one of its `options`. A `gap` sentence and a `correction` `cloze` contain `___`.
- The lesson's JSON is under 100,000 UTF-8 bytes.
- Tests parse the seed lessons and break each rule once.

## Crossword

- `buildCrossword(words, seed)` places crossword words on a grid. The app picks them in a later stage.
- A crossword word is `{id, answer, clue}`. Its `id` names the card it comes from.
- The answer becomes upper case. Spaces, hyphens and apostrophes are dropped.
- `enumeration` holds the letter count of each part between spaces and hyphens. `wake up` gives `[4, 2]`.
- A word is skipped when its answer keeps a character outside A to Z.
- A word is also skipped below 2 or above 15 letters, when it repeats an earlier answer, or when no place fits.
- Words go in order of letter count, longest first. The seed breaks ties. The same words and seed give the same grid.
- The first word runs across. Each next word crosses a placed word at a shared letter.
- A place fits when no letter conflicts, no word touches another outside a crossing and the grid stays within 15 by 15 cells.
- Among fitting places the most crossings win, then the smallest grid area, then the first in placement order.
- The result holds `width`, `height`, `cells`, the numbered `entries` and the `skipped` words with their reason.
- Numbers follow reading order. An across and a down entry that start on one cell share its number.
- Tests use the vocabulary of the seed lessons and synthetic word lists.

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

- Vitest tests run the `commit-msg`, `pre-commit`, `pre-merge-commit` and `pre-push` hooks as subprocesses.
- `pre-merge-commit` runs `pre-commit`. `cherry-pick` without a conflict, a plain `rebase` and `commit-tree` run neither `pre-commit` nor `commit-msg`.
- `pre-push` scans the outgoing commits and their messages with gitleaks.
- A PostToolUse hook runs `biome check --write` on each file an agent edits.

## Branch review

- The branch review gives a verdict per acceptance criterion: `met` with `file:line` or a test, `not met` or `not verifiable`.
- It extends the reviewer report contract of the `commit-changes` skill.
- A defect found after the first review gets a test, a lint rule or a hook in the same PR.
