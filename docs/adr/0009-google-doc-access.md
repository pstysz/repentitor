# 0009. Google Doc access

## Status
Accepted

Date: 2026-11-05

## Context
The scheduled sync reads each learner's Google Doc without the learner present.
The tutor creates the Doc and adds the learner by email as an editor.
The Doc is also editable by anyone with the link.
So the link is not a secret, and text typed into the Doc proves nothing.
A false claim blocks the real learner and spends the model budget on someone else's notes.
Values are as of the `Date:` line, and current values are in [Vendor limits](../parameters.md#vendor-limits) of the parameter table.

Vendor facts that shape the options:
- The `drive.file` scope covers files the user opens or shares with the app through the Google Picker.
- `drive.file` is a non-sensitive scope, so app verification is lighter.
- `permissions.list` accepts the `drive.file` scope.
- A permission has a `type` of `user`, `group`, `domain` or `anyone`, a `role` and, for users, an `emailAddress`.
- Link access is a permission of type `anyone`.
- The `permissions` field of a file is returned only if the caller can share the file.
- In My Drive a `writer` can share a file unless the file has `writersCanShare` set to `false`.
- `sharingUser` names the user who shared the file with the caller.
- A service account with no project roles reads a Doc shared with it as a viewer.
  A token with only the default `cloud-platform` scope gets HTTP 403. The `documents.readonly` scope works.
- An OAuth consent screen in testing status allows at most 100 test users.

## Options

### Option 1: Share with the `doc-sync` service account, link as a secret
- Cost: the learner shares the Doc once.
- Gain: no learner token and unattended sync.
- Loss: the link is not a secret, so anyone with it can claim the Doc first.

### Option 2: A verification code typed into the Doc
- Cost: an extra step for the learner.
- Gain: no Drive call and no OAuth flow for the learner.
- Loss: anyone with the link can edit the Doc and type the code.

### Option 3: `sharingUser` read by the service account
- Cost: one Drive call at link time.
- Gain: no OAuth flow for the learner.
- Loss: anyone with the link can share the Doc with the service account first, so the field may name them.

### Option 4: The permission list read by the service account
- Cost: one Drive call at link time.
- Gain: no OAuth flow for the learner.
- Loss: the list likely needs share rights, which a read-only service account lacks. Unverified. Granting share rights widens its access.

### Option 5: Admin approval for every link
- Cost: operator time for every sign-up.
- Gain: a human checks each link.
- Loss: the first lesson waits for the operator, and the work grows with sign-ups.

### Option 6: Stored learner OAuth tokens for the Docs API
- Cost: an OAuth flow and storage of refresh tokens.
- Gain: access to any Doc the learner can open, with no service account sharing.
- Loss: a stored refresh token is a long-lived credential to protect.
  Refresh tokens of an app in testing mode expire after 7 days.

### Option 7: A one-time Picker check plus service account sync
- Cost: two steps for the learner, a Picker integration and one callable function.
- Gain: link access alone does not pass. A claim needs a named permission for the claimant's email.
  The tutor sees that permission in the sharing settings. No learner token is stored.
- Loss: two steps at link time instead of one.

## Decision
Use Option 7.

### Sync access
Sync reads the Doc as the `doc-sync` service account. The learner shares the Doc with it.
The function that reads the Doc for a sync and the link function run as `doc-sync`.
Other functions run as a separate runtime service account and get no Doc access.
Sync relies on this explicit share, not on link access. It keeps working if the tutor turns link access off.
The minimum share is a named viewer share. General access can stay "Restricted".
Sync requests the `documents.readonly` scope explicitly.

### Link check
At link time the learner picks the Doc once in the Google Picker with the `drive.file` scope.
A callable function checks the permissions of the Doc with the short-lived Picker access token.
The [Claude integration stage spec](../specs/claude-integration.md#doc-link) holds the steps.

### Link invariants
- A link passes only with a permission of type `user` for the email of the signed-in Google account.
- That permission has the role `writer` or `owner`. Link access of type `anyone` never counts.
- A link passes only when `doc-sync` can read the Doc.
- The function discards the Picker token after the check. No learner token is stored.
- One Doc links to one account. A transaction writes the `docLinks` entry and the source document together.
- An existing source document without a Doc link keeps its section hashes when it takes the link.
  The cutover in [migration.md](../migration.md) relies on this.
- The admin can unlink a Doc, and the unlink writes an audit entry.

### Fallback
The Doc link proof of stage "Claude integration" may show that the check cannot work.
A link then waits for admin approval.
The [Claude integration stage spec](../specs/claude-integration.md#doc-link-fallback) holds the approval steps.

## Consequences
- Positive: no stored learner token, and sync runs unattended.
- Positive: `drive.file` grants access to the picked Doc only.
- Negative: the learner shares with the service account and also picks the Doc in the Picker.
- Negative: the link fails if the Google account email differs from the email the tutor added.
- Negative: a link holder who adds their own email as an editor passes the check.
  This is accepted, because the notes do not justify more friction.
  The check assumes the Doc lets editors share.
- Negative: with `writersCanShare` set to `false`, the link fails until the tutor shares the Doc with `doc-sync`.
- Follow-up: the Doc link proof of [the Claude integration stage](../roadmap.md#stage-7-claude-integration) verifies two items.
  1. A `drive.file` token lets the function read the permissions and tell a named editor from link access.
  2. The Google account email matches the email the tutor added.
- Follow-up: this record becomes Accepted after [the Claude integration stage](../roadmap.md#stage-7-claude-integration) proves both items.

## Sources
- Drive scopes: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Google Picker: https://developers.google.com/workspace/drive/picker/guides/overview
- `permissions.list`: https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list
- Permission resource: https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions
- File resource, `permissions`, `sharingUser` and `writersCanShare`: https://developers.google.com/workspace/drive/api/reference/rest/v3/files
- Sharing roles and `writersCanShare`: https://developers.google.com/workspace/drive/api/guides/manage-sharing
- Refresh token expiry in testing mode: https://developers.google.com/identity/protocols/oauth2#expiration
- Test user cap in testing status: https://support.google.com/cloud/answer/15549945

## Amendments

- 2026-12-08: [ADR 0023](0023-several-sources-per-account.md) lets an account link several Docs. The [Link invariants](#link-invariants) stay. Each link passes them on its own.
- 2026-12-09: [ADR 0024](0024-learner-grant-for-doc-reads.md) supersedes [Sync access](#sync-access), the link invariant that `doc-sync` can read the Doc, the sentences 'No learner token is stored.' and 'The check assumes the Doc lets editors share.' and the Consequences on the share with `doc-sync` and `writersCanShare`. The owner rejected the share on 2026-12-09 in #413. The Link check and the other Link invariants stay.
- 2026-12-09: the Doc link proof ran on the review site after release 0.8.0, which carries the link check of #840. The operator account owns the three test Docs. A second account in the operator's domain is the learner. Case 4 used the operator's real notes Doc. The operator account was the learner for that case. The four cases of the [stage spec](../specs/claude-integration.md#doc-link-proof) all passed.
  - Case 1, a named editor: the link passed with the message "Doc linked."
  - Case 2, link access only: the link failed with the `notEditor` refusal.
  - Case 3, a Doc whose editors cannot share: the link passed.
  - Case 4, the operator's own notes Doc: the link passed.
  - Follow-up item 1 holds. A `drive.file` token reads the permissions and tells a named editor from link access.
  - Follow-up item 2 holds. The Google account email matches the email the tutor added.
- 2026-12-16: the import of 2026-12-10 wrote no source. A one-time link day seed writes the unlinked source, per the [Cutover stage spec](../specs/cutover.md#source-seed). The link invariant that keeps section hashes stays, and the cutover still relies on it.
- 2026-12-28: the seed of the 2026-12-16 amendment never ran, because the Doc was linked first. The resync of the [Cutover stage spec](../specs/cutover.md#source-seed) replaced it and ran on 2026-12-28. The link invariant that keeps section hashes stays.
