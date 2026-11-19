# Stage spec: Pipeline spike

Status: Approved. It holds the mechanisms of stage "Pipeline spike" in [roadmap.md](../roadmap.md#stage-2-pipeline-spike).

[ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md) and [ADR 0008](../adr/0008-claude-api-cost-guards.md) hold the decisions, the invariants and the bounds.
The roadmap holds the scope and the exit criteria.
This file holds the mechanisms behind them and the tests that prove them.
Prices, limits and measured sizes are in [parameters.md](../parameters.md).

## Layout

| Path | Holds | Tracked | Lifetime |
|---|---|---|---|
| `packages/core` | the Doc flatten and the conversion of `lessonShape` to a JSON schema | yes | kept. Sync in [Stage 8](../roadmap.md#stage-8-automation) uses both |
| `tools/spike/` | the CLI, the lesson prompt, the judge rubric and their tests | yes | a cleanup issue in the [Stage 14](../roadmap.md#stage-14-lesson-pipeline) milestone removes it after the pipeline library replaces it |
| `seed/` | a synthetic `documents.get` fixture with its expected text | yes | kept |
| `private/spike/` | the real Doc export, the legacy backup of the same moment, raw responses, judge scores and the cost ledger | no | until stage "Cutover" is done |

- Tests and builds run on `seed/` data and a stubbed model client. They need no key and no network.
- Only the main session runs the CLI on real data and reads `private/`.
- The CLI reads the key from the file that `--key-file` names. The file lives in `private/spike/` and is never stored in the repository.
- The CLI reads every model price from [Prices](../parameters.md#prices), so prices have one home.

## Doc flatten

Sync reads the Doc through the Docs API, per [Sync access](../adr/0009-google-doc-access.md#sync-access) of ADR 0009.
The flatten defines its own text. The import seeds hashes from it, per step 8 of [Before cutover](../migration.md#before-cutover).

- `flattenDoc(doc)` takes the JSON body of `documents.get` and returns the text that `splitSections` reads.
- Core defines the structural input type it reads. It adds no dependency.
- Each element of the real export has a rule below. The synthetic fixture in `seed/` holds one case of each.
- Reading the Doc as `doc-sync` stays with [Stage 8](../roadmap.md#stage-8-automation).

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

- One versioned prompt file in `tools/spike/`. It ports step 4 of `sync/PROMPT.md` and the [Prompt rules](../adr/0005-lesson-pipeline-code-and-claude-api.md#prompt-rules) of ADR 0005.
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
- Structured outputs reject some keywords with a 400: `minLength`, `maxLength`, numeric bounds, `minItems` above 1, `oneOf`, recursion and `additionalProperties` other than `false`.
- Measured on 2026-11-18, zod emits on `lessonShape` 2 `oneOf`, a `minimum` and `maximum` pair for the integer `number`, 5 `pattern` and 19 optional properties.
- So the conversion maps `oneOf` to `anyOf`, sets `additionalProperties` to `false` and removes the other rejected keywords. A union of tagged objects merges into one object with the tag as an enum, because the API rejected the unions on 2026-11-19 with "The compiled grammar is too large". A unit test asserts that no rejected keyword remains.
- `lessonSchema` enforces the per-kind fields on parse.
- The CLI cleans each response before `lessonSchema`. It drops the keys of another kind and the empty optional values. The report counts cleaned responses apart.
- `lessonSchema` parses each response, and the cleaned response when the raw one fails. It checks the removed keywords and the value rules it adds to `lessonShape`, such as `options` with at least 2 entries, `order` above 0 and the `cloze` or `wrong` rule.
- Structured outputs allow at most 24 optional properties and 16 properties with a union type per schema. Every property of the converted schema is required, because the models skipped optional kind fields. The Full run of 2026-11-19 gave 0 lessons in 25. The unit test asserts 0 optional properties and at most 16 union types, so a schema change that passes a limit fails in CI.
- Patterns may not use backreferences, lookaround or word boundaries. The run records whether the API accepts the entry id patterns. A rejected pattern is removed the same way.
- A schema failure is recorded with the zod issue paths of the cleaned and of the raw response.

## Model calls

- Every call uses the Messages API with adaptive thinking and an explicit `effort`. Default effort differs per model, so no call relies on it.
- Thinking display stays at its default. Thinking is billed as output either way.
- No call sets server-side `fallbacks`. The Batch API rejects them, and a fallback model may sit outside the [allowlist](../adr/0008-claude-api-cost-guards.md#models).
- `max_tokens` is 16,000. The report gives the largest output with thinking, as input to the `max_tokens` cap of the [cost guard](claude-integration.md#cost-guard).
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
| Judge | sweep outputs | Opus | `medium` | none | Messages | quality scores |

- "All" means every section with text after its heading. An empty section is skipped and counted, as in legacy.
- The sample holds 3 lesson and 3 homework sections: the shortest, the median and the longest of each kind by `chars`.
- The sweep runs every model with every effort on every sample section, so it gives 54 outputs.
- `high` on Sonnet is that model's default, so the full run measures an unconfigured production call.
- `xhigh` and `max` stay out. They cost the most and target agentic work.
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

- The stage spends at most 20 USD of model cost, the judge included. It stays below the first global alert of [Project limits](../parameters.md#project-limits).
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

- These classes are a proposal for the sync failure mirror of the [Data stage spec](data.md#admin-mirrors). Stage 8 writes them.

## Inactive learners

A learner who stops training still pays for each changed section while the tutor keeps editing.

- Saving per paused learner and month: the changed sections a month of the "Typical learner, model cost" row of [Measured sizes](../parameters.md#measured-sizes), times the cost of one changed section.
  That cost is the section cost of the Previous run, priced with a cold 5-minute cache write on its prefix.
- The proposed number of inactive days lies above the longest gap between training days in the legacy data, rounded up to whole weeks.
  The legacy data holds the stored `days` and the answer dates per entry.
- The report gives the monthly saving at the learner counts of [Cost at scale](../parameters.md#cost-at-scale) for each 10% of inactive learners. The share is a labelled sensitivity check.
- The pause mechanism, its resume on app start and its tests belong to [Stage 8](../roadmap.md#stage-8-automation).

## Results

The report and every finding are recorded when the stage closes.

- Per section id: tokens, thinking tokens, cache tokens, cost, failure class, quality counts and judge scores. No note text and no hash.
- Aggregates per kind, model and effort, compared with the estimate of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#context).
- This section holds the aggregates and links each finding.
- The rows "Lesson section with previous JSON" and "Model cost of a lesson section" of [Measured sizes](../parameters.md#measured-sizes) take the measured values.
- A lesson schema change becomes an issue in the [Stage 3](../roadmap.md#stage-3-data) milestone, which the [Data stage spec](data.md#tests) compares at its close.
- A prompt change becomes an issue in the [Stage 14](../roadmap.md#stage-14-lesson-pipeline) milestone.
- ADR 0005 moves to Accepted, per its [follow-up](../adr/0005-lesson-pipeline-code-and-claude-api.md#consequences).

## Tests

Unit tests prove the mechanisms behind the [exit criteria of the Pipeline spike stage](../roadmap.md#stage-2-pipeline-spike):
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
