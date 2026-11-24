# Stage spec: Claude integration

Status: Draft. It holds the mechanisms of stage "Claude integration" in [roadmap.md](../roadmap.md#stage-7-claude-integration).

[ADR 0008](../adr/0008-claude-api-cost-guards.md) and [ADR 0009](../adr/0009-google-doc-access.md) hold the decisions, the invariants and the bounds.
This file holds the mechanisms behind them.
Vendor facts without a source here come from the sources of those ADRs.

## Cost guard

The reserve-and-settle rule and its bounds are in [Cost recording](../adr/0008-claude-api-cost-guards.md#cost-recording) in ADR 0008.

1. A first transaction on `usage/{uid}` and `platform/usage` checks every limit.
   It counts one request and reserves the call's maximum cost.
2. The model call runs.
3. A second transaction replaces the reservation with the actual cost.

- The guard reads the day count, the month cost, the minute bucket and open reservations.
- They sit in the `current` block of `usage/{uid}`.
- The maximum cost is the prompt tokens plus the `max_tokens` cap, at the model's prices in `platform/config`.
- The actual cost is the token usage of the response times the same prices.
- Each transaction reads and writes `usage/{uid}` and `platform/usage`.
- The [Data stage spec](data.md#budget-arithmetic) counts their reads and writes.
- A reservation not settled within the call timeout counts as stale.
- The next guard check of that learner releases it.
- The daily sum releases it in `platform/usage`, per the [Platform stage spec](platform.md#stale-reservations).
- A batch reservation is never stale. It stays open until its batch is collected, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision).

## Burst limit

- Over the burst limit, the function returns `resource-exhausted` with a retry time.
- The app waits until that time.

## Sync cost

- Sync recording per section follows [Cost recording](../adr/0008-claude-api-cost-guards.md#cost-recording) in ADR 0008.
- A section sent as a single call uses the two [cost guard](#cost-guard) transactions, so it costs the reads and writes of one interactive call.
- A batch uses the two transactions once for all its sections, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision).
- A run of single calls killed at the function timeout leaves at most one open reservation, which goes stale.
- An open batch holds one reservation until it is collected.

## Doc link

The Picker step is in [Link check](../adr/0009-google-doc-access.md#link-check) in ADR 0009.
The rules every link passes are in [Link invariants](../adr/0009-google-doc-access.md#link-invariants).

1. After the Picker step, the client sends the Doc id and the short-lived Picker access token to a callable function.
2. The function calls `permissions.list` with that token.
3. It applies the permission rules of the link invariants to the result.
4. It runs the `doc-sync` read check of the link invariants.
5. The transaction of the link invariants writes the entry at `docLinks/{sha256(docId)}`.

- An existing `docLinks` entry for another account rejects the link.
- The `writersCanShare` failure of ADR 0009 shows a message that asks the tutor to share the Doc with `doc-sync`.
- An admin unlink deletes the `docLinks` entry and the source. It releases the reservation of the source's batch, per the [Lesson pipeline stage spec](lesson-pipeline.md#cost-guard-port).

## Doc link fallback

The fallback of ADR 0009 applies when the Doc link proof shows that the check cannot work.

- The function writes a pending link, and the admin approves or rejects it.
- Until the admin panel exists in stage "Platform", the admin uses a `tools/` script for this.
- The script authenticates with `gcloud auth application-default login`.
