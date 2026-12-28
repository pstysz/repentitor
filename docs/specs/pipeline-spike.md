# Stage spec: Pipeline spike

Status: Accepted. It holds the mechanisms of stage "Pipeline spike" in [roadmap.md](../roadmap.md#stage-2-pipeline-spike).

[ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md) and [ADR 0008](../adr/0008-claude-api-cost-guards.md) hold the decisions, the invariants and the bounds.
The roadmap holds the outcome of the stage.
This file holds the mechanisms of the stage and the tests that prove them.
Prices, limits and measured sizes are in [parameters.md](../parameters.md).

## Layout

| Path | Holds | Tracked | Lifetime |
|---|---|---|---|
| `packages/core` | the Doc flatten and the conversion of `lessonShape` to a JSON schema | yes | kept. Sync in [Stage 8](../roadmap.md#stage-8-automation) uses both |
| `tools/spike/` | the CLI, the lesson prompt, the judge rubric and their tests | yes | removed by #187 after the pipeline library replaced it |
| `seed/` | a synthetic `documents.get` fixture with its expected text | yes | kept |
| `private/spike/` | the real Doc export, the legacy backup of the same moment, raw responses, judge scores and the cost ledger | no | until stage "Cutover" is done |

- Tests and builds run on `seed/` data and a stubbed model client. They need no key and no network.
- Only the main session runs the CLI on real data and reads `private/`.
- The CLI reads the key from the file that `--key-file` names. The file lives in `private/spike/` and is never stored in the repository.
- The CLI reads every model price from [Prices](../parameters.md#prices), so prices have one home.

## Doc flatten

Sync reads the Doc through the Docs API, per [Sync access](../adr/0024-learner-grant-for-doc-reads.md#sync-access) of ADR 0024.
The flatten defines its own text. The sync hashes it, and no legacy hash is compared, per step 8 of [Before cutover](../migration.md#before-cutover).

- `flattenDoc(doc)` takes the JSON body of `documents.get` and returns the text that `splitSections` reads.
- Core defines the structural input type it reads. It adds no dependency.
- Each element of the real export has a rule below. The synthetic fixture in `seed/` holds one case of each.
- Reading the Doc with the learner's grant stays with [Stage 8](../roadmap.md#stage-8-automation).

| Element | Rule |
|---|---|
| body | the blocks of `body.content` in order. A section break gives nothing |
| paragraph | one line that ends with `\n`. The final `\n` of its text is dropped |
| empty paragraph | an empty line with no prefix, also for a heading style or a list paragraph |
| text run | its `content` |
| soft line break `\u000b` | `\n` |
| tab | kept |
| `TITLE`, `HEADING_1` | `# ` before the text |
| `HEADING_2` to `HEADING_6` | as many `#` as the level, then a space |
| other named styles | no prefix |
| list paragraph | two spaces per `nestingLevel`, then `- `, then any heading prefix. Every glyph type gives `- ` |
| bold | outside headings, each line of adjacent bold text is wrapped in `**`. Its leading and trailing whitespace stays outside. Bold whitespace stays plain |
| other text styles | ignored. A link gives its text |
| horizontal rule | `---` |
| inline object | nothing |
| table | one line per row: `\| `, the cells joined by ` \| `, then ` \|`. A cell is its flattened content without the final `\n`, with each other `\n` replaced by a space |
| other elements | nothing |

- The check on the real export: the flattened text splits into the 25 section ids of the legacy backup, with no duplicate.

## Lesson prompt

- One versioned prompt file in `tools/spike/`. It ports step 4 of the legacy sync prompt and the [Prompt rules](../adr/0005-lesson-pipeline-code-and-claude-api.md#prompt-rules) of ADR 0005.
- The prompt names no person. The profile sends only the fields of [Text sent to the model](../adr/0011-privacy-and-data-rights.md#text-sent-to-the-model): first name, native language, CEFR level and interests.
- The output uses the field names of the [lesson schema](core-logic.md#lesson-schema), such as `native`.
- The request order is the prompt, then the profile, then the section text and the previous JSON. The stable part comes first, so it can be cached.
- A cache breakpoint sits after the profile.
- Values that change per call, such as the current date, go after the breakpoint.
- One request sees one section. So code sets `id`, `kind`, `number`, `title` and `order` from the split and the section's place in the Doc. The report counts how often the model's values differed.

Two modes run the same prompt:
- New section: no previous JSON. This is the first import.
- Changed section: the legacy lesson of the section, mapped per step 5 of [Before cutover](../migration.md#before-cutover), is the previous JSON.
  The estimate of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#context) assumes this mode.
  The section text is unchanged, so the kept item and exercise ids are an upper bound for a real edit.

## JSON schema

The [lesson schema](core-logic.md#lesson-schema) assigns the conversion of `lessonShape` to this stage, the first one that calls the model.

- Core converts `lessonShape` with zod 4 `z.toJSONSchema`. The CLI sends the result as `output_config.format`.
- Structured outputs reject some keywords with a 400: `minLength`, `maxLength`, numeric bounds, `minItems` above 1, `maxItems`, `oneOf`, recursion and `additionalProperties` other than `false`.
- Measured on 2026-11-18, zod emits on `lessonShape` 2 `oneOf`, a `minimum` and `maximum` pair for the integer `number`, 5 `pattern` and 19 optional properties.
- So the conversion maps `oneOf` to `anyOf`, sets `additionalProperties` to `false` and removes the other rejected keywords. `maxItems` moves into the description as "At most N items.". A union of tagged objects merges into one object with the tag as an enum, because the API rejected the unions on 2026-11-19 with "The compiled grammar is too large". A unit test asserts that no rejected keyword remains.
- On 2026-11-25 Haiku 5.5 and Sonnet 5.5 rejected `maxItems` with a 400: "For 'array' type, property 'maxItems' is not supported".
- `lessonSchema` parses each response raw first and enforces the per-kind fields. It checks the removed keywords and the value rules it adds to `lessonShape`, such as `options` with at least 2 entries, `order` above 0 and the `cloze` or `wrong` rule.
- When the raw response fails, the CLI cleans it and parses again. It drops the keys of another kind and the empty optional values. The report counts cleaned responses apart.
- Structured outputs allow at most 24 optional properties and 16 properties with a union type per schema. Every property of the converted schema is required, because the models skipped optional kind fields. The Full run of 2026-11-19 gave 0 lessons in 25. The unit test asserts 0 optional properties and at most 16 union types, so a schema change that passes a limit fails in CI.
- Patterns may not use backreferences, lookaround or word boundaries. The run records whether the API accepts the entry id patterns. A rejected pattern is removed the same way.
- A schema failure is recorded with the zod issue paths of the cleaned and of the raw response.

## Model calls

- Every call uses the Messages API with adaptive thinking and an explicit `effort`. Default effort differs per model, so no call relies on it.
- Thinking display stays at its default. Thinking is billed as output either way.
- No call sets server-side `fallbacks`. The Batch API rejects them, and a fallback model may sit outside the [allowlist](../adr/0008-claude-api-cost-guards.md#models).
- `max_tokens` is 64,000 for every call since #250, except the Edits run, which sends 32,000. The runs of prompt version 1 used 16,000. Messages calls stream.
  The report gives the largest output with thinking, as input to the `max_tokens` cap of the [cost guard](claude-integration.md#cost-guard).
- The report reads tokens from `usage`: input, output, cache write, cache read and `output_tokens_details.thinking_tokens`.

## Task classes

The spike measures the lesson pipeline, one task class of ADR 0008.
Only its prompt exists before stage "Lesson pipeline".
[Stage 7](../roadmap.md#stage-7-claude-integration) measures the interactive features and [Stage 15](../roadmap.md#stage-15-error-reports) the report patch, the same way.
The report gives lesson sections and homework sections apart, because homework adds answer checking.

## Run matrix

| Run | Sections | Models | Effort | Mode | API | Gives |
|---|---|---|---|---|---|---|
| Full | all | Sonnet | `high` | new | Messages, cache on | the end-to-end criterion, cache cost |
| Batch | all | Sonnet | `high` | new | Batch | Batch cost |
| Sweep | sample of 6 | Haiku, Sonnet, Opus | `low`, `medium`, `high` | new | Messages | cost and quality per model and effort |
| Previous | sample of 6 | Sonnet | `high` | changed | Messages | the ADR 0005 estimate, kept item and exercise ids |
| Edits | sections whose text changed between two exports | Sonnet | `high` | changed | Messages, `max_tokens` 32,000 | the share of entry ids that survive an edit |
| Judge | sweep outputs | Opus | `medium` | none | Messages | quality scores |

- "All" means every section with text after its heading. An empty section is skipped and counted, as in legacy.
- The sample holds 3 lesson and 3 homework sections: the shortest, the median and the longest of each kind by `chars`.
- The sweep runs every model with every effort on every sample section, so it gives 54 outputs.
- `high` on Sonnet is that model's default, so the full run measures an unconfigured production call.
- `xhigh` and `max` stay out. They cost the most and target agentic work.
- Edits runs 3 times per changed section and per source of the previous lesson. The sources are the legacy lesson and a lesson of the pipeline.
- The folder of the Edits run holds `doc-export.json`, `previous-export.json`, `backup.json`, `previous/{sectionId}.json` and a ledger seeded from the earlier runs.
- `previous-export.json` is the Doc export of the earlier sync. `previous/{sectionId}.json` is a lesson of that sync.
- The report gives, per Edits record, the entry ids kept before and after `keepEntryIds`, per [Stable entry ids](core-logic.md#stable-entry-ids).
- The runs go in the order of the table. The judge runs last, so a reached ceiling stops it first.

## Cache and Batch

- The full run caches the prompt and profile prefix with the 5-minute cache write.
  The sections of one run start well within 5 minutes, and a single scheduled section gains nothing from the 1-hour write.
- Its cost without cache follows from the same token counts at the base input price. A second uncached run adds no information.
- The report gives the cost of two production shapes, at the [first import size and the sync check schedule](../parameters.md#project-limits).
  - A first import reads the cache from its second section on.
  - One changed section on the scheduled check finds the cache cold, so it pays the 5-minute write price and reads nothing.
- A cache read count of 0 on the full run means the prefix is below the model's minimum. The report records it.
- The Batch run sends the same requests through Message Batches, with the same cache breakpoint, as a scheduled sync would.
  Cache hits in a batch are best effort, so the report gives the cache tokens apart from the Batch discount.
- It reports the cost, the run time and any expired request.

## Quality

- Code compares each output with the legacy lesson of its section.
- It counts items, corrections and exercises. It counts the tutor's capitalised phrases that reach a correction.
- A capital phrase is a run of uppercase words with at least 2 capitals, outside headings. It reaches a correction when the correction's `full` holds it as whole words, with `’` read as `'`.
- In the changed mode it counts the item and exercise ids kept from the previous JSON, apart. Progress is keyed by these ids.
- The judge scores each sweep output against a rubric in `tools/spike/`. It returns a structured score per criterion.
- The criteria: corrections follow the tutor's capitals, no invented learner text, correct explanations in the native language, new sentences in exercises, homework answers checked, and no personal content, per [ADR 0011](../adr/0011-privacy-and-data-rights.md#people-named-in-the-notes).
- Each criterion gets a score from 1 to 5 and a one-sentence reason. Structured outputs reject numeric bounds, so the score is an enum.
- The judge sees the section, the legacy lesson as reference and the candidate without its model or effort.
- It also sees the learner's first name and native language, so a generated sentence with the first name is no personal content, per ADR 0011.
- The rubric, the section and the legacy lesson come before a cache breakpoint, and the candidate after it. The sweep outputs of one section are judged in a row.
- Opus also produces sweep outputs. The report names this possible bias next to the scores.

## Spend ceiling

- The stage spends at most 22 USD of model cost, the judge included. The ceiling rose from 20 USD on 2026-11-24 for #265. It stays below the first global alert of [Project limits](../parameters.md#project-limits).
- The CLI keeps a ledger in `private/spike/` with an entry per call.
- Before a call, the CLI counts its prompt tokens with the token counting endpoint.
- It reserves the call's maximum cost: the prompt tokens plus `max_tokens`, at the model's prices.
- After the call, the actual cost from `usage` replaces the reservation.
- A call whose reservation would pass the ceiling does not start. The CLI stops and reports the remaining runs.
- A Batch run reserves the maximum cost of all its requests at the Batch prices before it is submitted.
- The console spend limit of [ADR 0008](../adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits) is set when the key is created. It is the backstop.
- No learner or admin call uses the key during the stage, so the admin reserve of ADR 0008 is not yet in use.
- The ceiling and `max_tokens` are run settings of this stage. No other document relies on them, so they have no row in [parameters.md](../parameters.md).

## Failure classes

The CLI reads `stop_reason` before it parses any content.

| Class | Cause | Report |
|---|---|---|
| `refusal` | `stop_reason` is `refusal` | the `stop_details` category. The content is never parsed as a lesson |
| `truncated` | `stop_reason` is `max_tokens` | output and thinking tokens |
| `stopped` | any other `stop_reason` except `end_turn` | the stop reason. The content is never parsed |
| `schema` | the cleaned response fails `lessonSchema` | the zod issue paths of the cleaned and of the raw response |
| `api` | an API error or an expired Batch request | the error type |

- These classes are a proposal for the sync failure mirror of the [Data stage spec](data.md#admin-mirrors). Stage 8 writes them, per [Run failures](automation.md#run-failures).

## Inactive learners

A learner who stops training still pays for each changed section while the tutor keeps editing.

- Saving per paused learner and month: the changed sections a month of the "Typical learner, model cost" row of [Measured sizes](../parameters.md#measured-sizes), times the cost of one changed section.
  That cost is the section cost of the Previous run, priced with a cold 5-minute cache write on its prefix.
- The proposed number of inactive days lies above the longest gap between training days in the legacy data, rounded up to whole weeks.
  The legacy data holds the stored `days` and the answer dates per entry.
- The report gives the monthly saving at the learner counts of [Cost at scale](../parameters.md#cost-at-scale) for each 10% of inactive learners. The share is a labelled sensitivity check.
- The pause mechanism, its resume on app start and its tests belong to [Stage 9](../roadmap.md#stage-9-platform). The owner moved them from Stage 8 on 2026-11-30, as recorded on [#438](https://github.com/pstysz/repentitor/issues/438).

## Results

The per-section report with tokens, costs, failure causes and judge scores lives in `private/spike/report.md` and is not committed.
This section holds the aggregates of the runs of 2026-11-19 and 2026-11-23 on the real notes and links each finding.

Runs, all on the 25 sections of the real export, prompt version 1:

| Run | Calls | Lessons | `schema` | `truncated` | Cost |
|---|---|---|---|---|---|
| Full, Sonnet `high`, cache on | 25 | 18 | 6 | 1 | 2.99 USD |
| Batch, Sonnet `high` | 25 | 17 | 7 | 1 | 1.45 USD |
| Sweep, 6 sections, 3 models, 3 efforts | 54 | 27 | 15 | 12 | 5.90 USD |
| Previous, 6 sections, Sonnet `high` | 6 | 5 | 0 | 1 | 0.69 USD |
| Judge, Opus `medium` | 27 | 27 scored | 0 | 0 | 1.79 USD |

- No response had a `refusal` or `stopped` class. No API error passed the token count, except two `400` rejections of the first schema, settled at 0.
- Total model cost of the stage before the prompt version 2 run: 15.94 USD of the 20 USD ceiling. It includes 3.13 USD of a first Full run, a schema bisection and a trial of the schema variants below.

Schema, linked to #248:
- The API rejected the converted `lessonShape` with "The compiled grammar is too large". The cause is the unions of item kinds and exercise types. One union alone was rejected too.
- Merging each union into one object with the tag as an enum was accepted. With the kind fields optional, the models skipped them, and 0 of 25 Full sections passed `lessonSchema`. 148 of 149 corrections had no `answer`.
- With every property required and a cleanup before `lessonSchema`, 18 of 25 Full sections passed. No response passed `lessonSchema` before the cleanup.
- The API accepted the 2 entry id `pattern` keywords of the merged schema.

Tokens and cost against the estimate of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#context), mean per section, Sonnet `high`:

| Run | Kind | Input | Output | Thinking | Cost |
|---|---|---|---|---|---|
| Full | lesson | 6,558 | 11,066 | 3,633 | 0.116 USD |
| Full | homework | 6,126 | 11,906 | 5,032 | 0.124 USD |
| Batch | lesson | 6,558 | 10,480 | 3,592 | 0.055 USD |
| Batch | homework | 6,126 | 11,773 | 4,765 | 0.061 USD |
| Previous, cold cache | lesson | 11,984 | 9,098 | 1,540 | 0.117 USD |
| Previous, cold cache | homework | 13,750 | 10,137 | 5,184 | 0.131 USD |

- The ADR 0005 estimate is 5k input and 4k output tokens, and 0.05 USD on Sonnet. Output includes thinking, which is billed as output.

Sweep, mean cost per section on a cold cache, lesson and homework:

| Model | `low` | `medium` | `high` |
|---|---|---|---|
| Haiku | 0.004 to 0.005 USD | 0.007 to 0.008 USD | 0.009 USD |
| Sonnet | 0.055 to 0.082 USD | 0.081 to 0.107 USD | 0.108 to 0.151 USD |
| Opus | 0.155 to 0.176 USD | 0.245 to 0.274 USD | 0.297 to 0.304 USD |

- 12 sweep outputs hit the 16,000 `max_tokens`: Haiku `high` 6, Haiku `medium` 3, Opus `high` 2, Sonnet `high` 1. Haiku `high` produced no lesson. Linked to #249.
- One long homework section passed 16,000 output tokens in Full, Batch and Previous. The largest output with prompt version 1 is 16,000 tokens.

Cache and Batch:
- The Full run read 102,250 cache tokens over 25 calls. Without cache it would cost 3.18 USD instead of 2.99 USD.
- The Batch run cost 1.45 USD, took 424 s and had no expired request. It read 98,160 cache tokens and wrote 4,090.

Production shapes, Sonnet prices:
- A first import of 20 sections costs about 2.43 USD, measured on 20 of 20.
- One changed section on a cold cache costs about 0.124 USD, measured on 6 of 6 Previous sections, the truncated one included.
- Both shapes price every billed call, failed and truncated calls included.

Quality:
- Capital phrases that reached a correction, same 18 Full sections: 70 in the candidates, 84 in legacy.
- Previous kept 73 of 73 item ids and 51 of 51 exercise ids. The section text was unchanged, so this is an upper bound.
- The model's `order` differed from the code value in 41 records, and `id`, `number` and `title` in 1 each. Code sets these fields before `lessonSchema`. Linked to #250.
- The most common `schema` failure is an empty `accept` in `gap` and `fix` exercises. Linked to #250.
- Judge means, 1 to 5, on 27 sweep outputs with 1 to 3 per group: Opus and Sonnet score 4 or more on most criteria. Haiku scores 2 to 3.5 on native explanations. Opus judged its own outputs too.

Inactive learners:
- The longest gap between training days in the legacy data is 5 days. The proposed number of inactive days is 7.
- A paused learner saves about 0.99 USD a month: 8 changed sections at 0.124 USD.
- At 75 learners and 10% inactive, the monthly saving is about 7.4 USD. This share is a sensitivity check.

Findings: #248 (lesson schema, Stage 3), #250 (lesson prompt, Stage 14), #249 (cost guard numbers, Stage 7).
A lesson schema change became an issue in the [Stage 3](../roadmap.md#stage-3-data) milestone. The [Data stage spec](data.md#tests) records that the lesson schema holds it.
A prompt change became an issue in the [Stage 14](../roadmap.md#stage-14-lesson-pipeline) milestone.
The rows "Lesson section with previous JSON" and "Model cost of a lesson section" of [Measured sizes](../parameters.md#measured-sizes) hold the measured values.
ADR 0005 is Accepted, per its [follow-up](../adr/0005-lesson-pipeline-code-and-claude-api.md#consequences).

### Prompt version 2

The Full run of 2026-11-23 used prompt version 2 on the 25 sections of the real export.
It ran on Sonnet `high`, with cache on, `max_tokens` 64,000 and streamed calls.
The runs above used prompt version 1 on the model schema before #248: `accept` had no minimum and the model set the strict flags.
Linked to #250.

| Measure | Version 2 |
|---|---|
| Lessons | 25 of 25 |
| `schema`, `truncated`, API error | 0 each |
| Cost | 2.74 USD |
| Largest output with thinking | 17,264 tokens, of which 8,732 thinking. It ended with `end_turn` |

- No response passed `lessonSchema` before the cleanup. All 25 passed after it.
- The largest output is section H11, the long homework that reached 16,000 tokens in version 1.
- The `max_tokens` cap of the [cost guard](claude-integration.md#cost-guard) stays 32,000 tokens. The largest output, 17,264 tokens, is under the 24,000-token threshold of the #250 decision.
- Total model cost of the stage, this run included: 18.68 USD of the 20 USD ceiling.
- Capital phrases that reached a correction, all 25 sections: 110 in the candidates, 128 in legacy.
- The model's `order` differed from the code value in 12 records. Version 2 no longer asks for the `order` formula and code sets it. `id`, `number` and `title` had no difference.

Mean per section. Input counts cache reads and writes.

| Kind | Sections | Input | Output | Thinking | Cost |
|---|---|---|---|---|---|
| lesson | 13 | 7,103 | 9,492 | 3,181 | 0.101 USD |
| homework | 12 | 6,671 | 11,421 | 4,816 | 0.119 USD |

### Id retention on real edits

The Edits run of 2026-11-24 used lesson prompt version 3 on the sections that changed between the Doc exports of 2026-11-19 and 2026-11-24.
It ran on Sonnet `high`, with cache on, `max_tokens` 32,000 and streamed calls.
The folder and the sources of the previous lesson are in the [run matrix](#run-matrix).
Linked to #265.

- 2 sections changed and 4 are new (L14, H13, H14, L15). A new section has no previous JSON, so it is not an edit.
- H12 (homework) gained 73 lines, the learner's answers. L13 (lesson) lost 19 lines, and 3 of them are now in L14.
- Each changed section ran 3 times with each previous JSON. That gives 12 calls and 12 lessons, with no failure.
- The sources are the legacy lesson of the backup of 2026-11-19 and the prompt version 2 output of the 2026-11-19 text.
- `keepEntryIds` renamed no id in any of the 12 calls, so the counts before and after the rule are equal.
- Cost 1.66 USD. Total model cost of the stage, with the 0.99 USD prompt version 3 run of H07 (#269): 21.34 USD of the 22 USD ceiling.
- The largest output is 16,011 tokens, of which 8,861 thinking (H12, legacy previous). It is under the 32,000 cap.

Entry ids kept, and entries with the same content under the same id, per run 1, 2 and 3. The rule is [Stable entry ids](core-logic.md#stable-entry-ids).

| Section | Previous JSON | Items kept | Items same content | Exercises kept | Exercises same content |
|---|---|---|---|---|---|
| H12 | legacy | 10, 9, 10 of 10 | 7, 5, 10 of 10 | 11, 11, 11 of 11 | 0, 1, 11 of 11 |
| H12 | pipeline | 25, 25, 25 of 25 | 23, 24, 24 of 25 | 10, 10, 10 of 10 | 10, 10, 10 of 10 |
| L13 | legacy | 18, 18, 18 of 19 | 18, 18, 18 of 19 | 9, 11, 11 of 12 | 4, 2, 3 of 12 |
| L13 | pipeline | 16, 16, 16 of 16 | 16, 16, 16 of 16 | 11, 11, 11 of 11 | 11, 11, 11 of 11 |

Ids reused for other content:
- Pipeline previous: 4 corrections of H12 in all, with a new `full` and `answer`. The model applied the rule "Corrections of the tutor". No exercise.
- Legacy previous: 7 corrections of H12 with a new `full`.
- Legacy previous: 43 exercises rewritten. 32 keep the answer and the item, 10 keep the item with another answer and 1 keeps neither.

Ids lost:
- L13, legacy previous: 1 vocab item in each run. Its phrase is no longer in the notes. 5 exercises in all are lost, 3 practised that item and 2 an item that stays.
- H12, legacy previous, run 2: 1 correction whose answer is still in the notes.
- Pipeline previous: none.

Comparison and decision:
- The Previous run of prompt version 1 on unchanged text kept 73 of 73 item ids and 51 of 51 exercise ids. That stays the upper bound.
- Decision of the owner, 2026-11-24, #265: the prompt and the rule stay.
- 2026-12-16, #984: the legacy previous JSON occurs at the first sync of each sent section with an imported lesson, per step 6 of [Cutover](../migration.md#cutover). On 2026-11-24 it was expected only for the sections changed after the export. The owner approved this change on 2026-12-16.
- 2026-12-28: the seed of the [Cutover stage spec](cutover.md#source-seed) never ran. The legacy previous JSON occurred at the scheduled sync of 2026-12-28 for the 19 resynced sections, per step 6 of [Cutover](../migration.md#cutover).

## Tests

Unit tests prove the mechanisms of the [Pipeline spike stage](../roadmap.md#stage-2-pipeline-spike):
- `flattenDoc` returns the expected text of the synthetic fixture, one case per element rule.
- The converted lesson JSON schema holds no keyword that structured outputs reject.
- A stubbed response with `stop_reason` `refusal` yields the `refusal` class and no lesson.
- A stubbed response with `stop_reason` `max_tokens` yields the `truncated` class.
- A stubbed response with any other `stop_reason` except `end_turn` yields the `stopped` class.
- A stubbed response that breaks `lessonSchema` yields the `schema` class with its paths.
- The ledger refuses a call whose reservation passes the ceiling, and the settled cost replaces the reservation.
- The cost arithmetic matches a hand-computed case for input, output, 5-minute cache write and cache read tokens, with and without the Batch discount.
- The price reader returns every Claude row of [Prices](../parameters.md#prices).

The real-data runs are evidence for the stage close, not CI tests:
- the section id check of the flatten on the real export,
- each run of the [run matrix](#run-matrix) with its report.

## Sources

- https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get (structured document body, APIs Explorer)
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs (`output_config.format`, unsupported keywords, pattern limits, 24 optional and 16 union properties, Batch support)
- https://platform.claude.com/docs/en/build-with-claude/effort (effort levels and per-model defaults)
- https://platform.claude.com/docs/en/build-with-claude/thinking-steering-and-cost (`usage.output_tokens_details.thinking_tokens`, thinking billed as output)
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching (prefix order, 512-token minimum, best-effort hits in batches)
- https://platform.claude.com/docs/en/build-with-claude/batch-processing (24-hour expiry, no `fallbacks`)
- https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback (`refusal` stop reason, `stop_details`, server-side fallbacks)
- https://platform.claude.com/docs/en/build-with-claude/token-counting (free prompt token count before a call)
- https://zod.dev/json-schema (`z.toJSONSchema` and its `override` option)
