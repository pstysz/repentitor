# 0018. Observability

## Status
Accepted

Date: 2026-11-04

## Context
A public service needs errors, performance and cost to be visible.
Learner privacy limits what may be logged and which vendors may see data.

## Options

### Option 1: Google Cloud tools with own counters
- Cost: some setup in Cloud Logging, Error Reporting and Monitoring.
- Gain: no extra data processor and no cookie banner.
- Loss: fewer features than a dedicated vendor.

### Option 2: Sentry
- Cost: an integration.
- Gain: rich error tooling.
- Loss: a second data processor.

### Option 3: Google Analytics
- Cost: an integration.
- Gain: usage analytics.
- Loss: it needs a cookie banner in the EU.

## Decision
Use structured JSON logs in Cloud Logging with ids only.
Logs go to an EU log bucket (see ADR 0019).
Use Google Error Reporting for server and client.
Send client errors to an endpoint behind App Check and a rate limit.
Write one log line per model call with model, tokens, duration, cost and schema result.
Use Firebase Performance Monitoring.
Send email alerts from Cloud Monitoring and run an uptime check.
Show a Health tab and keep own telemetry counters without cookies.

## Consequences
- Positive: no second processor and no cookie banner.
- Positive: each model call is traceable to a cost.
- Negative: fewer analysis features than a dedicated vendor.
- Negative: Performance Monitoring may need a consent banner, and this is still open.
