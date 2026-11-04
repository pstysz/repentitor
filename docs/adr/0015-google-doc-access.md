# 0015. Google Doc access

## Status
Accepted

Date: 2026-11-04

## Context
The scheduled sync must read each learner's Google Doc without the learner present.
The service needs a way to link a Doc to an account.

## Options

### Option 1: Share the Doc with the runtime service account
- Cost: the learner shares once.
- Gain: no user tokens to store and sync runs unattended.
- Loss: the Doc link acts as a secret.

### Option 2: A verification code in the Doc and an email match
- Cost: an extra step and a check.
- Gain: proof that the learner owns the Doc.
- Loss: more friction. The operator accepts the link as a secret, so this is rejected.

### Option 3: Google Picker with the `drive.file` scope
- Cost: an OAuth flow and token storage.
- Gain: access chosen through a Google dialog.
- Loss: scheduled sync would need stored user refresh tokens. It is rejected for now.

### Option 4: User OAuth for the Docs API
- Cost: an OAuth flow and token storage.
- Gain: access to any Doc the learner can open.
- Loss: scheduled sync needs stored user refresh tokens, and tokens of an app in testing mode expire after 7 days. It is rejected.

## Decision
The learner shares the Doc with the runtime service account.
One Doc links to one account.

## Consequences
- Positive: simple setup and no stored user tokens.
- Negative: anyone who knows a Doc link could try to claim it, so a Doc links to one account only.
- Negative: the learner must keep sharing enabled.
