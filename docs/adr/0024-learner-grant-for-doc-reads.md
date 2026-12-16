# 0024. Learner grant for Doc reads

## Status
Proposed

Date: 2026-12-09

## Context
This ADR supersedes these parts of [ADR 0009](0009-google-doc-access.md):
- [Sync access](0009-google-doc-access.md#sync-access)
- the link invariant 'A link passes only when `doc-sync` can read the Doc.'
- the sentence 'No learner token is stored.'
- the sentence 'The check assumes the Doc lets editors share.'
- the Consequences on the stored token, the share with the service account and `writersCanShare`

The rest of ADR 0009 stays in force. That covers the Link check, the other Link invariants and the Fallback.

The owner decided on 2026-12-09, in #413, that no step may ask for a share with `doc-sync`:
- The learner gives the tutor an email. The tutor adds that email to the Doc as an editor.
- The learner adds the Doc in the app. Lessons are generated from it.
- No other account is added to the Doc. No message asks for a second share.

Vendor facts, fetched on 2026-12-09:
- `documents.get` accepts the `drive.file` scope. `drive.file` is non-sensitive.
- An external app in testing status gets refresh tokens that expire in 7 days. Only a request for the name, email and profile scopes is exempt.
- A refresh token also stops working when the user revokes access or leaves it unused for six months.
- A Google account can hold 100 refresh tokens per OAuth client. A new token past the limit invalidates the oldest without warning.
- In the code model the backend exchanges an authorization code for an access token and a refresh token. It stores the refresh token securely.
- `setAppId` of the Picker is required for `drive.file`.

Assumption: a `drive.file` grant from a Picker pick also covers a refresh token that the same OAuth client gets in the code flow. The follow-up issue verifies it.

## Options

### Option 1: Share with `doc-sync`, the current Sync access
- Cost: one share for the learner or the tutor.
- Gain: no learner token and unattended sync.
- Loss: the owner rejected the share step.

### Option 2: A short-lived token from the open app for each sync
- Cost: the app must be open at every sync.
- Gain: no stored token.
- Loss: no unattended sync. That breaks the scheduled check of [ADR 0015](0015-batch-api-for-unattended-syncs.md).

### Option 3: A stored grant, the refresh token in a Firestore document that only functions write
- Cost: a code exchange and a grant document.
- Gain: unattended sync with no share.
- Loss: the runtime service account holds `roles/datastore.user`. Server client libraries bypass Security Rules. So that account can read the token, and ADR 0009 gives it no Doc access.

### Option 4: A stored grant, the refresh token encrypted with a Cloud KMS key that only `doc-sync` uses
- Cost: a KMS key, its IAM bindings and the grant document with the ciphertext.
- Gain: unattended sync with no share. The runtime account reads only ciphertext. The separation of ADR 0009 holds.
- Loss: one more Google Cloud service. Cloud KMS bills per key version and per operation. The pricing page gave no figure on 2026-12-09.

### Option 5: A stored grant, one Secret Manager secret per grant
- Cost: one secret per account.
- Gain: the same separation as Option 4.
- Loss: `doc-sync` needs the permission to create secrets. Access to only the grant secrets needs an IAM condition on the secret name. Secret Manager bills per secret version.

## Decision
Use option 4.
It keeps the runtime account without access to the grant. It needs one key and no per-account IAM condition.

### Sync access
- Sync reads the Doc with an access token from the learner's stored `drive.file` grant.
- No account other than the learner's is added to the Doc.
- No step asks the learner or the tutor to share the Doc.
- The link function checks the Doc as before. It no longer needs a read by `doc-sync`.

### Grant storage
- An account has one grant.
- The refresh token is stored only as ciphertext of the KMS key.
- Clients never read or write the grant.
- A new grant replaces the old one.

### Service accounts
- `doc-sync` is the only account with the key rights and the OAuth client secret.
- `syncSource` and `linkDoc` run as `doc-sync`.
- The runtime account gets no grant access.
- `doc-sync` holds no Doc share.

### Lost grant
- A grant that Google refuses stops the sync of every source of the account.
- Each run of such a source records a `readError`.
- The stored grant is deleted.
- The sources and their lessons stay.
- The Sync view asks the learner to link a Doc again, which stores a new grant.
- One new grant restores every source of the account. This rests on the assumption above. If it fails, the learner links each Doc again.
- Account deletion deletes the grant.

### Bounds
As of 2026-12-09:
- In testing status the grant expires after 7 days. A test learner links a Doc again within 7 days. #662 moves the consent screen to production and ends this.
- A Google account holds at most 100 refresh tokens per OAuth client.
- A grant unused for six months expires.
- Option 4 adds the KMS cost of one key and its operations. The figures are in [Prices](../parameters.md#prices).

## Consequences
- Positive: no share step.
- Positive: the Doc stays shared only with the tutor's named people.
- Negative: a stored long-lived credential.
- Negative: a weekly re-link in testing status.
- Negative: sync stops when the learner revokes access.
- Follow-up: #839 builds the grant.
- Follow-up: this record becomes Accepted when the [Automation stage](../roadmap.md#stage-8-automation) meets its exit criteria.

## Sources
- `documents.get`: https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get
- Refresh token expiry and limits: https://developers.google.com/identity/protocols/oauth2#expiration
- Code model: https://developers.google.com/identity/oauth2/web/guides/use-code-model
- Drive scopes: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Picker `setAppId`: https://developers.google.com/workspace/drive/picker/reference/picker.pickerbuilder.setappid
- Firestore access through IAM: https://firebase.google.com/docs/firestore/security/get-started
- Secret Manager access control: https://docs.cloud.google.com/secret-manager/docs/access-control

## Amendments

- 2026-12-16: the operator ran the [Doc grant proof](../specs/automation.md#doc-grant-proof) on the review site. All 4 cases passed. The times of the first link and of the later link were not recorded.
  - A first link stored a grant.
  - A link more than one hour later passed with a refreshed access token.
  - A Picker opened with the exchanged token listed and picked the Doc.
  - A link after the removal of the app's access stored a new grant.
  - The assumption of [Context](#context) holds for the proof Doc. A grant stored from the code flow read a Doc picked in the Picker.
- 2026-12-16: the 401 of the scheduled Doc reads of 2026-12-11 at 12:00 UTC. All 3 reads logged `syncDocFailed` with `readError` and status 401.
  - `readDoc` returns status 401 by itself, with no Docs API call, when `grantToken` gives `none` or `refused`. See `functions/src/grant/read-doc.ts` and `functions/src/grant/grant.ts`.
  - A 401 can also come from the Docs API, because `readDoc` passes on any status of that call.
  - The cause is not verified. It is one of three: no grant document existed for the learner, Google refused the stored grant, or the Docs API answered 401. Only the refused grant is the case of [Lost grant](#lost-grant).
  - #975 records that no grant existed at the `readError` failures of 2026-12-12 at 00:00 UTC. That fits a grant that never existed. It also fits a grant that Google refused on 2026-12-11 and `grantToken` then deleted.
  - Missing evidence: the state of the grant document on 2026-12-11. The log line does not tell `none`, `refused` and a Docs API 401 apart.
