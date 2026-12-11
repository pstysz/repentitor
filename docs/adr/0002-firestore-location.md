# 0002. Database and functions location

## Status
Accepted

Date: 2026-11-05

## Context
Learners come from across Europe. The operator is in Poland.
Firestore data must stay in the EU, which the privacy policy states.
A database location is set at creation and cannot change.
The service targets best-effort availability.
Prices below are list prices in USD, fetched 2026-11-05.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices) and [Vendor limits](../parameters.md#vendor-limits) of the parameter table.

### Latency
Latency comes from WonderNetwork city-to-city pings, a third-party source.
Each value is the median of 336 hourly averages over 14 days.
Each region is represented by its nearest WonderNetwork city, which adds an estimated 1 to 3 ms.
Eleven learner cities were measured: Lisbon, Madrid, Paris, London, Amsterdam, Berlin, Milan, Stockholm, Warsaw, Bucharest and Athens.
The weighted mean gives Warsaw 30% of learners and each other city 7%.
For `eur3`, reads use the nearer read-write region and writes add an estimated 5 ms.

| Candidate | Median ms | Weighted mean ms | Worst ms (city) |
|---|---|---|---|
| `europe-central2` Warsaw | 29.3 | 27.3 | 62.5 (Lisbon) |
| `europe-west1` Belgium | 24.7 | 25.2 | 46.1 (Athens) |
| `europe-west3` Frankfurt | 24.7 | 25.2 | 47.8 (Lisbon) |
| `europe-west4` Netherlands | 22.3 | 23.8 | 51.8 (Athens) |
| `europe-north1` Finland | 44.7 | 45.2 | 79.6 (Athens) |
| `eur3` reads (estimate) | 22.3 | 23.4 | 46.1 (Athens) |
| `eur3` writes (estimate) | 27.3 | 28.4 | 51.1 (Athens) |

### Function prices
Cloud Functions 2nd gen bill at Cloud Run prices.
Tier 1 costs 0.000024 USD per vCPU-second and 0.0000025 USD per GiB-second.
Tier 2 costs 0.0000336 USD and 0.0000035 USD, which is 40% more.
The free tier is a monthly credit at Tier 1 prices. In Tier 2 it buys about 29% fewer seconds.

The [bounds of ADR 0007](0007-data-model.md#bounds) hold the expected load and its Firestore cost.
At larger scale, function compute is the largest price difference between the regions.

### Firestore free quota and SLA
Firestore Standard edition has a free quota, listed in ADR 0007.
Only one database per project gets it.
The first database created in a project gets the quota, whatever its id.
If that database is deleted, the next database created gets it.
The `freeTier` field of the database resource shows which database holds the quota.

The Firestore SLA is at least 99.99% for a regional database and 99.999% for a multi-region.

## Options

### Option 1: `europe-central2` Warsaw
- Cost: Tier 2 functions and higher Firestore prices.
- Gain: the lowest latency for learners in Poland.
- Loss: 62.5 ms to Lisbon, and a worse median than the western regions for a Europe-wide audience.

### Option 2: `europe-west1` Belgium
- Cost: Tier 1 functions.
- Gain: a worst case of 46.1 ms.
- Loss: a median 2.4 ms above `europe-west4`.

### Option 3: `europe-west3` Frankfurt
- Cost: Tier 2 functions.
- Gain: latency close to `europe-west1`.
- Loss: function prices 40% above Tier 1, for no latency gain.

### Option 4: `europe-west4` Netherlands
- Cost: Tier 1 functions.
- Gain: the best median and weighted mean of the single regions.
- Loss: a single-region SLA, and about 20 ms more than Warsaw for learners in Poland.

### Option 5: `europe-north1` Finland
- Cost: Tier 1 functions, the same price as `europe-west1`.
- Gain: the lowest latency for learners in the Nordics.
- Loss: about 20 ms behind on every average. Cloud Scheduler is not offered there, and scheduled functions need it.

### Option 6: `eur3` multi-region
- Cost: operations cost about 1.8 times the single regions.
- Gain: a 99.999% SLA and read latency equal to `europe-west4`.
- Loss: about 5 ms more per write. Functions run outside the database in `europe-west1`. The extra availability exceeds a best-effort target.

## Decision
Use the Firestore `(default)` database, Standard edition, in `europe-west4`.
Run Cloud Functions 2nd gen in `europe-west4` too.
It has the best median latency across the measured cities and the Tier 1 function price.
Cloud Scheduler, point-in-time recovery and backups are offered in the same region.
The `(default)` id lets the SDKs, security rules and the emulator work without a database name.
It is also the database that holds the free quota.
The `(default)` database exists in `europe-west4`, Standard edition, and its `freeTier` field is `true`.

## Consequences
- Positive: functions and database share a region, so triggers and calls cross no region boundary.
- Positive: the region has the Tier 1 price. The [bounds of ADR 0007](0007-data-model.md#bounds) show where the load leaves the free quota.
- Negative: a regional outage takes the service down.
- Negative: learners in Poland see about 20 ms more per round trip than with Warsaw.
- Negative: moving later means a new database and a data migration.
- Negative: `europe-west4` offers Cloud Functions 2nd gen only. 1st gen functions are not an option.

## Sources
- Firestore locations: https://cloud.google.com/firestore/docs/locations
- Firestore pricing and free quota: https://cloud.google.com/firestore/pricing
- Free quota for one database per project: https://firebase.google.com/docs/firestore/pricing
- `freeTier` field: https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases
- Firestore editions: https://cloud.google.com/firestore/docs/editions-overview
- Firestore SLA: https://cloud.google.com/firestore/sla
- Cloud Run pricing tiers and free tier: https://cloud.google.com/run/pricing
- Functions locations: https://firebase.google.com/docs/functions/locations
- Cloud Scheduler locations: https://cloud.google.com/scheduler/docs/locations
- Firestore backups: https://cloud.google.com/firestore/docs/backups
- City-to-city latency, third party: https://wondernetwork.com/pings

## Amendments

- 2026-12-11: [ADR 0026](0026-task-queue-region.md) supersedes the sentence 'Run Cloud Functions 2nd gen in `europe-west4` too.' of [Decision](#decision) for task queue functions. They run in `europe-west1`, because Cloud Tasks has no `europe-west4` location. The Consequence that functions and database share a region no longer holds for them. Every other function stays in `europe-west4`.
