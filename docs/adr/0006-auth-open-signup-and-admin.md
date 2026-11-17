# 0006. Auth: open sign-up and an admin claim

## Status
Accepted

Date: 2026-11-05

## Context
The app is public and anyone may sign up.
One operator manages the platform.
The Doc link of [ADR 0009](0009-google-doc-access.md#link-invariants) depends on the email of the account.
Values are as of the `Date:` line, and current values are in [Prices](../parameters.md#prices) of the parameter table.

## Options

### Option 1: An allowlist with a `studentId` claim set by a script
- Cost: a manual step per learner.
- Gain: tight control of who joins.
- Loss: no self-service, which a public service needs.

### Option 2: Open sign-up with email and password or Google, plus an `admin` claim
- Cost: abuse controls, a password reset flow and email verification.
- Gain: sign-up with any email address.
- Loss: the Doc link of ADR 0009 still needs a Google account in the Picker.
  Auth emails need a sending domain.

### Option 3: Open sign-up with Google accounts only, plus an `admin` claim
- Cost: abuse controls, which ADR 0008 sets.
- Gain: self-service sign-up, a single privileged role, and no passwords, reset or email verification.
- Loss: a person without a Google account cannot sign up.

### Option 4: Full roles with invitations
- Cost: a role model and an invitation flow.
- Gain: fine-grained access.
- Loss: far more than one operator needs.

## Decision
Use option 3. Sign-up and sign-in use Google accounts only.
The Doc link needs a Google account whose email the tutor added.
Google sign-in also removes passwords, password reset and email verification.
Google verifies the account email, so model call functions need no `email_verified` check.
A blocking `beforeUserCreated` function rejects sign-ups when registration is closed.
The `admin` claim is set once by a script in `tools/`.
Admin actions go only through functions that check the `admin` claim.
An account's learning data lives under `learners/{uid}` and its settings under `accounts/{uid}`, keyed by the same uid.
Rules compare the path id with `request.auth.uid`, so they need no lookup read.
A separate content id with a link field is rejected, because every rule check would read the link.

## Consequences
- Positive: learners join without the operator.
- Positive: a closed switch stops sign-ups during abuse or budget pressure.
- Positive: the app sends no Auth emails, so it needs no email sending domain.
- Positive: Google sign-in is an Identity Platform tier 1 provider, free up to 50,000 monthly active users.
- Negative: a person without a Google account cannot use the service.
- Negative: blocking functions need Firebase Authentication with Identity Platform.

Sources: https://cloud.google.com/identity-platform/pricing
