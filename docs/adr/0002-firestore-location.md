# 0002. Firestore location

## Status
Accepted

Date: 2026-11-04

## Context
The Firestore location is set at database creation and cannot change.
Users and the operator are in the EU.
The service targets best-effort availability.

## Options

### Option 1: `europe-central2` single region
- Cost: lower price than a multi-region.
- Gain: data stays in the EU and functions can run in the same region.
- Loss: lower availability than a multi-region.

### Option 2: `eur3` EU multi-region
- Cost: higher price.
- Gain: higher availability across regions.
- Loss: the extra availability is not needed for best-effort service.

### Option 3: a US region
- Cost: comparable to a single EU region.
- Gain: none that matters for EU users.
- Loss: data leaves the EU, which conflicts with the privacy policy.

## Decision
Use `europe-central2` for Firestore.
Run Cloud Functions in the same region to keep latency and egress low.

## Consequences
- Positive: data stays in the EU, which the privacy policy states.
- Positive: functions and database share a region.
- Negative: moving later means a new database and a migration.
- Negative: a regional outage takes the service down.
