# Stage spec: Public launch

Status: Draft. It holds the mechanisms of stage "Public launch" in [roadmap.md](../roadmap.md#stage-11-public-launch).
The exit criteria are in the same section.

[ADR 0006](../adr/0006-auth-open-signup-and-admin.md) and [ADR 0008](../adr/0008-claude-api-cost-guards.md#registration-and-imports) hold open sign-up and its guards.
[ADR 0010](../adr/0010-app-check-and-consent.md) holds the reCAPTCHA cookie position. [ADR 0011](../adr/0011-privacy-and-data-rights.md) holds the processors, the retention, the data rights and the consent record.
This file holds the pages, the code, the operator steps and the tests behind them.
Current values are in [parameters.md](../parameters.md).

Placeholders: `<APP_DOMAIN>` is the app domain. `<project>` is the Google Cloud project id. `<authorized domain>` is the domain the OAuth Branding page lists for `<APP_DOMAIN>`.
`<controller name>` and `<contact email>` are the controller values of [Controller values](#controller-values). No real value enters git.

## Order of work

Each section below that has repository files ships in one PR.

1. Legal pages, Auth domain and Processor terms. These three have no blocker.
2. Consent record, after Legal pages.
3. Cookie check, after Legal pages and after #234.
4. Consent screen, after Legal pages and Auth domain are deployed.
5. Cost monitoring, after the Statistics tab of the Platform stage.
6. Open registration, after all sections above and after the milestones of the Platform and Cutover stages close.
7. Exit checks, last.

- #15 is the Cookie check issue. `/create-issues 11` edits its body to the operator review of [Cookie check](#cookie-check) and adds its blockers.
- #234 records the storage inventory that the Cookie check reads.
- The Order of work names no issue of the Platform stage.
- Auth domain, Processor terms, Consent screen, Cookie check and Cost monitoring hold operator steps only. Each step ends with a check and a record on its issue.
- Handoffs, Tests and Open checks hold no issue of their own. Each test ships with the section that holds its mechanism. Each open check goes to the issue its row names.

## Legal pages

The privacy policy and the terms are static HTML pages. A build step generates them from text files in the repository.
They load without the app bundle. The router is hash-based, so an in-app route would be a `/#/privacy` fragment URL.

| Text | `en` page | `pl` page |
|---|---|---|
| Privacy policy | `privacy/index.html` | `privacy/pl/index.html` |
| Terms | `terms/index.html` | `terms/pl/index.html` |

- The pages land in `app/dist`, which both Hosting targets serve. `firebase.json` has no rewrites.
- The text files live in `app/legal/`, one file per text and language.
- Each page shows its version, a link to the other language and a link to the app at `/`. The layout follows `DESIGN.md`.
- Each text states that the Polish version governs.
- The Legal pages PR adds the legal texts to the language exception of [Rules](../../AGENTS.md#rules).
- The Branding form gets the `en` URLs `https://<APP_DOMAIN>/privacy/` and `https://<APP_DOMAIN>/terms/`.

### Service worker

- The PWA config sets no `navigateFallbackDenylist`. So the Workbox navigation fallback could answer `/privacy/` with `index.html`.
- The PWA config of `app/vite.config.ts` adds `navigateFallbackDenylist: [/^\/privacy/, /^\/terms/]`.
- A build test checks that the generated service worker holds both patterns.

### Controller values

- The policy shows `<controller name>`, the operator's full name, and `<contact email>`, a data contact email.
- The text files hold placeholders for both. The build fills them from the repository variables `LEGAL_CONTROLLER_NAME` and `LEGAL_CONTACT_EMAIL`.
- Workflows `deploy` and `preview-build` pass both to the build. Either one empty fails the build, as an empty `FIREBASE_WEB_CONFIG` does today.
- Emulator builds fill fixed test values, so the gates need no variable.
- The Legal pages PR adds both variables to the variable table of the [Delivery stage spec](delivery.md#workload-identity-federation).
- A build test fails on any placeholder left in a page.

### Versions

- Each text carries a version, the date `YYYY-MM-DD` of its change.
- The `en` and `pl` file of one text carry the same version. The build fails when they differ.
- A consent key is never overwritten, per [Onboarding and consent](data.md#onboarding-and-consent). So two changes may not share a version.
- A second change on the same day waits for the next day.

### Policy content

The policy covers each item below. The Legal pages issue drafts the text, and the operator reviews it.

| Item | Source |
|---|---|
| Controller and contact: `<controller name>` and `<contact email>` | GDPR Art. 13, [Controller values](#controller-values) |
| Purposes and legal basis of each processing: account, training data, lesson generation, Doc sync, reminders, error reports, abuse protection, logs | GDPR Art. 13 |
| Processors and transfers outside the EU: Google and Anthropic, with the agreements of [Processor terms](#processor-terms) | [Processor agreements](../adr/0011-privacy-and-data-rights.md#processor-agreements) |
| Data locations | [Data locations and processors](../adr/0011-privacy-and-data-rights.md#data-locations-and-processors) |
| Retention per kind of data | [Retention](../adr/0011-privacy-and-data-rights.md#retention) |
| Rights, with the data export and account deletion of Profile | GDPR Art. 15 to 21, [Backups and export](../adr/0011-privacy-and-data-rights.md#backups-and-export), [Deletion](../adr/0011-privacy-and-data-rights.md#deletion) |
| Complaint to the supervisory authority, the UODO | GDPR Art. 13 |
| Whether data must be given, and what follows without them | GDPR Art. 13 |
| Whether the model answer checks and the level suggestion count as automated decisions, judged in the [Operator review](#operator-review) | GDPR Art. 13 |
| People named in the notes | GDPR Art. 14, [People named in the notes](../adr/0011-privacy-and-data-rights.md#people-named-in-the-notes) |
| Minimum age | [Project limits](../parameters.md#project-limits) |
| The `_GRECAPTCHA` cookie and reCAPTCHA | [ADR 0010](../adr/0010-app-check-and-consent.md#decision), #15 |
| Performance Monitoring consent on first launch | #473 |
| Google user data: the `drive.file` scope and the Picker, what the app reads, the share with `doc-sync` | [ADR 0009](../adr/0009-google-doc-access.md#decision) |
| Version and the governing language | [Versions](#versions) |

### Terms content

The terms follow Art. 8 of the e-services act as a content list.

| Item | Source |
|---|---|
| Kind and scope of the service | e-services act Art. 8 |
| Technical requirements | e-services act Art. 8 |
| Ban on unlawful content | e-services act Art. 8 |
| Conclusion and termination of the agreement, including account deletion | e-services act Art. 8 |
| Complaint procedure | e-services act Art. 8 |
| Minimum age | [Project limits](../parameters.md#project-limits) |
| Version and the governing language | [Versions](#versions) |

### Links and sign-in view

- App links go to the page in the UI language and open in a new tab.
- The sign-in view, onboarding, the consent dialog of [Consent record](#consent-record) and Profile link both texts.
- The sign-in view gains a short description of the service. Google rejects a homepage that is only a login page, per [Consent screen](#consent-screen).
- A mockup of the sign-in view goes to the owner before any view code. It shows the view after [Open registration](#open-registration), without the fixed notice.
- Both catalogs get the description and the link labels.

### Operator review

- The operator reviews the policy and the terms against the two content tables and the sources.
- The operator also judges which acts apply: the e-services act and the Polish language act.
- When the e-services act applies, the question of a postal address in the texts returns to the owner.
- The Legal pages issue records the review and the reviewed versions.

## Consent record

The record follows [Consent record](../adr/0011-privacy-and-data-rights.md#consent-record) in ADR 0011 and [Onboarding and consent](data.md#onboarding-and-consent) in the Data stage spec.

### Versions in the config

- `platformConfigSchema` gains `policyVersion` and `termsVersion`. Both are function fields.
- `tools/platform-config.ts` also writes both, read from the text files of [Legal pages](#legal-pages).
- The operator runs it after the release deploy that ships a changed text, once `https://<APP_DOMAIN>/privacy/` and `https://<APP_DOMAIN>/terms/` show the new versions.
- So a learner accepts only a text that is live.

### Consent callable

`recordConsent` takes `policyVersion` and `termsVersion`. It runs in the region of [ADR 0002](../adr/0002-firestore-location.md#decision).

- It refuses when `platform/config` lacks a version, or when a sent version differs from it.
- It refuses when `accounts/{uid}` does not exist. A record before the onboarding batch would break that batch's create.
- It refuses in `hardStop` and works in `maintenance`, per the Consent row of [Functions](../architecture.md#functions).
- In a transaction it writes `accounts/{uid}.consents.{policyVersion}_{termsVersion}` with `acceptedAt` set to the server time.
- An existing key stays. The call then succeeds without a write.
- Its timeout and instance limit go into [Project limits](../parameters.md#project-limits) with the PR.

### Onboarding

- Onboarding gains a second required checkbox. It accepts the terms and acknowledges the policy, with a link to each.
- Submit stays disabled until both checkboxes are checked. The age confirmation stays unstored.
- After the onboarding batch commits, the app calls `recordConsent` with the versions of `platform/config`.
- A failed or refused call leaves no record. The consent dialog then asks at the next start.
- With no versions in `platform/config`, the call is refused and no dialog shows. The operator writes the versions before registration opens.

### Consent dialog

- At each start the app compares `accounts/{uid}.consents` with the versions of `platform/config`.
- When both versions exist and their key is missing, a blocking dialog shows before Training.
- This covers a changed text, the two accounts from before this stage and a failed record after onboarding.
- The dialog shows both links, one checkbox and an accept button. Accept calls `recordConsent`.
- The dialog closes when the listener on `accounts/{uid}` shows the key.
- Accept needs a connection. Offline, the button stays disabled with a note.
- The dialog also offers sign-out, the data export and account deletion. These work without acceptance.
- A version change during a session applies at the next start.

## Auth domain

`authDomain` moves to `<APP_DOMAIN>`, so the Google sign-in shows the app domain. Brand verification of [Consent screen](#consent-screen) needs it.
Workflows `deploy` and `preview-build` both read the Firebase web config from the repository variable `FIREBASE_WEB_CONFIG`.

1. Open https://console.cloud.google.com/auth/branding?project=<project>. Click "Clients" in the left menu.
2. Click the web client that Firebase created. Under "Authorized redirect URIs", click "Add URI" and enter `https://<APP_DOMAIN>/__/auth/handler`. Click "Save".
3. Open https://console.firebase.google.com and select the project. Click "Authentication", then the "Settings" tab, then "Authorized domains". `<APP_DOMAIN>` is listed. If not, click "Add domain" and add it.
4. The owner runs `gh variable get FIREBASE_WEB_CONFIG` into a file outside the repository, sets `authDomain` to `<APP_DOMAIN>` in it and runs `gh variable set FIREBASE_WEB_CONFIG < <file>`. The owner deletes the file.
5. The next release deploy and the next preview build read the new value.

Check: `gh variable get FIREBASE_WEB_CONFIG | jq -r .authDomain` prints `<APP_DOMAIN>`. After the deploy, a sign-in on `https://<APP_DOMAIN>/` and on a preview channel works, per [Open checks](#open-checks).
Record: the Auth domain issue records the release version and both sign-ins.

## Cookie check

#15 holds the check. The operator judges it from the sources.

Input:
- The inventory table of #234 in [Storage inventory](app-mvp.md#storage-inventory).
- The policy draft of [Legal pages](#legal-pages).
- The reCAPTCHA FAQ of Google: `_GRECAPTCHA` is a necessary cookie, and Google acts only as processor since 2026-04-02.
- CNIL decision MED-2020-015, which held reCAPTCHA subject to consent while Google also analysed the data.
- The cookie guidance of the UODO.

Output: the operator's position on #15, recorded as a comment.

- A position that confirms [ADR 0010](../adr/0010-app-check-and-consent.md#the-recaptcha-cookie) closes #15.
- A position that fails it makes a consent design for App Check an owner question. ADR 0010 then changes per the [lifecycle of ADR 0001](../adr/0001-record-architecture-decisions.md#lifecycle).
- #473 owns the Performance Monitoring consent. #15 covers only `_GRECAPTCHA`.

## Processor terms

[Processor agreements](../adr/0011-privacy-and-data-rights.md#processor-agreements) in ADR 0011 makes this a stage task.

Google:

1. Open https://console.cloud.google.com/iam-admin/privacy?project=<project>.
2. Read the state of the Cloud Data Processing Addendum. The Cloud Terms incorporate it. Where the page offers a review, review it and accept.
3. Fill the contact fields the page offers, per [Open checks](#open-checks).
4. Open https://console.firebase.google.com, select the project and find where it shows the Firebase Data Processing and Security Terms. Firebase Hosting falls under them.

Anthropic:

5. Open https://www.anthropic.com/legal/commercial-terms. The Commercial Terms incorporate the DPA with SCC modules 2 and 3. Nothing is signed.
6. Note the DPA effective date and the URL of the subprocessor list that the DPA names.

Check: the Privacy & Security page shows the addendum as accepted.
Record: the Processor terms issue records the acceptance date, the Firebase terms finding, the DPA effective date and the subprocessor list URL.

## Consent screen

The consent screen moves to production with brand verification. The same screen serves Google sign-in and the Picker.
Verification is not mandatory with non-sensitive scopes only, and `drive.file` is non-sensitive. Without it, Google shows only the app domain, with no name.

Branding:

1. Open https://console.cloud.google.com/auth/branding?project=<project>.
2. Enter the app name `RepENtitor` and the user support email.
3. Under "App domain", enter `https://<APP_DOMAIN>/` as the home page, `https://<APP_DOMAIN>/privacy/` as the privacy policy and `https://<APP_DOMAIN>/terms/` as the terms of service.
4. Under "Authorized domains", check that `<authorized domain>` is listed. Click "Save".

Domain verification:

5. Open https://search.google.com/search-console. Click "Add property", choose "Domain" and enter `<authorized domain>`. Copy the TXT record value.
6. Open https://dash.cloudflare.com, select the domain and click "DNS", then "Records". Click "Add record", choose type `TXT`, name `@` and paste the value. Click "Save".
7. Back in Search Console, click "Verify".

Publish and verification:

8. Open the Branding page again and click "Audience" in the left menu. Under "Test users", remove the Stage 8 test learner.
9. Click "Publish app" and confirm.
10. Click "Verification Center" in the left menu and submit the brand verification. Google reviews it within the [review time](../parameters.md#vendor-limits).

Check: Audience shows "In production". The Verification Center shows the brand verified.
After the verification, the Stage 8 test learner signs in at `https://<APP_DOMAIN>/`, sees the app name on the consent screen and links a Doc. It is no longer a test user.
That account granted access before. When Google shows no consent screen, the operator first removes the app's access in that Google account's settings, as in [Open checks](#open-checks).
Record: the Consent screen issue records the three results and the date.

## Cost monitoring

The app computes the cost of each call from token usage and the prices. The console spend limit of [ADR 0008](../adr/0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) bounds any error of that accounting.
The console Cost page shows spend per day by workspace and model. It shows no cost per call.
The cost report API needs an organization and an Admin key, so neither check uses it.

### Day comparison

The exit check compares the cost of the test session's day.

1. Day D is the day of the test session. The comparison waits until day D ends on the console's day boundary.
2. A batch sent on day D may be collected on a later day. The app records its cost at collection, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision). Both sides then sum the days from D to the collection day.
3. No other key of the production workspace makes a model call on those days.
4. Open the Cost page of the Claude Console at https://platform.claude.com. Read the cost of the production workspace for those days.
5. Open the Statistics tab of the admin panel. Read the cost of the same days.
6. The two sums are equal within the [exit tolerance](../parameters.md#project-limits).

The Cost monitoring issue runs the comparison once on a day of the operator's own training, and records both sums.
The [Exit checks](#exit-checks) run it again for the fresh test account.

### Monthly check

- In the first days of each month, the operator reads the month cost of the month before on the console Cost page and in the Statistics tab.
- A difference above the [monthly tolerance](../parameters.md#project-limits) opens an issue.
- The check needs no Admin key.
- The first monthly check follows the first full month after the launch.

## Open registration

- The sign-in view loses the fixed notice `signIn.closed`.
- The refusal of `beforeUserCreated` keeps the key `signIn.closed`. The switch still closes on abuse or budget, per [ADR 0006](../adr/0006-auth-open-signup-and-admin.md#decision) and [ADR 0008](../adr/0008-claude-api-cost-guards.md#registration-and-imports).
- The key gets new texts:
  - `en`: "Sign-up is paused. Please try again later."
  - `pl`: "Rejestracja jest wstrzymana. Spróbuj ponownie później."
- [Sign-in and registration](app-mvp.md#sign-in-and-registration) in the App MVP stage spec describes the refusal as the fixed-notice message. The Open registration PR edits that line.
- `SignIn.test.tsx` loses the fixed notice case. `e2e/closed-registration.spec.ts` drops the visible-before-attempt step and keeps the refusal.
- The README already describes open sign-up.

Operator steps, after the deploy of the PR:
1. Run `node tools/platform-config.ts --project <project>`. `platform/config` then holds both versions of [Versions in the config](#versions-in-the-config).
2. Sign in at `https://<APP_DOMAIN>/` with the admin account, open the admin panel and set the registration switch to open.

Check: the switch shows open, and the audit log shows the change.
Record: the Open registration issue records the date.

## Handoffs

The Platform stage builds what this stage uses. The [Platform stage spec](platform.md) is a Draft with a section only for account deletion.

- The registration switch in the admin panel. [Open registration](#open-registration) opens it.
- [Account deletion](platform.md#account-deletion). The [Exit checks](#exit-checks) delete the Stage 8 test account with it. The consent dialog offers it.
- The Statistics tab shows the cost per day on the console's day boundary and the month cost, with at least the precision of the console Cost page. [Cost monitoring](#cost-monitoring) reads both.
- The main session adds these items to the Platform stage spec after this spec is approved.

## Tests

- Emulator tests of `recordConsent`: it writes the key with `acceptedAt`, keeps an existing key, refuses an unknown version, refuses without versions in `platform/config`, refuses without `accounts/{uid}`, refuses in `hardStop` and works in `maintenance`.
- The rule test that a learner cannot write `consents` exists, per the [Data stage spec](data.md#tests).
- A unit test of `platformConfigSchema` accepts both versions. A unit test of `tools/platform-config.ts` reads both from the text files.
- Component tests of onboarding: Submit stays disabled without the second checkbox, and both links point at the pages of the UI language.
- Component tests of the consent dialog: it shows when the key is missing, stays hidden with the key or without versions, offers sign-out, export and deletion, and disables accept offline.
- Component tests of the sign-in view: the description and both links show, the fixed notice does not, and the refusal shows the new text.
- Build tests: the four pages exist in `app/dist` with their version and no placeholder, the `en` and `pl` versions of a text match, a missing controller variable fails the deploy and preview builds, and the service worker holds the denylist.
- `e2e/closed-registration.spec.ts` and `newLearner` of `e2e/support.ts` check both onboarding checkboxes by label.

## Exit checks

Each [exit criterion](../roadmap.md#stage-11-public-launch) has one check. `close-stage` runs them.
They wait for the closed milestones of the Platform and Cutover stages, per [Releases](../roadmap.md#releases).

| Criterion | Check |
|---|---|
| A fresh test account signs up, links a synthetic Doc and finishes a session | The operator deletes the [Stage 8 test account](automation.md#test-account) through account deletion. The same Google account signs up again at `https://<APP_DOMAIN>/`, links the synthetic Doc and finishes a session. The Exit checks issue records the day |
| The consent screen is in production status | Audience shows "In production". The Consent screen issue records it |
| The operator has reviewed the policy and the terms | The Legal pages issue records the review and the reviewed versions |
| The operator has accepted the Google and Anthropic data processing terms | The Processor terms issue records the acceptance date and the DPA effective date |
| A test model call shows the same cost in the admin panel and the console | The [Day comparison](#day-comparison) of the test session's day passes. The Exit checks issue records both sums |

## Open checks

Each fact below is unconfirmed. The Check column names who runs it.

| Fact | Check | Fallback |
|---|---|---|
| Popup sign-in works with `authDomain` on `<APP_DOMAIN>` in production | The Auth domain issue, after the release deploy | An owner question |
| Popup sign-in works on a preview channel with that `authDomain` | The Auth domain issue, on the first preview after the change | An owner question |
| Brand verification accepts the authorized domains after the auth domain change | The Consent screen issue, step 10 | An owner question |
| A Google account that granted access before sees the consent screen again after its account is deleted | The Exit checks issue, at the sign-up of the fresh test account | The operator removes the app's access in the Google account settings before the sign-up |
| Where the Firebase console shows the Firebase Data Processing and Security Terms | The Processor terms issue, step 4 | The issue records the terms URL and the Cloud console acceptance |
| The Privacy & Security page has fields for a DPO and an EU representative | The Processor terms issue, step 3 | The fields stay empty. The policy names `<contact email>` |
| Whether "Publish app" checks the homepage, privacy and terms links, and whether Google asks for the homepage description without brand verification | The Consent screen issue, step 9 | None needed. The Consent screen runs after the Legal pages deploy |
| Which day boundary and precision the console Cost page uses | The operator reads the Cost page before the Platform stage spec designs the Statistics tab. The main session adds the result to that spec | An owner question |
| Which day the console books a batch | The Cost monitoring issue | None needed. The [Day comparison](#day-comparison) sums the days up to the collection day |
| Whether the e-services act applies to a free service | The Legal pages issue, in the [Operator review](#operator-review) | The address question returns to the owner |
| With the service worker installed, a navigation to `/privacy/` shows the policy | The Legal pages PR, on the review site | An owner question |
| Hosting answers `/privacy` with the page or a redirect to `/privacy/` | The Legal pages PR, on the review site | None needed. Every link and the Branding form use `/privacy/` |

## Sources

Read on 2026-12-01.

- https://support.google.com/cloud/answer/15549945 ("Publish app" moves the app to In production)
- https://support.google.com/cloud/answer/13463073 (verification is not mandatory with non-sensitive scopes only)
- https://support.google.com/cloud/answer/15549049 (without verification only the app domain shows, a homepage cannot be only a login page)
- https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification (privacy policy on the homepage domain, authorized domains verified in Search Console, manual review time)
- https://developers.google.com/workspace/drive/api/guides/api-specific-auth (`drive.file` is non-sensitive)
- https://firebase.google.com/docs/auth/web/google-signin (a Hosting custom domain as `authDomain`)
- https://firebase.google.com/docs/auth/web/redirect-best-practices (the redirect URI `https://<domain>/__/auth/handler`)
- https://cloud.google.com/terms (the Cloud Terms incorporate the Cloud Data Processing Addendum)
- https://support.google.com/cloud/answer/6329727 (the addendum in IAM & Admin, Privacy & Security)
- https://www.anthropic.com/legal/commercial-terms (the Commercial Terms incorporate the DPA)
- https://privacy.claude.com/en/articles/7996862 (the DPA needs no signature)
- https://platform.claude.com/docs/en/build-with-claude/usage-cost-api (the cost report API needs an organization and an Admin key, daily buckets only)
- https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api (the beta analytics API, minute buckets, refresh within about 4 hours)
- https://support.claude.com/en/articles/9534590 (the console Usage page by minute, the Cost page by day, workspace and model)
- https://docs.cloud.google.com/recaptcha/docs/faq (`_GRECAPTCHA` is a necessary cookie, Google acts only as processor since 2026-04-02)
- https://www.legifrance.gouv.fr/cnil/id/CNILTEXT000042125452/ (CNIL MED-2020-015 on reCAPTCHA and consent)
- https://api.sejm.gov.pl/eli/acts/DU/2021/672/text.html (Polish language act Art. 7 and 8, Polish documents in consumer dealings, the Polish version governs)
- https://eli.gov.pl/api/acts/DU/2024/1513/text.html (e-services act Art. 2 pkt 6 provider, Art. 5 ust. 2 address, Art. 8 terms content)
