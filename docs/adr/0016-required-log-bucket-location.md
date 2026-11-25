# 0016. Location of the _Required log bucket

## Status
Accepted

Date: 2026-11-25

## Context
This ADR supersedes the log location of [Data locations and processors](0011-privacy-and-data-rights.md#data-locations-and-processors) in ADR 0011.
It also supersedes the `_Required` lines of [Retention](0011-privacy-and-data-rights.md#retention) in ADR 0011.
The rest of ADR 0011 stays in force.
Values are as of the `Date:` line, and current values are in [Vendor limits](../parameters.md#vendor-limits) of the parameter table.

ADR 0011 sends logs to a Cloud Logging bucket in an EU region.
It left unverified whether Identity Platform writes learner events to the `_Required` bucket.

Log buckets of the project:
- The project log bucket `default-eu` is in `europe-west4`. The `_Default` sink routes to it, per the [Delivery stage spec](../specs/delivery.md#log-bucket).
- The `_Required` bucket is in the `global` location.
- Its location, its 400-day retention and its content cannot change.
- Its sink cannot be changed or excluded.
- A default storage location for new buckets needs a Google Cloud organization. The project has none.

Measurement of 2026-11-25:
- `gcloud logging read "" --bucket=_Required --location=global --view=_AllLogs --freshness=30d` read 30 days of `_Required`.
- It returned 192 entries from 2026-11-05 to 2026-11-25.
- The only log names are `cloudaudit.googleapis.com/activity` and `cloudaudit.googleapis.com/system_event`.
- The Identity Platform entries are only project configuration methods of `google.cloud.identitytoolkit.admin.v2.ProjectConfigService`: `UpdateConfig`, `EnableIdentityPlatform`, `CreateConfig` and `CreateDefaultSupportedIdpConfig`.
- No entry records a sign-in, a sign-up, an account update or an account deletion.
- The operator's account was created in production between 2026-11-24 and 2026-11-25. Its `admin` claim was set. Neither left an entry.
- The principals are the operator's Google account, the CI deploy service account and Google service agents.
- Entries carry the caller IP addresses of these principals.
- No entry holds a learner uid or a learner email.
- Data Access audit logs are off. The project IAM policy has no `auditConfigs`.

Identity Platform audit logging, per its documentation:
- `SignUp` writes an Admin Activity audit log, so it would land in `_Required`.
- `SignInWithIdp` writes no audit log.
- `SetAccountInfo`, `DeleteAccount`, `BatchDeleteAccounts` and `UploadAccount` write Data Access audit logs.
- Data Access audit logs are off by default. When on, they are stored through the `_Default` sink.

## Options

### Option 1: Keep `_Required` in `global` within measured bounds
- Cost: an invariant on account creation and a recorded bound.
- Gain: no new infrastructure.
- Loss: operator audit data stays outside the EU for 400 days.

### Option 2: A Google Cloud organization with a default storage location
- Cost: a Cloud Identity or Workspace domain and an organization to run.
- Cost: an existing bucket cannot move. A new project and a migration of every resource are needed.
- Gain: new `_Required` buckets would be in the EU.
- Loss: large one-time work for operator data only.

## Decision
Use option 1.
The measurement found no learner data in `_Required`.
Google sign-in writes no audit log there.
Option 2 moves only operator audit data into the EU.
Its organization, new project and full migration outweigh that gain.

### Invariants
- Accounts are created only through Google sign-in, per [ADR 0006](0006-auth-open-signup-and-admin.md#decision).
- No production path calls `SignUp`.
- Application, function and Data Access logs reach `default-eu` through the `_Default` sink.
- Enabling Data Access audit logs keeps that route.

### Bounds
- `_Required` keeps Admin Activity and System Event audit logs in `global` for 400 days.
- They hold the email of the operator's Google account and caller IP addresses, as the author of configuration changes.
- They hold no learner identifier.

## Consequences
- Positive: the open question of ADR 0011 on Identity Platform events is closed by measurement.
- Positive: no organization, no new project and no migration.
- Negative: operator audit data leaves the EU and stays for 400 days.
- Negative: a new sign-in provider that calls `SignUp` would put learner emails in `_Required` for 400 days. It needs a new ADR.

## Sources
- https://docs.cloud.google.com/identity-platform/docs/audit-logging (audit log type per method, sign-in methods produce no audit log)
- https://docs.cloud.google.com/logging/docs/store-log-entries (the `_Required` bucket content, 400-day retention, fixed location)
- https://docs.cloud.google.com/logging/docs/routing/overview (the `_Required` sink cannot be changed)
- https://docs.cloud.google.com/logging/docs/audit/configure-data-access (Data Access logs off by default, stored in `_Default`)
