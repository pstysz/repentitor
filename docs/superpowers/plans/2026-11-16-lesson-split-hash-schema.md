# Lesson Split, Hash, Schema and Crossword Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the lesson split, the section hash, the zod lesson schema of `schemaVersion` 1 and the crossword builder to `packages/core`.

**Architecture:** `packages/core/src/lesson/` holds the split, the hash and the schema. `packages/core/src/crossword/` holds the builder. Every function is pure. The hash uses the global Web Crypto API. The builder takes its seed as input.

**Tech Stack:** TypeScript 7.0.2, zod 4.6.7, Vitest 5.1.0, Biome 2.6.6, knip 6.44.1.

**Spec:** `docs/superpowers/specs/stage-1-core-logic.md`, row 6 of Pull requests, sections Lesson split, Section hash, Lesson schema and Crossword. Issue #45.

## Global Constraints

- All edits and commands run in the worktree `.claude/worktrees/45-lesson-split-hash-schema`. Never touch the main checkout.
- Tasks run one after another, because each edits `packages/core/src/index.ts`.
- Biome `noExcessiveCognitiveComplexity` is an error. Split long loops and rule walkers into small functions.
- Code, comments, tests and fixtures in English. No comments except for a hack.
- Subagents never commit. Each task ends by reporting its changed files. The main session commits.
- `npm run check` passes after every task.
- Core imports nothing from Firebase and nothing from Node. Biome `noNodejsModules` covers tests too, so tests load fixtures by JSON import.
- Core never calls `Date.now()` or `Math.random()`. The crossword seed is an input.
- A name gets `export` only in the task where another file first imports it. A test counts as an importer.
- `packages/core/src/index.ts` re-exports only names that a test of the same task imports through it.
- Optional schema fields use `.exactOptional()`, never `.optional()`.
- A measured value in a test that differs at run time is a stop. Report it. Do not edit the expected value.

## Facts

- `documented: docs/superpowers/specs/stage-1-core-logic.md:95-111` split rules: heading regex, id padding, `\n` join, Python strip set, `chars`, preamble, repeated ids, no heading.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:113-119` hash: 16 lowercase hex characters of SHA-256 over UTF-8, Web Crypto, async.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:121-153` schema: two layers, strict objects, field table, value rules, cross-field rules.
- `documented: docs/superpowers/specs/stage-1-core-logic.md:155-168` crossword rules.
- `documented: sync/PROMPT.md:12` legacy split and hash. `sync/PROMPT.md:25` legacy validation.
- `documented: docs/migration.md:18` the import seeds hashes by comparing section text, so the hash must match legacy.
- `documented: biome.json:33` `noNodejsModules` applies to `packages/core/**`.
- `documented: biome.json:5` Biome ignores `seed/`.
- `measured: node_modules/.bin/tsc -p <probe> (7.0.2)` with the base tsconfig and `types: []`: `crypto.subtle.digest` and `TextEncoder` compile.
- `measured: python3 hashlib` on `seed/source.json`, written by the main session, with the legacy split: `L01` `1e9632775a7a7514` chars 88, `H01` `089805e69dd24064` chars 59, `L02` `f48bff0c7845d042` chars 0, `L03` `e93508544cac4f83` chars 31.
- `measured: python3 str.strip()` strips `\u001c` and `\u0085` and keeps `﻿`.
- `measured: zod 4.6.7 probe under tsc 7.0.2`: `.optional()` infers `T | undefined` and fails TS2375 under `exactOptionalPropertyTypes`. `.exactOptional()` compiles, accepts a missing key and rejects an explicit `undefined`.
- `measured: zod 4.6.7 probe`: `z.strictObject` rejects an unknown key. `z.discriminatedUnion` with `superRefine` on the parent works. `z.toJSONSchema` turns a discriminated union into `oneOf`.
- `measured: npm view zod@4.6.7` published 2026-10-12.
- `measured: Python shape check of the local legacy lessons, main session only`: key sets, field types, `examples` keys `{en, ok}`, non-empty strings, array minimums, id uniqueness per collection, `itemId`, `choice` options, `gap` blanks, `cloze` or `wrong`, dates and byte size match the spec rules. The only exception is `source`, which `docs/migration.md:12` maps. Step 7 of Task 2 re-checks this with `lessonSchema` itself.
- `measured:` the seed vocabulary is `wake up` in `seed/L01.json` and `deadline` in `seed/H01.json`.

## Review Focus

- A Doc export with `\r\n` line ends gives the same hashes as one with `\n`. Task 1 tests it.
- A heading with a suffix, such as `# Lesson 3 – past simple`, still opens section `L03`, and its non-ASCII dash hashes as UTF-8. Task 1 fixture.
- A model output with an extra key, or a correction with both `cloze` and `wrong`, fails before any write. Task 2 tests it.
- A multi-word answer such as `wake up` enters the crossword as `WAKEUP` with enumeration `[4, 2]`. Task 3 tests it.
- No two crossword entries touch outside a crossing, so the grid holds no unintended word. Task 3 checks every grid with one validator.

---

### Task 1: Lesson split and section hash

**Files:**
- Read: `seed/source.json`, written by the main session. Do not edit it.
- Create: `packages/core/src/lesson/split.ts`, `packages/core/src/lesson/split.test.ts`
- Create: `packages/core/src/lesson/hash.ts`, `packages/core/src/lesson/hash.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Produces:
  - `type Section = { readonly id: string; readonly kind: 'lesson' | 'homework'; readonly number: number; readonly text: string; readonly chars: number }`
  - `type SplitResult = { readonly sections: readonly Section[]; readonly preamble: string; readonly duplicates: readonly string[] }`
  - `splitSections(text: string): SplitResult`
  - `hashSection(text: string): Promise<string>`

- [ ] **Step 1: Write the failing tests**

`seed/source.json` is `{"lines": [...]}`. The tests join `lines` with `\n`. Line 14 is `# Lesson 3 – past simple`.

`split.test.ts`:
- `splits the source fixture into sections`: ids `['L01', 'H01', 'L02', 'L03']`, kinds `lesson`, `homework`, `lesson`, `lesson`, numbers `1, 1, 2, 3`, `chars` `88, 59, 0, 31`, `duplicates` `[]`.
- `keeps the heading line and strips the section text`: `L01.text` is `'# Lesson 1\nPresent Simple and daily routines.\nI WAKE UP at seven every day.\nShe WORKS in an office.'`. `L02.text` is `'# Lesson 2'`.
- `returns text before the first heading as the preamble`: `'Notes for the synthetic learner.'`.
- `treats \r\n and \r as \n`: the fixture joined with `\r\n` and with `\r` gives the same sections as with `\n`.
- `keeps \v inside a line`: `'# Lesson 1\nA\vB'` gives one section with text `'# Lesson 1\nA\vB'`.
- `pads the number to two digits`: `'# Lesson 7'` gives `L07`. `'# HOMEWORK 12'` gives `H12`. `'# Lesson 007'` gives `L07` with number 7.
- `matches headings case-sensitively`: `'# lesson 1'` and `'# Homework 1'` give no sections and stay in the preamble.
- `strips like Python str.strip`: `'# Lesson 1\nA\u001c\u0085'` gives text `'# Lesson 1\nA'`. `'# Lesson 1\nA﻿'` keeps `﻿`.
- `reports repeated ids with no sections`: `'# Lesson 1\nA\n# Lesson 1\nB'` gives `sections` `[]` and `duplicates` `['L01']`.
- `returns no sections without a heading`: `'Free notes.'` gives `sections` `[]`, `duplicates` `[]`, `preamble` `'Free notes.'`.

`hash.test.ts`:
- `matches the Python hashes of the source fixture`: `hashSection` of each fixture section text gives `1e9632775a7a7514`, `089805e69dd24064`, `f48bff0c7845d042`, `e93508544cac4f83`.
- `returns 16 lowercase hex characters`: matches `/^[0-9a-f]{16}$/`.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run packages/core/src/lesson`
Expected: FAIL, the modules do not exist.

- [ ] **Step 3: Implement `splitSections` in `split.ts` and `hashSection` in `hash.ts`**

- Heading regex `/^# (Lesson|HOMEWORK) (\d+)/`. The id number is `String(Number(digits)).padStart(2, '0')`.
- The strip set is the Python `str.isspace()` set: `\t \n \v \f \r`, U+001C to U+001F, space, U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000.
- `chars` counts code points with `[...s].length` on the stripped text after the first `\n`, stripped again. It is 0 without a second line.
- `hashSection` uses `crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))`.
- Export `splitSections` and `hashSection` from `index.ts`. The tests import them from `../index.ts`.

- [ ] **Step 4: Run the tests and `npm run check`**

Expected: the new tests pass. `npm run check` exits 0.

- [ ] **Step 5: Report the changed files**

### Task 2: Lesson schema

**Files:**
- Modify: `packages/core/package.json`, `package-lock.json`
- Create: `packages/core/src/lesson/schema.ts`, `packages/core/src/lesson/schema.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Produces:
  - `lessonShape`: a `z.strictObject` of the lesson structure.
  - `lessonSchema`: `lessonShape.superRefine(...)` with the value rules and the cross-field rules.
  - `type Lesson = z.infer<typeof lessonSchema>`

- [ ] **Step 1: Main session installs zod before dispatch**

Run: `npm install zod@4.6.7 --save-exact -w packages/core`
Expected: `packages/core/package.json` lists `"zod": "4.6.7"`.

- [ ] **Step 2: Write the failing tests in `schema.test.ts`**

- `parses the seed lessons`: `lessonSchema.safeParse` of `seed/L01.json` and `seed/H01.json` succeeds.
- One test per rule. Each starts from a deep copy of `seed/L01.json`, breaks one thing and expects failure, with the issue path where one applies:
  - an unknown key on the lesson, on an item and on an exercise
  - `schemaVersion` 2
  - `id` `'X01'`, `id` `'L1'`, `id` `'H01'` on kind `lesson`, `id` `'L02'` with `number` 1
  - `date` `'2026-02-30'` and `'2026-1-12'`
  - `order` 0
  - `source` `'teacher'`
  - an empty `pl`, an empty `accept` entry and `accept` `[]`
  - a correction with both `cloze` and `wrong`, and one with neither
  - a vocab item without `context`
  - a `choice` exercise with 1 option, and one whose answer is not an option
  - a `gap` sentence without `___`
  - an `itemId` that names no item
  - a repeated item id, a repeated grammar id and a repeated exercise id
  - grammar with `examples` `[]`
  - a lesson of 100,000 or more UTF-8 bytes, built by a long `topic`
- Cases that pass:
  - an item `note` of `''`
  - a correction with `wrong` and no `cloze` or `context`
  - a `choice` exercise without `accept` and `alt`, and a `choice` sentence without `___`
  - a `translate` exercise without `alt`
  - the same id in `items` and in `grammar`
  - `id` `'L100'` with number 100
- `lessonShape accepts what only the value rules reject`: `lessonShape` parses the lesson with `order` 0 and the one with `accept` `[]`.
- `feeds a parsed item to checkAnswer`: a parsed seed lesson typed as `Lesson` passes its vocab item's `accept`, `alt` and `strictPunct ?? false`, `strictSpelling ?? false` to `checkAnswer`. `'wake up'` gives `correct`. This proves `.exactOptional()` under the repository tsconfig.

- [ ] **Step 3: Run the tests and see them fail**

Run: `npx vitest run packages/core/src/lesson/schema.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 4: Implement `schema.ts`**

- Items: `z.discriminatedUnion('kind', ...)`. Exercises: `z.discriminatedUnion('type', ...)`. Fields follow the table at `stage-1-core-logic.md:131-139`.
- `number` is `z.int()`. `schemaVersion` is `z.literal(1)`. `source` is `z.enum(['tutor', 'homework', 'claude'])`.
- `lessonShape` holds no `.min()`, `.regex()` or other value check.
- The `superRefine` adds one issue per broken rule, with its path.
- The 100,000-byte rule measures `new TextEncoder().encode(JSON.stringify(lesson)).length`.
- Export `lessonShape`, `lessonSchema` and the `Lesson` type from `index.ts`. The test imports all three through `../index.ts`.

- [ ] **Step 5: Run the tests and `npm run check`**

Expected: the new tests pass. `npm run check` exits 0.

- [ ] **Step 6: Report the changed files**

- [ ] **Step 7: Main session parses the local legacy lessons**

A scratch script outside the repository runs `lessonSchema` on each local legacy lesson after the `source` mapping.
Expected: every lesson passes. A failure is a stop before Task 3.

### Task 3: Crossword builder

**Files:**
- Create: `packages/core/src/crossword/build.ts`, `packages/core/src/crossword/build.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Produces:
  - `type CrosswordWord = { readonly id: string; readonly answer: string; readonly clue: string }`
  - `type CrosswordEntry = { readonly id: string; readonly number: number; readonly row: number; readonly col: number; readonly direction: 'across' | 'down'; readonly answer: string; readonly enumeration: readonly number[]; readonly clue: string }`
  - `type SkipReason = 'chars' | 'length' | 'duplicate' | 'noFit'`
  - `type Crossword = { readonly width: number; readonly height: number; readonly cells: readonly (readonly (string | null)[])[]; readonly entries: readonly CrosswordEntry[]; readonly skipped: readonly { readonly id: string; readonly reason: SkipReason }[] }`
  - `buildCrossword(words: readonly CrosswordWord[], seed: number): Crossword`. `cells[row][col]` holds one letter or `null`.

- [ ] **Step 1: Write the failing tests in `build.test.ts`**

A test helper `assertValidGrid(crossword)` checks:
- each entry's letters sit in `cells` from its start in its direction
- every maximal horizontal or vertical run of 2 or more letters is exactly one entry
- every letter cell belongs to an entry
- `width` and `height` are at most 15 and the grid has no empty outer row or column
- the entries form one connected group

Tests, each calling `assertValidGrid` on its result:
- `builds the seed vocabulary`: words from `seed/L01.json` and `seed/H01.json` vocab items, `answer` from `en` and `clue` from `pl`, seed 1. `DEADLINE` runs across at row 3, col 0, number 2. `WAKEUP` runs down at row 0, col 1, number 1, with enumeration `[4, 2]`. `width` 8, `height` 6, `skipped` `[]`.
- `normalises answers`: `"o'clock"` gives `OCLOCK` with `[6]`, `'well-known'` gives `WELLKNOWN` with `[4, 5]`, `'Don’t'` gives `DONT` with `[4]`.
- `skips bad answers`: `'café'` and `'2 pm'` with `chars`, `'a'` and a 16-letter answer with `length`, a second `'Wake up'` with `duplicate`.
- `skips a word with no shared letter`: `['DEADLINE', 'WAKEUP', 'XYZ']` skips `XYZ` with `noFit`.
- `is deterministic`: the same 10 synthetic words and seed give equal results twice.
- `uses the seed only for ties`: 6 words of equal length with seeds 1 and 2 each pass `assertValidGrid`. At least one seed pair from 1 to 5 gives a different order of entries.
- `numbers in reading order`: entry numbers rise with `(row, col)`. An across and a down entry with one start share the number.
- `keeps 30 synthetic words within 15 by 15`: the result passes `assertValidGrid`, and every skipped word has a reason.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run packages/core/src/crossword`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `buildCrossword` in `build.ts`**

- Normalise: upper case, then drop spaces, `-`, `'` and `’`. Keep only `^[A-Z]+$`. Letters 2 to 15. Enumeration: split the trimmed answer on `/[\s-]+/` and count each part's letters.
- Skip checks run in input order: `chars`, then `length`, then `duplicate` against earlier kept words.
- PRNG mulberry32 on `seed >>> 0`. Draw one key per kept word in input order. Sort by letter count descending, then by key ascending.
- The first word runs across at (0, 0).
- Candidate order: placed words in placement order, then each letter index of the placed word, then each letter index of the new word. The new word runs perpendicular to the placed word.
- A candidate fits when every occupied cell holds the same letter in a word of the other direction only. Each empty cell of the word has empty side neighbours. The cells before the start and after the end are empty. The bounding box stays within 15 by 15.
- Choose the most crossings, then the smallest bounding-box area, then the first in candidate order. No candidate means `noFit`.
- Shift coordinates so the minimum row and column are 0. Number the start cells in reading order.
- Export `buildCrossword` from `index.ts`. The test imports it through `../index.ts`.

- [ ] **Step 4: Run the tests and `npm run check`**

Expected: the new tests pass. `npm run check` exits 0.

- [ ] **Step 5: Report the changed files**

### Task 4: Main session checks

- [ ] Remove this plan in its own commit before the PR opens.
- [ ] Rebase on `origin/main`. Resolve `packages/core/src/index.ts` and the spec against #44 if it has merged.
- [ ] Run the `code-review` and `ponytail-review` skills on the branch. Fix their findings.

## Review

To fill in after execution.
