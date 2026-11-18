# Stage spec: Pipeline spike

Status: Draft. It holds the mechanisms of stage "Pipeline spike" in [roadmap.md](../roadmap.md#stage-2-pipeline-spike).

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
| `private/spike/` | the real Doc export, raw responses, judge scores and the cost ledger | no | until stage "Cutover" is done |

- Tests and builds run on `seed/` data and a stubbed model client. They need no key and no network.
- Only the main session runs the CLI on real data and reads `private/`.
- The CLI reads the key from `ANTHROPIC_API_KEY` in its environment. The key is never stored in the repository.
- The CLI reads the model prices from [Prices](../parameters.md#prices), so prices have one home.

## Doc flatten

Sync reads the Doc through the Docs API as `doc-sync`, per [Sync access](../adr/0009-google-doc-access.md#sync-access) of ADR 0009.
The legacy job hashed text from a different reader, the Drive connector of the legacy app.
So the flatten must rebuild the text the legacy hashes were taken from.
Otherwise every seeded hash of step 8 of [Before cutover](../migration.md#before-cutover) misses, and the first sync regenerates every section.

- `flattenDoc(document)` takes the JSON body of `documents.get` and returns the text that `splitSections` reads.
- Core defines the structural input type it reads. It adds no dependency.
- A CLI command saves the export to `private/spike/` with `documents.readonly`, as `doc-sync` through service account impersonation of the operator's credentials.
- The first real export fixes the rules for each element it holds: paragraphs, heading styles, soft line breaks, lists, tables and inline objects.
- The rules are written into this section, and the synthetic fixture holds one case of each.

### Hash oracle

- The CLI runs flatten, `splitSections` and `hashSection` on the real export.
- It compares each section's hash and `chars` with the `sync.sections` entry of the latest legacy backup.
- A section edited after the last legacy sync differs for a known reason. The report lists it apart.
- A mismatch on an unchanged section is a flatten defect. The flatten is fixed until it matches.
- A mismatch that no flatten rule can remove is a recorded finding for step 8 of [Before cutover](../migration.md#before-cutover).
- The report gives the count of matches. It holds no hash values.

## Lesson prompt

- One versioned prompt file in `tools/spike/`. It ports step 4 of `sync/PROMPT.md` and the [Prompt rules](../adr/0005-lesson-pipeline-code-and-claude-api.md#prompt-rules) of ADR 0005.
- The prompt names no person. The learner profile supplies the names, languages and interests.
- The output uses the field names of the [lesson schema](core-logic.md#lesson-schema), such as `native`.
- The request order is the prompt, then the profile, then the section text and the previous JSON. The stable part comes first, so it can be cached.
- A cache breakpoint sits after the profile.
- Values that change per call, such as the current date, go after the breakpoint.

Two modes run the same prompt:
- New section: no previous JSON. This is the first import.
- Changed section: the legacy lesson of the section, mapped per step 5 of [Before cutover](../migration.md#before-cutover), is the previous JSON.
  The estimate of [ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md#context) assumes this mode.

## JSON schema

The [lesson schema](core-logic.md#lesson-schema) assigns the conversion of `lessonShape` to this stage, the first one that calls the model.

- Core converts `lessonShape` with zod 4 `z.toJSONSchema` and sends it as `output_config.format`.
- Structured outputs reject some keywords with a 400: `minLength`, `maxLength`, numeric bounds, `minItems` above 1, `oneOf`, recursion and `additionalProperties` other than `false`.
- So the converted schema carries none of them. A unit test asserts it.
- Those rules stay in `lessonSchema`, which parses every response. Examples: `options` with at least 2 entries, `order` above 0, the `cloze` or `wrong` rule.
- The run records whether the API accepts the id and date patterns. A rejected pattern moves to `lessonSchema` too.
- A schema failure is recorded with the zod issue paths.

## Model calls

- Every call uses the Messages API with adaptive thinking and an explicit `effort`. Default effort differs per model, so no call relies on it.
- Thinking display stays at its default. Thinking is billed as output either way.
- No call sets server-side `fallbacks`. The Batch API rejects them, and a fallback model may sit outside the [allowlist](../adr/0008-claude-api-cost-guards.md#models).
- `max_tokens` is 16,000. The report gives the largest output with thinking, as input to the `max_tokens` cap of the [cost guard](claude-integration.md#cost-guard).
- The report reads tokens from `usage`: input, output, cache write, cache read and `output_tokens_details.thinking_tokens`.

## Task classes

The spike measures one task class of ADR 0008, the lesson pipeline.
Only its prompt exists before stage "Lesson pipeline".
Interactive calls and error reports get their numbers from the golden tests of [Stage 7](../roadmap.md#stage-7-claude-integration) and [Stage 15](../roadmap.md#stage-15-error-reports).
The report gives lesson sections and homework sections apart, because homework adds answer checking.

## Run matrix

| Run | Sections | Models | Effort | Mode | API | Gives |
|---|---|---|---|---|---|---|
| Full | all | Sonnet | `high` | new | Messages, cache on | the end-to-end criterion, cache cost |
| Batch | all | Sonnet | `high` | new | Batch | Batch cost |
| Sweep | sample of 6 | Haiku, Sonnet, Opus | `low`, `medium`, `high` | new | Messages | cost and quality per model and effort |
| Previous | sample of 6 | Sonnet | `high` | changed | Messages | the ADR 0005 estimate, id retention |
| Judge | sweep outputs | Opus | `medium` | none | Messages | quality scores |

- The sample holds 3 lesson and 3 homework sections: the shortest, the median and the longest of each kind by `chars`.
- `high` on Sonnet is that model's default, so the full run measures an unconfigured production call.
- `xhigh` and `max` stay out. They cost the most and target agentic work.
- The runs go in the order of the table, so the criteria runs finish first.

## Cache and Batch

- The full run caches the prompt and profile prefix.
- Its cost without cache follows from the same token counts at the base input price. A second uncached run adds no information.
- The report gives the cost of two production shapes.
  - A first import of 20 sections in a row reads the cache from the second section on.
  - One changed section on the 6-hour schedule finds the cache cold, so it pays the write premium and reads nothing.
- A cache read count of 0 on the full run means the prefix is below the model's minimum. The report records it.
- The Batch run sends the same requests through Message Batches and reports the cost, the run time and any expired request.

## Quality

- Code compares each output with the legacy lesson of its section.
- It counts items, corrections and exercises. It counts the tutor's capitalised phrases that reach a correction.
- In the changed mode it counts the item ids kept from the previous JSON. Progress is keyed by these ids.
- The judge scores each sweep output against a rubric in `tools/spike/`. It returns a structured score per criterion.
- The criteria: corrections follow the tutor's capitals, no invented learner text, correct explanations in the native language, new sentences in exercises, homework answers checked, and no personal content, per [ADR 0011](../adr/0011-privacy-and-data-rights.md#people-named-in-the-notes).
- The judge sees the section, the legacy lesson as reference and the candidate without its model or effort.
- Opus also produces sweep outputs. The report names this possible bias next to the scores.

## Spend ceiling

- The stage spends at most 15 USD of model cost, the judge included.
- The CLI keeps a ledger in `private/spike/` of the actual cost of every response.
- Before each call it adds the call's maximum cost to the ledger: the prompt tokens plus `max_tokens`, at the model's prices.
- A call that would pass the ceiling does not start. The CLI stops and reports the remaining runs.
- A Batch run reserves the maximum cost of all its requests before it is submitted.
- The console spend limit of [ADR 0008](../adr/0008-claude-api-cost-guards.md#per-learner-and-global-limits) is set when the key is created. It is the backstop.

## Failure classes

The CLI reads `stop_reason` before it parses any content.

| Class | Cause | Report |
|---|---|---|
| `refusal` | `stop_reason` is `refusal` | the `stop_details` category. The content is never parsed as a lesson |
| `truncated` | `stop_reason` is `max_tokens` | output and thinking tokens |
| `schema` | the response fails `lessonSchema` | the zod issue paths |
| `api` | an API error or an expired Batch request | the error type |

- These classes are a proposal for the sync failure mirror of the [Data stage spec](data.md#admin-mirrors). Stage 8 writes them.

## Inactive learners

A learner who stops training still pays for each changed section while the tutor keeps editing.

- Saving per paused learner and month: the changed sections a month of the [typical learner](../adr/0008-claude-api-cost-guards.md#capacity) times the section cost of the full run.
- The proposed number of inactive days lies above the longest gap between training days in the legacy review history, rounded up to whole weeks.
- The report gives the monthly saving at the learner counts of [Cost at scale](../parameters.md#cost-at-scale), for the inactive share the legacy history shows.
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
- A stubbed response that breaks `lessonSchema` yields the `schema` class with its paths.
- The ledger refuses a call whose maximum cost passes the ceiling.
- The cost arithmetic matches a hand-computed case for input, output, cache write and cache read tokens.
- The price reader returns the three model prices of [Prices](../parameters.md#prices).

The real-data runs are evidence for the stage close, not CI tests:
- the hash oracle on the real export,
- each run of the [run matrix](#run-matrix) with its report.

## Sources

- https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get (structured document body)
- https://cloud.google.com/docs/authentication/use-service-account-impersonation (impersonation of a service account)
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs (`output_config.format`, unsupported schema keywords)
- https://platform.claude.com/docs/en/build-with-claude/effort (effort levels and per-model defaults)
- https://platform.claude.com/docs/en/build-with-claude/extended-thinking (`usage.output_tokens_details.thinking_tokens`)
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching (prefix order, minimum length, write and read prices)
- https://platform.claude.com/docs/en/build-with-claude/batch-processing (50% price, 24-hour limit, unsupported parameters)
- https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback (`refusal` stop reason, `stop_details`, server-side fallbacks)
