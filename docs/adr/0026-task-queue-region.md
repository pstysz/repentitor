# 0026. Task queue function region

## Status
Accepted

Date: 2026-12-11

## Context
This ADR supersedes, for task queue functions only, two parts of [ADR 0002](0002-firestore-location.md#decision):
- the Decision sentence 'Run Cloud Functions 2nd gen in `europe-west4` too.'
- the Consequence that functions and database share a region.

The rest of ADR 0002 stays in force. The database and the Cloud KMS key ring stay in `europe-west4`.

Facts as of 2026-12-11:
- The deploy of version 0.10.0 failed with `Location 'europe-west4' is not a valid location.` for the queue of `syncSource`.
- A Firebase task queue function gets its Cloud Tasks queue in its own region. The failed request named the queue in the function region.
- The Admin SDK addresses a queue as `locations/{location}/functions/{name}`.
- A function does not need to run in the database region. Distance adds network latency.
- No client calls `syncSource`.
- The task queue functions are `syncSource` and the planned `deletionPass` of #868.

Cloud Tasks locations in Europe and their Cloud Functions tier:

| Location | City | Functions tier |
|---|---|---|
| `europe-central2` | Warsaw | Tier 2 |
| `europe-west1` | Belgium | Tier 1 |
| `europe-west2` | London | Tier 1 and Tier 2 |
| `europe-west3` | Frankfurt | Tier 2 |
| `europe-west6` | Zurich | Tier 2 |

`europe-west4` is not a Cloud Tasks location. London and Zurich are outside the EU, and ADR 0002 keeps data in the EU. Tier 2 costs 40% more than Tier 1, per [Function prices](0002-firestore-location.md#function-prices).

## Options

### Option 1: `europe-west1` for task queue functions
- Cost: Tier 1, the same price as the other functions. A second region constant in code.
- Gain: the only EU Cloud Tasks location at Tier 1.
- Loss: each Firestore and KMS call of the function crosses a region boundary.

### Option 2: `europe-west3` for task queue functions
- Cost: Tier 2, 40% above Tier 1.
- Gain: none over option 1 for a function that no client calls.
- Loss: the higher price.

### Option 3: Move every function to `europe-west1`
- Cost: a redeploy of every function, new Cloud Scheduler jobs and a new region in the app.
- Gain: one functions region.
- Loss: every callable and trigger crosses a region boundary to the database, which cannot move per ADR 0002.

### Option 4: An HTTP function in `europe-west4` behind an operator-made queue in `europe-west1`
- Cost: a queue that the operator creates and an OIDC token check in the function.
- Gain: the function stays next to the database and the key.
- Loss: the Firebase deploy no longer manages the queue, its rate limits and its retries.

## Decision
Use option 1.
Every `onTaskDispatched` function and its queue run in `europe-west1`.
Every other function stays in the region of ADR 0002.
Option 1 is the only valid EU location at the Tier 1 price.
Option 3 moves the latency cost to every learner call.
Option 4 gives up the queue that the deploy manages.

## Consequences
- Positive: the deploy creates the queue in a valid location.
- Positive: a later task queue function reuses the region.
- Negative: cross-region calls to Firestore and KMS add latency and network egress.
- Negative: the queue holds task payloads in Belgium: the account id, the source id and the trigger.
- Follow-up: the privacy policy names the region of the queued tasks.

## Sources
- Cloud Tasks locations: https://cloud.google.com/tasks/docs/locations
- Functions locations: https://firebase.google.com/docs/functions/locations
- Admin SDK `taskQueue` reference: https://firebase.google.com/docs/reference/admin/node/firebase-admin.functions.functions.md
- Firebase task queue functions: https://firebase.google.com/docs/functions/task-functions
- Firestore event triggers and function location: https://firebase.google.com/docs/functions/firestore-events
- Issue #933, the failed deploy of version 0.10.0.
