# Stage spec: Claude integration

Status: Approved. It holds the mechanisms of stage "Claude integration" in [roadmap.md](../roadmap.md#stage-7-claude-integration).

[ADR 0008](../adr/0008-claude-api-cost-guards.md), [ADR 0009](../adr/0009-google-doc-access.md), [ADR 0011](../adr/0011-privacy-and-data-rights.md) and [ADR 0024](../adr/0024-learner-grant-for-doc-reads.md) hold the decisions, the invariants and the bounds.
The roadmap holds the outcome of the stage.
This file holds the mechanisms of the stage and the tests that prove them.
Prices, limits and measured sizes are in [parameters.md](../parameters.md).
Vendor facts without a source here come from the sources of those ADRs.

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Cost guard, after #288. Its PR also holds Burst limit. Doc link, then Doc link proof, then Doc link fallback. Cost guard and the Doc link chain have no order between them.
2. Model calls, after Cost guard and #290.
3. Hint, Check, Explain, Word suggestion, New sentences and Level suggestion. These six have no order between them.
4. Measurements, after the six callables and #291. #255 is the Measurements issue. `/create-issues 7` edits its body to the scope of Measurements.
5. Golden tests, after Measurements and #293.
6. Exit checks, after Golden tests, Doc link proof and Doc link fallback.

- Doc link also follows #225, because its button sits in Profile.
- Hint and Check also follow #229, because their buttons sit in training. Level suggestion also follows #225, because its button sits in Profile.
- Each of the six ships its row of Task classes with its schema.
- The PR that adds a button also applies the app lines of Burst limit and Model calls to it. The Check PR takes `translate` cards into the session mix and out of it.
- Explain, Word suggestion and New sentences split in two. The callable ships first. Its button follows the stage 6 view that hosts it: the hard entries view for Explain and New sentences, the own word form for Word suggestion.
- Doc link fallback runs only when a case of Doc link proof fails. When every case passes, its issue closes as not planned.
- Doc link proof holds operator steps and a docs change only.
- Each bullet of [Tests](#tests) ships with the section that holds its mechanism.
- Sync cost and Handoffs hold no work of this stage. Stage 14 and Stage 8 build the sync recording.
- The main session runs Measurements and the golden recording on the real API. Each run has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.

## Cost guard

The reserve-and-settle rule and its bounds are in [Cost recording](../adr/0008-claude-api-cost-guards.md#cost-recording) in ADR 0008.

1. A first transaction on `usage/{uid}` and `platform/usage` checks every limit of a learner call. An admin call follows [Admin calls](#admin-calls).
   It counts one request and reserves the call's maximum cost.
2. The model call runs.
3. A second transaction replaces the reservation with the actual cost.

- The guard implements the cost guard port of the [Lesson pipeline stage spec](lesson-pipeline.md#cost-guard-port) in Firestore. One reserve or one settle is one transaction.
- The PR adds to the `platform/config` schema of core the model prices and, per task class, the model, the effort and the `max_tokens` cap.
- A `tools/` script writes these values. Operator step: run it in production.
- Each interactive task class holds the model of its row "Interactive call model, `<class>`" in [Models and versions](../parameters.md#models-and-versions), and the effort and cap of its row "Interactive effort and `max_tokens`, `<class>`" in [Project limits](../parameters.md#project-limits). [Measurements](#measurements) set them.
- The guard reads the day count, the month cost, the minute bucket and open reservations.
- They sit in the `current` block of `usage/{uid}`.
- The maximum cost is the prompt tokens plus the `max_tokens` cap, at the model's prices in `platform/config`.
- The actual cost is the token usage of the response times the same prices.
- Each transaction reads `usage/{uid}` and `platform/usage`. A learner call writes both. An admin reserve writes `platform/usage` only to create it or to roll its month.
- The [Data stage spec](data.md#budget-arithmetic) counts their reads and writes.
- The first transaction of an account creates `usage/{uid}`. It reads the account creation time from Firebase Auth once and stores the end of week one.
- The week-one cap counts the cost of interactive calls until that time.
- Over a limit, the function returns `resource-exhausted` with the name of the limit. No model call starts.
- A reservation not settled within the [model call timeout](../parameters.md#project-limits) counts as stale.
- The next guard check of that learner releases it.
- The daily sum releases it in `platform/usage`, per the [Platform stage spec](platform.md#stale-reservations).
- The model call timeout rule above never makes a batch reservation stale. The reservation stays open until its batch is collected, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision), or until the release of the next line.
- A batch reservation not settled within the [Message Batch result retention](../parameters.md#vendor-limits) plus the model call timeout is released the same two ways. The guard check releases it in `usage/{uid}` and `platform/usage`. The daily sum releases it in `platform/usage`. The release records no cost.
- An account deletion settles the batch reservations of the account at their reserved maximum, per [Account deletion](platform.md#account-deletion) of the Platform stage spec. That settle is one more transaction of the Firestore guard. The port keeps its two operations.

### Admin calls

- An account with the `admin` claim of [ADR 0006](../adr/0006-auth-open-signup-and-admin.md) skips every limit of the guard and the in-memory burst check, per [ADR 0008](../adr/0008-claude-api-cost-guards.md).
- The callable reads the claim from the caller's ID token.
- An admin call reserves in `usage/{uid}` only.
- Its settle adds the actual cost to `usage/{uid}` and to `adminCost` of `platform/usage`.
- `cost` of `platform/usage` stays learner spend, so an admin call leaves the learner share alone.
- A month roll closes `adminCost` next to `cost`.

## Burst limit

- Over the burst limit, the function returns `resource-exhausted` with a retry time.
- The app waits until that time.

## Model calls

- Each interactive feature is one callable function and one task class of [Models](../adr/0008-claude-api-cost-guards.md#models).
- Callables live in `functions/src/model/`. Prompts live in `packages/pipeline/prompts/`, one versioned file per task class, as in [Prompts](lesson-pipeline.md#prompts).
- Every function that calls the model imports the model client, the cost guard and the response check from `packages/pipeline`, per [Functions](../architecture.md#functions).
- The runtime and `doc-sync` service accounts may read the model key in Secret Manager. Operator step before the first deploy of a model callable: grant both the secret accessor role on that one secret. Grant `ci-deploy` the Secret Manager Viewer role on it too.

A call runs these steps:

1. Firebase Auth must hold the caller. App Check follows [Functions](../architecture.md#functions).
2. In `maintenance` or `hardStop` the callable returns `unavailable`, per [Service state](../adr/0008-claude-api-cost-guards.md#service-state).
3. A zod schema checks the input. Each text field has a maximum length. The client never sends a model id or prompt text.
4. The model, the effort and the `max_tokens` cap come from `platform/config` per task class. A model outside the allowlist is rejected before the guard.
5. The guard reserves, as in [Cost guard](#cost-guard).
6. One Messages call runs with adaptive thinking, the effort, `output_config.format` with the task class schema and the task class `max_tokens`. No call sets `fallbacks`.
7. The response check reads `stop_reason` first and parses with the task class schema, as in [Response check](lesson-pipeline.md#response-check).
8. The guard settles. A failed call settles its actual cost too.
9. The callable writes one log line and returns the parsed answer, or `internal` with the failure class.

- The client sends the card or entry fields it shows and the profile fields of [Text sent to the model](../adr/0011-privacy-and-data-rights.md#text-sent-to-the-model). The callable reads no lesson or profile document, except Level suggestion.
- A learner who sends other text reaches only their own answers, within their limits and the schema.
- The six model callables are not producers of [Producers and devices](platform.md#producers-and-devices). A write after an account deletion is removed by the second pass, as a queued client write is.
- The app hides model buttons offline and says why, per [Offline](../architecture.md#offline).
- After `resource-exhausted` without a retry time, the app turns model features off until the app is reopened or reloaded. `translate` cards then leave the session mix.
- The PR of this section sets the timeout and `maxInstances` of the callables and adds them to [parameters.md](../parameters.md).

### Call logs

Each model call writes one structured log line, per [Observability](../architecture.md#observability).

| Event | Fields |
|---|---|
| `modelCall` | uid, task class, model, effort, prompt version, input, output, thinking, cache write and cache read tokens, duration in ms, cost in USD, result `ok` or the failure class |
| `modelCallRejected` | uid, task class, the limit or the service state that refused it |

- A line carries ids only. It never holds prompt text, answers, names or profile values, per the logging rule of [ADR 0011](../adr/0011-privacy-and-data-rights.md#other-rules).
- Alerts on these lines are Stage 8 work, per [Alerts](automation.md#alerts).

## Task classes

| Task class | Callable | Feature | Input | Output | Writes |
|---|---|---|---|---|---|
| `hint` | `hint` | the Describe step of the [Hint ladder](core-logic.md#hint-ladder) | card type, prompt, answer | `hint` | none |
| `check` | `check` | "ask Claude" and the automatic check of `translate` cards | card type, prompt, expected answer, accepted variants, the learner's answer, the local verdict | `verdict`: `correct`, `acceptable` or `wrong`, `explanation`, `corrected` | none |
| `explain` | `explain` | "Explain differently" and "Explain once more" | the entry, the previous explanation if any | `memo`, `compare`, 3 `examples` | the explanation of the entry |
| `word` | `suggestWord` | own word suggestion | the native word and the filled fields | `en`, `example`, `note`, up to 3 `accept` | none |
| `sentences` | `newSentences` | new sentences with hard entries | up to 8 hard entries | per entry: key, sentence with `___`, answer, accepted variants, native sentence, explanation | none |
| `level` | `suggestLevel` | the level suggestion | none | `level` of the CEFR scale, `reason` | `levelSuggestion` |

- Explanations, notes and reasons are in the learner's native language.
- Each task class has one zod schema and its JSON schema conversion, as in [Output schemas](lesson-pipeline.md#output-schemas).
- The schema parse checks the counts that structured outputs cannot, such as 3 examples and up to 3 accepted variants.
- The prompts of the legacy app are a reference for each prompt. They are not copied.

### Hint

- After the last letter step, the ladder offers Describe on typed cards.
- Code masks the answer words of 4 or more letters in the hint before the app shows it.
- The app keeps the hint per card for the session. A second Describe on the card makes no call.
- The app adds 1 to the `hints.l2` counter of [Telemetry counters](app-mvp.md#telemetry-counters) per hint shown.

### Check

- "Ask Claude" shows on a typed card with a `wrong` or `alt` verdict, as in the [Parity table](../legacy-app.md#parity).
- A `translate` card calls `check` by itself when the local verdict is not `correct`.
- When the automatic check fails, the card offers "Ask Claude" once. A failed ask by the learner gets no retry.
- The model verdict never rates the answer. The local verdict rates it.
- The override "count my answer" shows when the local verdict is `wrong` and the model verdict is not `wrong`. It calls `overrideAnswer`, per [Scheduler](core-logic.md#scheduler). The override does not show after a hinted answer, which keeps the rating of [ADR 0014](../adr/0014-repetition-algorithm.md), and the band says why.
- `translate` cards join the session mix while model features are on, per [Cost guards](../architecture.md#cost-guards).
- The app adds 1 to the `ask` counter per call.

### Explain

- The callable writes the explanation into the lesson under `explanations.items.{id}` or `explanations.exercises.{id}`, or into the word page under `explanations.{id}`, per [Word pages, hard flags and level](data.md#word-pages-hard-flags-and-level).
- The write is a field-path update. It fails when the document does not exist.
- It also sets `updatedAt` to the server time, so delta loading sees it, per [Delta loading](data.md#delta-loading).
- "Explain once more" sends the previous explanation, so the prompt asks for another angle. The new explanation replaces it.
- An explanation write is rare, so it stays outside the bounds of the [Budget arithmetic](data.md#budget-arithmetic).

### Word suggestion

- The own word form calls `suggestWord` with the native word.
- The app fills only empty fields. The learner saves the word as a learner write.

### New sentences

- The hard entries view sends up to 8 hard entries, the most recently marked first.
- Code drops an item without `___` or without an answer.
- The app keeps the generated cards for the session. They are never stored.
- A generated card shows a label and no report flag. It reviews only the entry it came from, per [Scheduler](core-logic.md#scheduler).

### Level suggestion

- A "Suggest my level" button in Profile calls `suggestLevel`.
- The callable reads the [level suggestion input](../parameters.md#project-limits) of the learner's lessons, with their homework.
- It writes `levelSuggestion` as `{level, reason, at}` in `learners/{uid}`. It never writes `level`.
- Profile shows the suggestion with a button that sets it as the level. That button is a learner write of `level`.
- The run after a first import is Stage 8 work, per [Handoffs](#handoffs).

## Measurements

The main session runs these on synthetic cases in `seed/`. Each run has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.

- The PR adds a `measure` command to the CLI in `tools/pipeline/`. It takes the judge of `tools/spike/`, from the git history once #187 has removed it.

- Each task class has a set of cases. The cases cover each card type the task class takes.
- Every case runs on Claude Haiku 5.5 and Claude Sonnet 5.5, at effort `low` and `medium`.
- The judge of the [Pipeline spike](pipeline-spike.md#quality) scores each output with a rubric per task class. Native language explanations are one criterion.
- A task class takes the cheapest model and effort with no schema failure and a mean score of at least 4 per criterion.
- The `max_tokens` cap of a task class is twice its largest output, thinking included, rounded up to 1,000 tokens.
- The results go to [parameters.md](../parameters.md): the model, the effort and the `max_tokens` cap per task class, and the cost of an interactive call. The `tools/` script of [Cost guard](#cost-guard) writes them to `platform/config`.
- A task class whose model is not Haiku needs an amendment of [ADR 0008](../adr/0008-claude-api-cost-guards.md#amendments) with the new typical learner cost.

## Golden tests

- Golden responses are recorded per task class on the synthetic cases, once per allowlisted model, as in [Golden tests](lesson-pipeline.md#golden-tests).
- A golden test replays each response through the response check of its task class and compares the result with an expected file.
- A golden test fails when the prompt version of its recording differs from the prompt file.
- The recording has a ceiling. [Cost guard](task-flow.md#cost-guard) says when the owner approves it first.

## Sync cost

- Sync recording per section follows [Cost recording](../adr/0008-claude-api-cost-guards.md#cost-recording) in ADR 0008.
- A section sent as a single call uses the two [cost guard](#cost-guard) transactions, so it costs the reads and writes of one interactive call.
- A batch uses the two transactions once for all its sections, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision).
- A run of single calls killed at the function timeout leaves at most one open reservation, which goes stale.
- An open batch holds one reservation until a settle collects its cost, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision), or until the age release of the [cost guard](#cost-guard). The collect of the cost of [Run failures](automation.md#run-failures) is such a settle.

## Doc link

The Picker step is in [Link check](../adr/0009-google-doc-access.md#link-check) in ADR 0009.
The rules every link passes are in [Link invariants](../adr/0009-google-doc-access.md#link-invariants).

The link click first opens the Google code client in popup mode for the `drive.file` scope.
The client sends the code to the callable `storeGrant`, per [Doc grant](#doc-grant).
`storeGrant` stores the grant and returns an access token, which the Picker opens with.

1. After the Picker step, the client sends the Doc id and the short-lived Picker access token to the callable `linkDoc`. The token comes from `storeGrant`.
2. The function calls `files.get` and `permissions.list` with that token. `files.get` reads `mimeType` and `name`.
3. It applies the permission rules of the link invariants to the result.
4. The transaction of the link invariants writes the entry at `docLinks/{sha256(docId)}`.

- The same transaction creates the source at `sources/{sha256(docId)}`, per [Paths](data.md#paths), or adds the link to an existing one there. An existing source keeps its `sections`, per the [link invariants](../adr/0009-google-doc-access.md#link-invariants).
- The same transaction writes `sync.title` from `name`, per [Sync status](automation.md#sync-status).
- An existing `docLinks` entry for another account rejects the link.
- The link adds a source and keeps the other sources of the account, per [ADR 0023](../adr/0023-several-sources-per-account.md).
- A link past the [sources per account](../parameters.md#project-limits) limit is refused with `SOURCE_LIMIT`. The transaction of step 4 makes the check, so an approval of [Doc link fallback](#doc-link-fallback) makes it too.
- The same transaction writes `linkedAt` on the source with the time of a new `docLinks` entry.
- A re-link of the same Doc by the same account succeeds, keeps `createdAt` and `linkedAt` and adds no second source. `linkDoc` returns `relinked: true` when the account's `docLinks` entry existed before the call, else `false`.
- The app shows "Doc linked." for a new link. A re-link shows that the Doc is already linked and was not added again. When the source of that Doc had the cause `readError` before the click, the message adds that access is restored.
- A refused `permissions.list` refuses the link with `NOT_EDITOR`.
- An admin unlink deletes the `docLinks` entry and the source. It releases the reservation of the source's batch, per the [Lesson pipeline stage spec](lesson-pipeline.md#cost-guard-port). It removes the source's entry from the mirror of [Run failures](automation.md#run-failures), and the document when no entry is left. It deletes `grants/{uid}` only when the account has no other linked source.
- In `maintenance` the link is written and no sync starts. The first sync check after the state returns to `normal` imports the source.
- In `normal` the link requests a sync run of the source with a `link` task, as steps 4 and 5 of [Refresh](automation.md#refresh) do. While a run of that source is in progress, the link enqueues nothing and returns the link result. A failed queue call removes the `sync.requestedAt` that the link wrote, and the link stays.
- The link button sits at the end of the sync view, per [Sync view](automation.md#sync-view). It reads "Link Google Doc" without a linked Doc and "Link another Google Doc" once a linked Doc exists. A source with no Doc link does not count.
- Operator steps: enable the Google Picker API, create the OAuth client and the Picker API key, and restrict the key to `<APP_DOMAIN>` and the review site.
  Then set the variables `PICKER_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_PROJECT_NUMBER` of [Workload Identity Federation](delivery.md#workload-identity-federation).
- Operator steps for the grant: enable the Cloud KMS API and create the key ring `doc-grants` in `europe-west4`. Create the key `refresh-token` in it, with software protection and no automatic rotation.
  Grant `doc-sync` `roles/cloudkms.cryptoKeyEncrypterDecrypter` on that key only.
  Create the secret `GOOGLE_OAUTH_CLIENT` with the OAuth client JSON, which holds `web.client_id` and `web.client_secret`. Grant `doc-sync` `roles/secretmanager.secretAccessor` on it.
- `linkDoc` has the limits of [Project limits](../parameters.md#project-limits). A call past the Doc link rate limit of that table is refused with `resource-exhausted` before any Drive call.

### Doc grant

[ADR 0024](../adr/0024-learner-grant-for-doc-reads.md) sets the grant. The mechanism is below.

- `storeGrant` is a callable that runs as `doc-sync`. It declares the secret `GOOGLE_OAUTH_CLIENT`. `linkDoc` declares no secret and reads no grant.
- Its input is the authorization code only. The exchange uses the `Origin` header of the call as `redirect_uri`.
- A response without `drive.file` in its scope is revoked and refused with `NO_GRANT`.
- The function encrypts the refresh token with the Cloud KMS key `refresh-token` of the key ring `doc-grants`. It stores `{token, createdAt}` at `grants/{uid}`, where `token` is the ciphertext.
- A new grant replaces the old one. A cancelled Picker leaves the stored grant.
- A response without a refresh token keeps a stored grant and returns the access token. Without a stored grant, the function revokes the access token and refuses with `failed-precondition` and `NO_GRANT`. The app asks the learner to press the link button again.
- In `hardStop` `storeGrant` returns `unavailable`. It has the limits of [Project limits](../parameters.md#project-limits). A call past the Doc grant rate limit of that table is refused with `resource-exhausted` before the code exchange.
- Clients never read or write `grants`. Only `doc-sync` holds the key rights and the OAuth client secret.
- The read of a grant returns an access token, `none` without a grant, or `refused` after Google refuses the refresh token. A refused grant is deleted, per [Lost grant](../adr/0024-learner-grant-for-doc-reads.md#lost-grant).
- The unlink of the last linked source of an account deletes the grant. An unlink that leaves another linked source keeps it, because one grant serves every source of the account.
- Account deletion deletes the grant. The export lists `grants/{uid}` with `createdAt` and without `token`, per [Data export](app-complete.md#data-export).
- The Doc read of [Doc read](automation.md#doc-read) uses the grant. `linkDoc` checks the Doc with the Picker token and discards it.

## Doc link proof

The operator runs the proof on the review site with real Google accounts.
It verifies the two items of the [ADR 0009 follow-up](../adr/0009-google-doc-access.md#consequences).

| Case | Expected |
|---|---|
| A Doc that names the operator's Google account as an editor | the link passes |
| A Doc shared with the operator by link only | the link fails |
| A Doc whose editors cannot share | the link passes |
| The operator's own notes Doc, shared by the tutor with the operator's email | the link passes |

- A second Google account of the operator owns the first three Docs.
- No proof Doc is shared with `doc-sync`. The operator removes a share left from an earlier run first.
- All cases pass: ADR 0009 becomes Accepted, with the date and the result per case.
- A case fails: the result goes into ADR 0009, and Doc link fallback runs.

## Doc link fallback

The fallback of ADR 0009 applies when the Doc link proof shows that the check cannot work.

- The function writes a pending link, and the admin approves or rejects it.
- An approval writes the link and the source as step 4 of [Doc link](#doc-link) does, and keeps the `sections` of an existing source.
- Until the admin panel exists in stage "Platform", the admin uses a `tools/` script for this.
- The script authenticates with `gcloud auth application-default login`.

## Handoffs

- Stage 8 runs the level suggestion after a first import, from the sync function. It imports the code and does not call the callable. See [Level suggestion after a first import](automation.md#level-suggestion-after-a-first-import).
- Stage 8 builds the alerts on the [Call logs](#call-logs) lines, per [Alerts](automation.md#alerts).
- Stage 9 lets the admin change the model per task class, per [Models](../adr/0008-claude-api-cost-guards.md#models).
- The Statistics tab of Stage 9 shows the month cost as `cost` plus `adminCost` of `platform/usage`.
- A guard user with no ID token, such as the sync and report runs of Stage 8, sets the `admin` option from the account's claim in Firebase Auth.

## Tests

Unit tests prove the mechanisms of the stage:
- Each task class schema passes the JSON schema checks of [Output schemas](lesson-pipeline.md#output-schemas).
- The hint mask hides every answer word of 4 or more letters.
- New sentences drops an item without `___` or without an answer.
- A model verdict never changes the rating. The override shows only for a local `wrong` and a model verdict that is not `wrong`.
- A log line holds no field outside its row of [Call logs](#call-logs).

Emulator tests with a stubbed model client prove the callables:
- Each callable returns a schema-valid answer.
- Each limit rejects a call with `resource-exhausted`, starts no model call and writes one `modelCallRejected` line: the day count, the month cost, the burst limit, the week-one cap and the learner share.
- The burst limit returns a retry time.
- An admin call passes a limit that refuses a learner call. Its cost goes to `adminCost` of `platform/usage`, not to `cost`.
- `maintenance` and `hardStop` refuse each of the six model callables with `unavailable`.
- A model outside the allowlist sends no request.
- A failed model call settles its actual cost and releases the reservation.
- A stale reservation is released by the next guard check.
- The settle at the reserved maximum books a sync batch reservation in `usage/{uid}`, in `platform/usage` and in the hour of the settle, and counts no request. A pool reservation adds its maximum to the pool cost, and a later first import over the room left is refused with `importPool`. An unknown id, an already settled id and a missing `usage/{uid}` write nothing. A reservation that `platform/usage` does not hold is removed and books nothing.
- `suggestLevel` writes `levelSuggestion` and leaves `level` unchanged. The rules reject a learner write of `levelSuggestion`.
- `explain` writes one explanation by field path, sets `updatedAt` and fails on a missing document.
- The Doc link rejects link access, accepts a named editor and rejects a Doc linked to another account.
- The Doc link accepts a second Doc of the same account and keeps both sources, and refuses a Doc past the sources per account limit.
- The Doc link fallback writes a pending link, and the script approves or rejects it.
- `storeGrant` stores a grant that holds only ciphertext and `createdAt`, and a second grant replaces the first.
- `storeGrant` refuses an unauthenticated call, an invalid payload and `hardStop`. It refuses a response without `drive.file` and a response without a refresh token when no grant exists.
- `linkDoc` and `storeGrant` refuse a call past their rate limit with `resource-exhausted`. The refused call makes no Drive call and no code exchange.
- No document outside `grants` holds a token after `storeGrant`.
- A grant that Google refuses is deleted, and a missing grant reads as `none`.
- The export of a grant holds `createdAt` and no `token`.
- The rules reject an owner read and an admin read of `grants`.

The golden tests of [Golden tests](#golden-tests) pass for each allowlisted model.

## Exit checks

The [Claude integration stage](../roadmap.md#stage-7-claude-integration) closed with one check per exit criterion.

| Criterion | Check |
|---|---|
| Golden tests per allowlisted model | `npm run check` runs the [Golden tests](#golden-tests) of the six task classes with a recording for each model of the allowlist. |
| The Doc link proof or the fallback | The operator runs the [Doc link proof](#doc-link-proof) and ADR 0009 becomes Accepted. When a case fails, the Doc link fallback emulator test of [Tests](#tests) passes instead. |
| A schema-valid answer per feature | The emulator test of each callable returns an answer that its task class schema parses. |
| The level suggestion never overwrites the level | The `suggestLevel` emulator test of [Tests](#tests) passes. |
| A request over a limit is rejected and logged | The limit emulator tests of [Tests](#tests) pass for every limit. |

## Sources

- https://platform.claude.com/docs/en/build-with-claude/effort (effort levels and per-model defaults)
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs (`output_config.format`)
- https://developers.google.com/workspace/drive/picker/guides/overview (Picker API key and OAuth client)
