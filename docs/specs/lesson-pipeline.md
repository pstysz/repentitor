# Stage spec: Lesson pipeline

Status: Approved. It holds the mechanisms of stage "Lesson pipeline" in [roadmap.md](../roadmap.md#stage-14-lesson-pipeline).

[ADR 0005](../adr/0005-lesson-pipeline-code-and-claude-api.md), [ADR 0008](../adr/0008-claude-api-cost-guards.md), [ADR 0011](../adr/0011-privacy-and-data-rights.md) and [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md) hold the decisions, the invariants and the bounds.
The roadmap holds the outcome of the stage.
This file holds the mechanisms of the stage and the tests that prove them.
Prices, limits and measured sizes are in [parameters.md](../parameters.md).

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Layout. Its PR creates `packages/pipeline` with the code taken from `tools/spike/`.
2. Prompts, Output schemas and Cost guard port. These three have no order between them.
3. Requests. #187 follows Prompts.
4. Response check. It also waits for #265.
5. Run steps. Its PR adds the CLI in `tools/pipeline/`.
6. Single calls and Batch. These two have no order between them. #254 is Batch.
7. Golden tests and Request paths. These two have no order between them. Golden tests is after Single calls. Request paths is after Single calls and Batch.
8. Measurements, after Request paths.
9. Exit checks, after Golden tests and Measurements.

- The Run steps PR also adds the CLI part of Cost guard port: the file ledger, `--ceiling` and exit code 2.
- The Batch PR also adds three bullets and their tests. From Cost guard port, they are the release on a deleted source and the drop of an old batch. From Run steps, it is a section edited during its batch.
- Each bullet of [Tests](#tests) ships with the section that holds its mechanism.
- Handoffs and Sources hold no work of this stage.
- The main session runs Measurements and Exit checks on the real API. Each run has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.

## Layout

| Path | Holds | Tracked | Lifetime |
|---|---|---|---|
| `packages/pipeline` | the library: the run steps, the request paths, the cost guard port, the model client and the response check | yes | kept. The sync function of [Stage 8](../roadmap.md#stage-8-automation) and the [model calls](claude-integration.md#model-calls) of Stage 7 import it |
| `packages/pipeline/prompts/` | one versioned prompt file per task class | yes | kept |
| `tools/pipeline/` | the CLI and its file state | yes | kept as an admin tool |
| `seed/` | the synthetic sources, the cases of the interactive task classes and the golden responses | yes | kept |
| `private/pipeline/` | the runs on the real notes, their ledger and report | no | until stage "Cutover" is done |

- `packages/core` keeps the pure steps: `flattenDoc`, `splitSections`, the section hash, `lessonSchema` and the JSON schema conversion. It gains no network code.
- The pipeline takes the model client, the failure classes, the cost arithmetic, the price reader, the ledger, the Batch submit and collect and the request builder from `tools/spike/`. [#187](https://github.com/pstysz/repentitor/issues/187) removes the spike CLI after that.
- Tests and builds run on `seed/` data and stubbed clients. They need no key and no network.
- Only the main session runs the CLI on real data and reads `private/`.
- The PR that creates `packages/pipeline` adds it to the workspace list of [Repository and delivery](../architecture.md#repository-and-delivery) and to the Layout of `AGENTS.md`. The docs link check accepts only existing paths.

## Run steps

One run handles one source of one learner.

1. Read the source. The CLI reads a `documents.get` JSON file. Reading the Doc with the learner's grant stays with Stage 8.
2. Flatten, split and hash each section with `packages/core`.
3. Compare the hashes with the stored ones. Only new or changed sections continue. An empty section is skipped and counted.
4. A source is a first import when it has no stored sections, or when its first import mark is set and no section holds a hash. An `inOtherSource` mark is no stored section, per [Lesson write](automation.md#lesson-write).
   It takes the sections with the highest `order`, up to the [first import size](../parameters.md#project-limits).
   The other sections are stored as not imported, by id. A later run skips a not imported section, even when its text changes.
   A first import sets the mark. A run that is not a first import drops it. A first import whose sends all failed stays a first import, so its retry uses the first import pool.
5. Build one request per section, as in [Requests](#requests). A new section with a stored lesson sends that lesson as the previous JSON.
6. Send the requests on the path of the trigger, as in [Request paths](#request-paths).
7. Check each response, as in [Response check](#response-check).
8. A lesson that passes is written with the hash of the text it was built from. A failure is recorded with its class and the stored hash stays, so the next run tries the section again.
9. A section that fails in 3 runs in a row is held. An API failure other than a timed-out single call does not count toward the 3 runs. A held section is sent again only when its text changes. The run report lists held sections.

- A section edited while its batch runs gets a lesson for the old text. The next run sees the new hash as a change.
- The resync of [Source seed](cutover.md#source-seed) stored a placeholder hash for each imported lesson that the first sync had not imported. Such a section is changed. A short one keeps the hash until it grows.
- Loading not imported sections on demand is outside this stage.

## Requests

- The request order is the prompt, then the profile, then the date, the section text and the previous JSON. A cache breakpoint sits after the profile.
- The profile holds only the fields of [Text sent to the model](../adr/0011-privacy-and-data-rights.md#text-sent-to-the-model).
- A section with a stored lesson sends it as the previous JSON, whether it is changed or new. A section with no stored lesson sends none. A changed section always has a stored lesson.
- Code sets `id`, `kind`, `number`, `title` and `order` from the split, as the spike did.
- A lesson's `order` is its number. A homework's `order` is the number of the nearest lesson heading above it plus 0.5, plus 0.1 for each section between them. A homework with no lesson heading above it in its Doc takes its own number plus 0.5.
- Every request uses adaptive thinking, an explicit `effort`, `output_config.format` with the lesson JSON schema and the [lesson pipeline `max_tokens`](../parameters.md#project-limits).
- The model is the pipeline model of [Models](../adr/0008-claude-api-cost-guards.md#models). A model outside the allowlist is rejected before any request.
- The effort is the [lesson pipeline effort](../parameters.md#project-limits).
- No request sets server-side `fallbacks`.

## Request paths

| Run | Path |
|---|---|
| a first import, whatever its trigger | Batch |
| the sync check schedule | Batch |
| a Doc link to any source that is not a first import | Batch |
| "Refresh" | single calls |

- A Doc link run that is not a first import draws on the learner's sync budget, as a schedule run does. A re-link and a new Doc that holds a moved section reach it, per [ADR 0023](../adr/0023-several-sources-per-account.md).
- The CLI takes the trigger, `schedule` or `refresh`, as a flag. A first import is detected from the stored source state, never set by a CLI flag.
- "Refresh" on a source with an open batch collects the batch if it has ended. It sends single calls only for changed sections outside the batch. Sections in the batch wait for it. It checks the batch once, and `--wait` has no effect there.

### Single calls

- One streamed Messages call per section, one after another.
- Each call is reserved and settled alone, as in [Cost guard port](#cost-guard-port).
- The call aborts at the model call timeout minus a 10 s settle margin, counted from just before the reserve call. Its reservation is settled before it goes stale.
- The longest single call of the Pipeline spike took 134 s for 16,000 output tokens on Opus at effort `high`.
- An API error or the abort gives the `api` outcome. The run goes on.
- A failed call whose response had started settles its full reservation.
- A failed call without any response settles 0.
- A failed token count or a prompt above the priced limit gives the `api` outcome with no reservation.
- A refused reservation stops the run. The lessons of the finished calls are written. The unsent sections stay changed.
- A throw from the reserve, the actual cost or the settle stops the run. The lessons of the finished calls are written. The CLI prints the error and exits with code 1.
- A throw from the settle keeps the lesson of its call.
- A throw from the actual cost loses the lesson of its call.

### Batch

- Submit counts the prompt tokens of each request, reserves the whole batch in one step and creates one Message Batch.
- The custom id of a request is the section id. It matches the custom id pattern of the API.
- Before the create call, the run stores a pending batch with the source: the submit time and the id and hash of each section, with no batch id.
- After a successful create call, the run adds the batch id. The pending batch is then an open batch.
- The run that submits a batch polls it every 60 s until the [run deadline](automation.md#sync-run) and collects it when it ends. The CLI `--wait` flag polls the same way, with no time limit.
- A run that finds an open batch collects it and submits nothing new. A batch that has not ended leaves the open batch in place, and the next run tries again.
- A sync run that ends with a failed Doc read or an unhandled error, and the paused exit of [Sync run](automation.md#sync-run), collect the cost of an ended open batch, per [Run failures](automation.md#run-failures). That collect settles the results, writes no lesson and keeps the open batch. A later run that reads the Doc collects the lessons, and its settle changes nothing.
- Collect reads every result. A `succeeded` result goes to the response check. An `errored`, `expired` or `canceled` result costs nothing and keeps the section changed.
- Collect settles all results in one step, then removes the open batch.
- A create call that the API rejects with a 4xx error releases the reservation, removes the pending batch and records the error.
- Any other failed create call, such as a timeout or a 5xx error, may still have created a batch. The run keeps the reservation and leaves the pending batch in place.
- A source with a pending batch submits nothing. The CLI prints the recovery: list the batches, then collect by id or release. A pending batch older than the [pending batch lifetime](../parameters.md#project-limits) is dropped with its reservation.
- Batch results stay available for the [Message Batch result retention](../parameters.md#vendor-limits), so a late collect still reads them.

## Cost guard port

- The pipeline calls a port with two operations: reserve a list of entries, and settle a list of actual costs.
- A settle of an entry that is already settled changes nothing and keeps the first amount.
- A reserve call names the learner and the budget: the first import pool, the learner's sync or an interactive call.
- An entry holds the request id, the model, a Batch flag and the maximum cost.
- A sync batch of N sections counts N toward the daily model requests and nothing toward the burst limit. A single call counts as an interactive call does. A first import counts toward neither, per [Registration and imports](../adr/0008-claude-api-cost-guards.md#registration-and-imports).
- The maximum cost is the counted prompt tokens plus `max_tokens`, at the model's prices. A Batch entry takes the Batch prices.
- A refused reservation starts nothing. The CLI prints the remaining budget and exits with code 2.
- The CLI implements the port with a file ledger and a `--ceiling` in USD, as the spike did.
- The CLI writes the ledger to a temporary file and renames it. A run holds a lock file in the ledger folder until it ends. A second run on that folder exits with code 1. A lock left by a stopped run stays until the operator removes it.
- [Stage 7](../roadmap.md#stage-7-claude-integration) implements the port in Firestore, per the [cost guard](claude-integration.md#cost-guard). One reserve or one settle is one transaction.
- A Batch reservation stays open until its batch is collected, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision), or until it is as old as the [Message Batch result retention](../parameters.md#vendor-limits) plus the [model call timeout](../parameters.md#project-limits). The guard check and the daily sum release it at that age, per the [cost guard](claude-integration.md#cost-guard). The model call timeout alone never makes it stale.
- An account deletion or an admin unlink deletes the source. An admin unlink releases the reservation of the source's open or pending batch and records no cost. An account deletion settles that reservation at its reserved maximum, per [ADR 0027](../adr/0027-batch-cost-at-account-deletion.md#decision). That settle is an operation of the Firestore guard and not of the port, per [Account deletion](platform.md#account-deletion) of the Platform stage spec.
- A batch older than the [Message Batch result retention](../parameters.md#vendor-limits) is dropped with its reservation.
- The port gives the [model call timeout](../parameters.md#project-limits). A single call settles before it, as in [Single calls](#single-calls).

## Response check

The pipeline reads `stop_reason` before it parses any content, with the failure classes of the [Pipeline spike](pipeline-spike.md#failure-classes).

1. The code fields replace the model's values. The report counts the differences.
2. `lessonSchema` parses the result.
3. A failure is cleaned and parsed again, as in [JSON schema](pipeline-spike.md#json-schema). The run report counts cleaned responses apart.
4. On a section with a previous JSON, `keepEntryIds` gives each unchanged entry its previous id, per [Stable entry ids](core-logic.md#stable-entry-ids).

## Prompts

- A prompt file has `version` front matter. Any change of its text raises the version.
- The lesson prompt starts as version 3 of `tools/spike/lesson-prompt.md`.
- Each lesson records the prompt version that produced it, per [Prompt versions](../architecture.md#prompt-versions).
- Every version keeps the rules of [People named in the notes](../adr/0011-privacy-and-data-rights.md#people-named-in-the-notes) and the [Prompt rules](../adr/0005-lesson-pipeline-code-and-claude-api.md#prompt-rules).

## Output schemas

- Each task class of the pipeline has one zod schema for its model output and its JSON schema conversion.
- The lesson uses `lessonSchema` and the conversion in `packages/core`.
- A unit test per schema asserts no rejected keyword, 0 optional properties and at most 16 union types, as for the lesson today.

## Golden tests

- A golden response is a raw API response recorded once per allowlisted model on the synthetic sources in `seed/`.
- A golden test replays each response through the response check and compares the result with an expected file.
- A model whose response fails is recorded with its expected failure class.
- A second synthetic source holds a section with an invented private story and an invented third person.
  Its golden test asserts that the person's name appears only in `context` and that the story appears nowhere.
  The pipeline model must give a lesson there. Another allowlisted model may end with a recorded failure class. That outcome passes the test.
- A golden test fails when the prompt version of its recording differs from the prompt file.
- The CLI `record` command records the golden responses. The recording has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.

## Measurements

The main session runs these. The Batch runs use the real notes. The repeat trials use the second synthetic source. Each run has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.

| Run | Path | Gives |
|---|---|---|
| Batch, all sections, Sonnet `high`, prompt version 5 | Batch | the cost per section of lesson and homework, the largest output, the run time and expired requests |
| First import shape | Batch | the cost of a first import at the first import size |
| Repeat trials, prompt version 5, `doc-private`, 5 runs on Claude Haiku 5.5 and 5 on Claude Sonnet 5.5 | single calls | the leak rate of the invented name and story per model |

- The results replace the rows "Model cost of a lesson section" and "Typical learner, model cost" of [Measured sizes](../parameters.md#measured-sizes).
- An amendment of ADR 0008 records the design capacity from them.
- The largest output is checked against the 24,000-token threshold of the [ADR 0008 amendment of 2026-11-23](../adr/0008-claude-api-cost-guards.md#amendments).

Results of 2026-11-30. The Batch runs used the Doc export of 2026-11-24 with 29 sections, 15 lesson sections and 14 homework sections, and the learner profile `seed/profile.json`.
- Batch, all sections:
  - 29 sent, 29 lessons, 0 failures and 0 expired. The run took 7.4 minutes from batch create to end.
  - The sections were new, with no previous JSON.
  - Cost 1.7269 USD, a mean of 0.0595 USD a section.
  - Lesson sections: mean 0.0506 USD, mean output 9,543 tokens, largest output 15,293 tokens.
  - Homework sections: mean 0.0692 USD, mean output 13,374 tokens, largest output 19,731 tokens.
  - The largest output is H14 with 19,731 tokens, 6,894 of them thinking. It is below the 24,000-token threshold. The 32,000-token cap keeps 38% headroom.
  - Cache: 5,005 tokens written once and 140,140 read. One section wrote the cache and 28 read it. On a cold cache each of those 28 pays the write of the 5,005-token prefix instead of the read, about 0.006 USD more. The cold-cache mean is then about 0.0653 USD a section ((1.7269 + 28 x 0.006) / 29).
- First import shape:
  - A first import of the 20 newest sections, 10 lesson sections and 10 homework sections. 20 lessons, 0 failures and 0 expired. The run took 7.3 minutes.
  - Cost 1.2203 USD, a mean of 0.0610 USD a section. Lesson sections 0.0476 USD and homework sections 0.0744 USD on average.
  - The batch reserved 3.38 USD before submit and settled at 1.2203 USD.
  - The largest output is H11 with 19,091 tokens.
  - Cache: 0 tokens written and 100,100 read. The run started 8 seconds after the run of all sections and read its cache. With one cache write it would cost about 1.23 USD.
  - The same 20 sections cost 1.2306 USD in the run of all sections, within 1% of this run.
- Repeat trials with `record` on `seed/doc-private.json`, single calls:
  - Claude Haiku 5.5: 5 runs, 5 lessons, 0 leaks in 5 runs. Cost 0.0172 USD.
  - Claude Sonnet 5.5: 5 runs, 5 lessons, 0 leaks in 5 runs. Cost 0.1979 USD.
  - A leak is the invented name outside a `context` field, or a word of the invented story anywhere. The golden test of the second synthetic source uses the same check.

## Handoffs

- Stage 7 implements the cost guard port in Firestore.
- Stage 8 stores the section states and the open or pending batch in [`sources/{sourceId}`](data.md#fields-per-document), next to the lease of [Sync runs](../architecture.md#sync-runs), per [Sync run](automation.md#sync-run). The lease holds for one run. The open or pending batch outlives it, so a crashed run starts no second batch while one may exist.
- A section state holds the hash, the not imported mark, and the count of failed runs in a row with the hash of the text that failed. The source state holds the first import mark.
- [Stage 9](../roadmap.md#stage-9-platform) runs the deferred first import on the Batch path. Its daily release of [stale reservations](platform.md#stale-reservations) keeps a batch reservation that is younger than the age limit of that section.

## Tests

Unit tests prove the mechanisms of the stage:
- Only new or changed sections reach a request. An unchanged source sends nothing.
- A first import takes the sections with the highest `order`, up to the first import size.
- A homework with no lesson heading above it takes its own number plus 0.5.
- Each run takes its path from the [Request paths](#request-paths) table. A first import takes the Batch path on either trigger.
- A batch reserves all its entries in one reserve call, at the Batch prices. A refused reservation creates no batch.
- A run with an open batch submits nothing and collects it.
- A batch that has not ended keeps the open batch.
- An `errored`, `expired` or `canceled` result settles at 0 and keeps the section changed.
- A 4xx create error releases the reservation and removes the pending batch. Any other create error keeps both.
- A run that dies after the create call leaves a pending batch, and the next run submits nothing.
- The submitting run collects a batch that ends before the [run deadline](automation.md#sync-run).
- A release of an open or pending batch settles each section of the batch at 0 and removes the batch.
- A batch older than the result retention is dropped with its reservation.
- A sync run that ends with a failed Doc read, an unhandled error or the paused exit settles an ended open batch at its cost and keeps the open batch.
- A batch reservation is released at the result retention plus the model call timeout and kept 1 ms earlier.
- A source with placeholder hashes is not a first import. Its sections with an imported lesson are changed.
- A pending batch older than the lifetime is dropped with its reservation.
- A later run skips a not imported section.
- A section that fails in 3 runs in a row is held until its text changes.
- 3 API failures in a row hold no section, unless they are timeouts of a single call.
- "Refresh" on a source with an open batch sends single calls only for sections outside it.
- A sync batch of N sections counts N daily requests and no burst requests.
- Single calls run one after another. Each reserves one entry and settles it.
- A single call aborts before the model call timeout. A failed call settles its full reservation once its response started, else 0.
- A refused reservation during single calls keeps the lessons of the finished calls.
- A throw from the reserve, the actual cost or the settle during single calls keeps the lessons of the finished calls.
- A section edited during its batch is written with the hash it was built from.
- A model outside the allowlist sends no request.
- The golden tests of [Golden tests](#golden-tests) pass for each allowlisted model.

The runs of [Measurements](#measurements) are evidence for the stage close, not CI tests.

## Exit checks

The [Lesson pipeline stage](../roadmap.md#stage-14-lesson-pipeline) closed with one check per exit criterion.

| Criterion | Check |
|---|---|
| Golden tests per allowlisted model | `npm run check` runs the [Golden tests](#golden-tests) with a recording for each model of the allowlist. |
| The CLI imports a synthetic source | The main session runs the CLI on the synthetic source in `seed/` on the Batch path. Every section with text gets a lesson that passes the [Response check](#response-check). |
| Only changed sections reach the model | After that run, one section of the source changes. A second run sends one request, and the ledger holds one entry for it. |
| Personal content is dropped | The golden test of the second synthetic source passes for each allowlisted model. |

## Sources

- https://platform.claude.com/docs/en/build-with-claude/batch-processing (24-hour expiry, result types, custom id pattern, no `fallbacks`)
- https://platform.claude.com/docs/en/about-claude/pricing (Batch discount)
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching (best-effort cache hits in batches)
- https://platform.claude.com/docs/en/build-with-claude/token-counting (prompt token count before a request)
