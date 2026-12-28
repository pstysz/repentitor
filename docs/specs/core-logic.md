# Stage spec: Core logic

Status: Accepted. It holds the mechanisms of stage "Core logic" in [roadmap.md](../roadmap.md#stage-1-core-logic).

The roadmap holds the outcome of the stage.
This file holds the core mechanisms and the checks behind them.

## Scheduler

The decision and its bounds are in [ADR 0014](../adr/0014-repetition-algorithm.md).

- `packages/core/src/srs/` wraps `ts-fsrs`. A Biome `noRestrictedImports` rule allows `ts-fsrs` only there.
- The scheduler uses `DefaultScheduler()` with FSRS-7, `desiredRetention` 0.9 and `enableFuzz` on.
- Default weights, learning steps and the maximum interval come from the library.
- `DefaultScheduler()` is async, so core creates the scheduler once at start and passes it in.
- `review(scheduler, key, state, outcome, now)` returns the next entry state and the `k`, `t`, `g` and `o` of its record. The answer path adds `ms`, `reviewId` and `fix`.
- It maps the outcome to a rating per the [rating table](../adr/0014-repetition-algorithm.md#rating).
- `review` and `reviewAnswer` take only a rated outcome. `skip` is not one.
- `skipAnswer({ targets, now, ms })` logs a skip record for each target and returns no state, per the [rating table](../adr/0014-repetition-algorithm.md#rating).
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
- An answer whose time is before the last review of an entry it touches takes the latest of those reviews as its time.
- The library, the hard cap, the records and `recent` all use that one time.

## Entry state

- Core declares the entry state with the FSRS-7 card fields except `cardId`, plus `v`, `recent` and `hard`.
- `recent` holds the last 8 answers as `{t, o}`, time and outcome, as the legacy `history` did.
- Every field is present in every state, per the [Data stage spec](data.md#writes-across-devices).
- The hard-entry suggestion and auto-removal port the legacy rules and read `recent`.
- The auto-removal gap is 3 days minus 3 hours, as in the legacy code.
- Those rules count `alt` as correct and `initials` and `hint` as typo, as the legacy outcome did. A skip never enters `recent`.
- ADR 0007 sizes a progress entry at about 440 bytes. The scheduler PR measures a full entry on the fixture.
- A larger entry re-estimates the [bounds of ADR 0007](../adr/0007-data-model.md#bounds) in the same PR.

## Legacy mapping

The source shape is `data/users/{uid}/profile/srs/{key}` in [legacy-app.md](../legacy-app.md#data-model-artifact-db).

| Legacy | Entry state |
|---|---|
| `due` | `due`, unchanged |
| `box` 1 to 6 | review state, stability equal to the box interval in days |
| `box` 0, `seen` 0 | new |
| `box` 0, `seen` above 0 | state Relearning, with the stability and fast stability of the library's first Again rating |
| `seen`, `right` | difficulty from the error rate `(seen - right) / seen`, `reps` equal to `seen`, `lapses` equal to `seen - right` |
| `history` | `recent`, and one review log record for each of the last 8 answers |
| `hard/{key}` `state`, `at`, `auto` | `hard: {state, at, auto}`, due date unchanged. An entry with no answers drops the flag and gets `hard: null`. |
| `hard/{key}` `explain` | `explanations.items.{id}` or `explanations.exercises.{id}` of the lesson. The import brings no own words, so it drops their `explain`. |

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
| `g` | rating, 1 to 3, or `null` for a skip |
| `o` | outcome: `correct`, `alt`, `typo`, `initials`, `hint`, `wrong` or `skip` |
| `ms` | answer duration, or `null` for an imported record |
| `fix` | the `reviewId` this record corrects, or `null` |

A reader of the log drops every record that a later record names in `fix`.

## Review log replay

The reasons are in [Review log](../adr/0014-repetition-algorithm.md#review-log) of ADR 0014.

- `replayEntry(scheduler, key, start, log)` rebuilds the review state of one entry from a start state and the review log.
- It drops corrected records, as in [Review log record](#review-log-record).
- It drops skip records.
- It skips imported records. An imported record has `ms: null`.
- It keeps only the records of the entry key.
- It replays the records in order of `t`, then of `reviewId`.
- Records of one `t` follow the `reviewId` order. This order may differ from the answer order.
- It takes the rating from `o`, not from the stored `g`.
- A `null` start is a new entry at the time of the first record, as on a first answer.
- A `null` start with no record left to replay is an error.
- The caller may trust `state`, `scheduleStatus`, `stability`, `stabilityFast`, `difficulty`, `reps`, `lapses`, `learningStep`, `lastReviewAt` and `recent`.
- `dueAt`, `scheduledDays` and `hard` are not rebuilt.
- The hard flag of the start passes through unchanged. The replay runs no auto-removal.

## Answer checking

- The rules are in [Answer checking](../legacy-app.md#answer-checking) of legacy-app.md.
- The fixture tests cover each verdict, both typo lengths and both strict flags.
- The port reads the contraction tables by own keys only. Legacy also matched prototype names such as `constructor`.
- The port tests every input variant for a typo. Legacy tested only the full input, so "to recive" against `receive` is `typo` in the port and `wrong` in legacy.
- A contraction with two full forms matches either. `'s` matches is or has, and `'d` matches would or had. This holds in the answer and in an accept or alt entry. A full form never matches the other full form. Legacy expanded `'s` to is and `'d` to would only.
- An `accept` or `alt` entry `∅` is the zero answer. A lone `-`, `–`, `—` or `∅` matches it. Legacy had no zero answer.

## Lesson split

The heading strategy of [Lesson sources](../architecture.md#lesson-sources) ports step 2 of the legacy sync prompt.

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
- A text without a heading yields no sections. The sync reports the missing headings, as the [Decision of ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#decision) sets out.
- The legacy rule that skips a changed section of under 300 characters stays in sync, per [Short sections](automation.md#short-sections). Core only reports `chars`.

## Section hash

- `hashSection(text)` returns the first 16 lowercase hex characters of SHA-256 over the UTF-8 bytes of the text.
- It uses the algorithm of the legacy `sync.sections` hash.
- It uses Web Crypto `crypto.subtle.digest`, which browsers and Node 24 provide. So it is async and adds no dependency.
- The tests compare it with hashes that Python `hashlib` computes on the synthetic source fixture.
- The resync of the link day gave each not imported section with an imported lesson a placeholder hash, per [Source seed](cutover.md#source-seed). So a later sync sees it as changed. It sends the section with the imported lesson as the previous JSON, unless the section is short, per [Cutover](../migration.md#cutover).

## Lesson schema

- `lessonSchema` is a zod 4 schema of the lesson content of `schemaVersion` 1.
- `lessonShape` holds the structure: types, enums, literals, id patterns, required keys, strict objects and the minimum of 1 `accept` entry.
- The "Pipeline spike" stage converts `lessonShape` to the JSON schema of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#decision) and tests it. The result is in [Structured output schema](#structured-output-schema).
- `lessonSchema` adds the value rules and the cross-field rules to `lessonShape`.
- Objects are strict, so an unknown key fails.
- The import of [migration.md](../migration.md#before-cutover) maps the legacy export, then parses it with `lessonSchema`.
- The stored fields of [`lessons/{lessonId}`](data.md#fields-per-document), such as `promptVersion`, are outside it.

| Object | Required | Optional |
|---|---|---|
| lesson | `schemaVersion`, `id`, `kind`, `number`, `title`, `topic`, `date`, `dateApprox`, `order`, `items`, `grammar`, `exercises` | none |
| `vocab` item | `id`, `kind`, `native`, `en`, `accept`, `alt`, `note`, `tags`, `source` | `context`, `strictPunct`, `strictSpelling` |
| `correction` item | `id`, `kind`, `native`, `full`, `answer`, `accept`, `alt`, `note`, `tags`, `source`, and exactly one of `cloze` or `wrong` | `context`, `strictPunct`, `strictSpelling` |
| grammar | `id`, `title`, `rule`, `examples` of `{en, ok}`, `source` | none |
| `gap` and `fix` exercise | `id`, `type`, `prompt`, `sentence`, `answer`, `accept`, `alt`, `explain` | `itemId`, `strictPunct`, `strictSpelling` |
| `choice` exercise | `id`, `type`, `prompt`, `sentence`, `options`, `answer`, `explain` | `accept`, `alt`, `itemId`, `strictPunct`, `strictSpelling` |
| `translate` exercise | `id`, `type`, `prompt`, `native`, `answer`, `accept`, `explain` | `alt`, `itemId`, `strictPunct`, `strictSpelling` |

- `id` matches `^[LH]\d{2,}$`. `L` goes with kind `lesson` and `H` with `homework`. The digits equal `number`, zero-padded to 2 digits, as the split builds them.
- The lesson id comes from its section heading. One [source](../architecture.md#lesson-sources) of the account holds it at a time, per [ADR 0023](../adr/0023-several-sources-per-account.md).
- Item and exercise `id` match the id pattern of [Entry keys](data.md#entry-keys).
- `date` is a calendar date `YYYY-MM-DD`. `order` is above 0.
- `source` is `tutor`, `homework` or `claude`.
- Strings are non-empty, except an item `note`, which may be empty. `options` holds at least 2 entries and `examples` at least 1.

The cross-field rules port the validation of step 4 of the legacy sync prompt.

- Ids are unique within `items`, within `grammar` and within `exercises`.
- A `correction` item has exactly one of `cloze` and `wrong`. The shape has both as optional.
- Every `itemId` names an item of the same lesson.
- A `choice` answer is one of its `options`. A `gap` sentence and a `correction` `cloze` contain `___`.
- The lesson's JSON is under 100,000 UTF-8 bytes.
- Tests parse the seed lessons and break each rule once.

### Structured output schema

- `lessonJsonSchema` is the schema the model gets. `toStructuredSchema` builds it from `lessonShape`.
- Each union of tagged objects merges into one object with the tag as an enum. The API rejected the unions, per [Results](pipeline-spike.md#results).
- Every property is required. `cleanStructuredLesson` removes keys of another kind and empty optional values before `lessonSchema`.
- A vocab `context` is optional in `lessonSchema` but required in the model schema. `cleanStructuredLesson` removes an empty one, so the item passes without it.
- The model schema requires at least 1 `accept` entry. A merged object takes the first branch's `accept`, so a `choice` exercise also gets 1 entry.
- The model sets `strictPunct` on exercises only. The item strict flags come from the legacy import. The legacy export holds no exercise `strictSpelling`.
- A regenerated section keeps the strict flags the model schema leaves out. The pipeline copies them from the previous JSON to the entry with the same id. The copy runs after `keepEntryIds`, so the same id is the final id.
- The per-kind rules live only in `lessonSchema`.

## Stable entry ids

- Progress is stored per entry id, per [Entry keys](data.md#entry-keys). The prompt asks the model to keep ids, but nothing in the model output guarantees it.
- `keepEntryIds(previous, next)` returns `next` with the ids of unchanged entries taken from `previous`. The pipeline calls it after `lessonSchema` on a changed section.
- It matches by content key. `itemContent` and `exerciseContent` build it from these fields.
  - `vocab`: kind and `en`.
  - `correction`: kind, `full` and `answer`. The `answer` tells apart two corrections of one sentence.
  - `gap`, `fix` and `choice`: type, `sentence` and `answer`.
  - `translate`: type, `native` and `answer`.
- Each part is lower-cased, `’` becomes `'`, runs of white space become one space and the ends are trimmed. A `\u0000` joins the parts.
- `items` and `exercises` run apart. Pass 1 gives each next entry the id of the unpaired previous entry with its key. Entries that share a key pair in list order.
- Pass 2 treats the other entries in list order. An entry keeps its model id, unless a Pass 1 id or an earlier Pass 2 id equals it.
- Otherwise it gets the first free `{base}-n{k}` with `k` from 2. Free means used by neither lesson in that list. `base` is the model id cut to fit the 32 characters of the id pattern.
- An exercise `itemId` maps from the model id of its item to the final id.
- Other fields, such as grammar ids, stay as the model wrote them. The inputs are not mutated.

## Hint ladder

- `hintLadder` of `packages/core/src/hint/` returns the steps of one card. Each step has a letter pattern and a `hints` value, `initials` or `more`.
- Letters are letters and digits. Spaces and punctuation always show.
- Step 1 shows the first letter of each word. Each later step shows one more letter.
- The reveal order is fixed per card and seeded by the entry key.
- The ladder stops at half the letters of the hinted text, rounded down. The hinted text is what the vocab and `fix` rules below leave of the answer.
- When the first letters exceed that half, step 1 counts as `more`. `in` is `initials`. `a` and `I am` are `more`.
- Vocab drops a leading `to`, `a` or `an`. A choice card gets an empty ladder.
- A `fix` card hints only the answer words missing from the wrong sentence. With no word to add, the ladder holds one step with an empty pattern and `initials`, and the app shows a note for it.
- Describe is the level 2 hint of the [Claude integration stage](../roadmap.md#stage-7-claude-integration). Before it the ladder ends at its last letter step.
- `outcomeOf` maps an accepted answer after `initials` to the outcome `initials`. After `more` or Describe it maps to `hint`. The ratings are in [Rating](../adr/0014-repetition-algorithm.md#rating).
- After the last step the button reads "I don't know". This holds with the description shown, failed, spent or unavailable.
- A tap records the outcome `wrong`, so the rating is Again. It reveals the answer and the explanation as a wrong answer does. The card returns in the redo round.
- A tap makes no model call. The automatic check of a `translate` card and "Is my version OK too?" are not offered after it.

## Stats

- The day counters `n`, `ok`, `typo`, `wrong`, `hint`, `ms` and `cat` match legacy on the synthetic fixtures. A skip differs, because legacy counted it as wrong.
- The day counter `skip` counts skips. A skip adds nothing to the other counters. Legacy had no such counter.
- The interval of an entry is its due date minus its last review, rounded to whole days.
- Rounding absorbs the legacy due dates, which sit one hour early. A mapped box 3 entry then counts as mastered.
- The interval histogram has 7 buckets with the edges 1, 3, 7, 16, 35 and 90 days.
- Each flush that carries day counters stores the histogram as `buckets` in its day, as legacy stored `boxes`.
- "Mastered" counts entries with an interval of at least 7 days.
- A removed entry counts nowhere: due, new, hard, mastered, the histogram and the stored summary. See [ADR 0017](../adr/0017-removal-marks.md#decision).
- Tests cover both legacy daily-stats bugs of issue #9.

## Session mix

- The shares and the hard-entry weight are in [Features](../legacy-app.md#features-version-6-2026-11-02) of legacy-app.md.
- Legacy weights an entry by `(6 - box) * 0.3`. The port uses the histogram bucket of the entry instead of `box`.
- A mapped entry keeps its legacy bucket, so the mix matches legacy on the fixture.
- The port gives +3 to every hard entry. Legacy skipped `translate` exercises.
- A removed entry enters no card set and no mix. Removing an exercise keeps its linked item, and removing an item keeps the exercises that link to it. An answer to an exercise still updates the review state of a removed linked item.

## Branch review

- A defect found after the first review gets a test, a lint rule or a hook in the same PR.
