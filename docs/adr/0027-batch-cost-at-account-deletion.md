# 0027. Batch cost at account deletion

## Status
Accepted

Date: 2026-12-29

## Context
This ADR supersedes, for an account deletion only, three parts of [ADR 0015](0015-batch-api-for-unattended-syncs.md#decision):
- the Decision sentence 'Deleting a source releases the reservation of its batch and records no cost, as a stale release does in ADR 0008.'
- the Consequence 'a deleted source whose batch has run records no cost for it.'
- the Decision sentence 'The first import pool still covers 2 first imports a day.', on a day with the deletion of an account with a first import batch.

The rest of ADR 0015 stays in force. An admin unlink of a source changes none of the three parts.

Facts as of 2026-12-29:
- A batch reserves the maximum cost of all its sections before it is submitted. The reservation settles when a sync run collects the batch.
- The pipeline sends no cancel call. A submitted batch runs until it ends at the vendor.
- An account deletion deletes the sources of the account and `usage/{uid}`. No later sync run collects a batch of that account, so no settle records its cost.
- A pending batch has no batch id yet. A batch may exist for it, per ADR 0015.
- A first import reserves about 3.46 USD and pays about 1.2 USD, per Reservation A of ADR 0015.
- The first import pool is 5 USD a day.

## Options

### Option 1: Keep the release with no cost
- Cost: none.
- Gain: one rule for an account deletion and an admin unlink.
- Loss: a deleted source whose batch has run records no cost for it. The console spend limit stays the backstop.

### Option 2: Book the reserved maximum
- Cost: one more settle in the Firestore cost guard.
- Gain: the limits of ADR 0008 count the batch. The pipeline needs no new vendor call.
- Loss: the booked amount is above the actual cost. The batch still runs at the vendor.

### Option 3: Cancel the batch at the vendor and book the reserved maximum
- Cost: the settle of option 2 and a cancel call, which the pipeline does not have.
- Gain: a request that is canceled before it is sent to the model is not billed.
- Loss: a cancel might not take effect at once. A canceled batch might hold results for the requests processed before it. The booked amount stays the reserved maximum.

## Decision
Use option 2.
An account deletion settles the reservation of each batch of the account at its reserved maximum.
The owner chose option 2 on 2026-12-29.
Option 1 keeps the cost of the batch outside every limit of ADR 0008.
Option 3 adds a vendor call and books the same amount.

- The rule covers the open or pending batch of every source of the account.
- The booked cost counts toward the global month cost. The cost of a first import batch also counts toward the first import pool of that day.
- Only a reservation that `platform/usage` still holds is booked. Any other is removed and records no cost. That covers a reservation of an admin and one already released by age.
- The age of the stored batch plays no part. The age rule acts through the reservation.
- An admin unlink of a source is unchanged. It releases the reservation and records no cost, per ADR 0015.
- [Account deletion](../specs/platform.md#account-deletion) of the Platform stage spec holds the mechanism.

## Consequences
- Positive: the limits of [ADR 0008](0008-claude-api-cost-guards.md#per-learner-and-global-limits) count the batch of a deleted account.
- Negative: the booked amount is above the actual cost. For a first import it is about 3.46 USD against about 1.2 USD.
- Negative: the difference also counts toward the learner share and the registration close.
- Negative: after the deletion of an account with a first import batch, the first import pool has about 1.54 USD left that day. No further first import fits that day.
- Negative: the batch still runs at the vendor until it ends.

## Sources
- https://platform.claude.com/docs/en/build-with-claude/batch-processing (the cancel call, the `canceled` result type)
