# 0025. Consent to the Firebase heartbeat database

## Status
Accepted

Date: 2026-12-09

## Context
This ADR supersedes two sentences of the [Decision](0010-app-check-and-consent.md#decision) of ADR 0010:
- 'Treat the Firebase heartbeat database as strictly necessary SDK storage.'
- 'Show no consent banner.'

The rest of ADR 0010 stays in force. That covers the `_GRECAPTCHA` cookie as strictly necessary storage and the Performance Monitoring opt-in.

The operator ruled on 2026-12-07 in #15 that the heartbeat database fails the strictly necessary test and needs consent.
The operator chose a banner before Firebase starts, and a refusal means the app does not start.
The question to the operator noted that the EDPB treats consent as not freely given when a service is refused without it.

Facts of the SDK, at `firebase` 13.4.0 and `@firebase/app` 0.16.7:
- The SDK writes `firebase-heartbeat-database` in IndexedDB at the first lookup of any Firebase product.
- It holds the dates of SDK use and the SDK version string. It holds no identifier.
- The SDK sends it as a header with Firebase requests.
- No SDK option turns the write off.
- `initializeApp` alone opens no database. A product lookup does.

## Options

### Option 1: A banner before Firebase starts
- Cost: a gate in front of the app, a stored answer per device and a way to withdraw.
- Gain: no Firebase product starts before consent, so the write has a lawful basis.
- Loss: friction on the first launch. The app does not run after a refusal.

### Option 2: Keep the database as strictly necessary
- Cost: none.
- Gain: no consent step.
- Loss: the operator ruled in #15 that it fails the test.

### Option 3: Patch or fork the SDK to skip the write
- Cost: a patched or forked SDK to maintain across releases.
- Gain: the app runs with no consent and no write.
- Loss: no SDK option supports it, and a patch breaks on each SDK upgrade.

### Option 4: Delete the database after each start
- Cost: a cleanup step at every start and every exit.
- Gain: the data does not stay on the device.
- Loss: the write still happens before any consent.

## Decision
Use option 1.
Option 2 failed #15, option 3 has no supported hook and option 4 writes before consent.

- The app shows a banner on a launch with no stored accept. No Firebase product starts before the learner accepts.
- A refusal starts nothing and the app stays closed. The refusal state offers a way back to the choice.
- The answer is kept on the device. Only an accept is stored.
- Withdrawal deletes the database and returns to the banner.
- `_GRECAPTCHA` stays strictly necessary, per ADR 0010.
- #473 adds its Performance Monitoring answer to the same banner.

The mechanism is in [Heartbeat consent](../specs/public-launch.md#heartbeat-consent).

## Consequences
- Positive: no Firebase call and no heartbeat write happen before consent.
- Positive: withdrawal is as easy as giving consent, and a signed-out device can withdraw.
- Negative: the first launch has a step before sign-in.
- Negative: a learner who refuses cannot use the app. The EDPB reads consent as not freely given when a service is refused without it. The operator accepted this risk in #15.
- Negative: other tabs reload at a withdrawal, so their Firebase connection closes and the delete can finish.
- Follow-up: the policy in both languages names the database, the consent and the withdrawal.
- Follow-up: the [Measured inventory](../specs/app-mvp.md#measured-inventory) holds the consent key.

## Sources
- Issue #15, the operator ruling of 2026-12-07.
- ePrivacy Directive, Article 5(3): https://eur-lex.europa.eu/eli/dir/2002/58/oj
- EDPB Guidelines 05/2020 on consent, freely given: https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-052020-consent-under-regulation-2016679_en
- Data that Firebase services process: https://firebase.google.com/support/privacy
