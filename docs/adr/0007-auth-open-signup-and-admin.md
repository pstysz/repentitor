# 0007. Auth: open sign-up and an admin claim

## Status
Accepted

Date: 2026-11-04

## Context
The app is public and anyone may sign up.
One operator manages the platform.
This ADR supersedes the earlier allowlist decision.

## Options

### Option 1: An allowlist with a `studentId` claim set by a script
- Cost: a manual step per learner.
- Gain: tight control of who joins.
- Loss: no self-service, which a public service needs.

### Option 2: Open sign-up with email and password or Google, plus an `admin` claim
- Cost: abuse controls, which ADR 0012 sets.
- Gain: self-service sign-up and a single privileged role.
- Loss: open registration invites abuse.

### Option 3: Full roles with invitations
- Cost: a role model and an invitation flow.
- Gain: fine-grained access.
- Loss: far more than one operator needs.

## Decision
Use open sign-up with email and password or Google.
Email accounts verify the address before model features unlock.
A blocking `beforeUserCreated` function rejects sign-ups when registration is closed.
The `admin` claim is set once by a script in `tools/`.
An account's learning data lives under `students/{uid}` and its settings under `users/{uid}`, keyed by the same uid.
Rules compare the path id with `request.auth.uid`, so they need no lookup read.
A separate content id with a link field is rejected, because every rule check would read the link.

## Consequences
- Positive: learners join without the operator.
- Positive: a closed switch stops sign-ups during abuse or budget pressure.
- Negative: blocking functions need Firebase Authentication with Identity Platform.
- Positive: Identity Platform tier 1 providers, email and social, are free up to 50,000 monthly active users.

Sources: https://cloud.google.com/identity-platform/pricing
