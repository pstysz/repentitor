# Stage spec: Public launch

Status: Approved by the owner on 2026-12-02. It holds the mechanisms of stage "Public launch" in [roadmap.md](../roadmap.md#stage-11-public-launch).
The exit criteria are in the same section.

[ADR 0006](../adr/0006-auth-open-signup-and-admin.md) and [ADR 0008](../adr/0008-claude-api-cost-guards.md#registration-and-imports) hold open sign-up and its guards.
[ADR 0010](../adr/0010-app-check-and-consent.md) holds the reCAPTCHA cookie position. [ADR 0025](../adr/0025-heartbeat-database-consent.md) holds the consent to the Firebase heartbeat database. [ADR 0011](../adr/0011-privacy-and-data-rights.md) holds the processors, the retention, the data rights and the consent record.
This file holds the pages, the code, the operator steps and the tests behind them.
Current values are in [parameters.md](../parameters.md).

Placeholders: `<APP_DOMAIN>` is the app domain. `<project>` is the Google Cloud project id. `<authorized domain>` is the domain the OAuth Branding page lists for `<APP_DOMAIN>`.
`<controller name>` and `<contact email>` are the controller values of [Controller values](#controller-values). No real value enters git.

## Order of work

Each section below that has repository files ships in one PR.

1. Legal pages, Auth domain and Processor terms. These three wait for no other section of this stage.
2. Consent record, after Legal pages.
3. Cookie check, after Legal pages.
4. Heartbeat consent, after Legal pages.
5. Consent screen, after Legal pages is deployed and after the Auth domain issue closes.
6. Cost monitoring, after the Statistics tab of the Platform stage.
7. Open registration, after all sections above and after the milestones of the Platform and Cutover stages close.
8. Exit checks, last.

- #15 is the Cookie check issue. `/create-issues 11` edits its body to the operator review of [Cookie check](#cookie-check) and adds its blockers.
- The Order of work names no issue of another milestone. Auth domain, Consent screen and Cookie check name their waits in their sections.
- Auth domain holds two PRs and operator steps. Processor terms, Consent screen, Cookie check and Cost monitoring hold operator steps only. Each step list ends with a check and a record on its issue.
- Handoffs, Tests and Open checks hold no issue of their own. Each test ships with the section that holds its mechanism. Each open check goes to the issue its row names. The day boundary and precision row names no issue of this stage. The operator reads it for the Platform stage spec, per [Handoffs](#handoffs).

## Legal pages

The privacy policy and the terms are static HTML pages. A build step generates them from plain HTML fragments in the repository, so it needs no new dependency.
They load without the app bundle. The router is hash-based, so an in-app route would be a `/#/privacy` fragment URL.

| Text | `en` page | `pl` page |
|---|---|---|
| Privacy policy | `privacy/index.html` | `privacy/pl/index.html` |
| Terms | `terms/index.html` | `terms/pl/index.html` |

- The pages land in `app/dist`, which both Hosting targets serve. `firebase.json` has no rewrites.
- The fragments live in `app/legal/`, one `.html` file per text and language.
- Each page shows its version, a link to the other language and a link to the app at `/`. The layout follows `DESIGN.md`.
- Each page also carries its version in `<meta name="legal-version" content="YYYY-MM-DD">`, which [Versions in the config](#versions-in-the-config) reads.
- Each text states that the Polish version governs.
- The Legal pages PR adds the legal texts to the language exception of [Rules](../../AGENTS.md#rules).
- The Branding form gets the `en` URLs `https://<APP_DOMAIN>/privacy/` and `https://<APP_DOMAIN>/terms/`.

### Service worker

- The PWA config sets no `navigateFallbackDenylist`. So the Workbox navigation fallback could answer `/privacy/` with `index.html`.
- The `NavigationRoute` of `app/src/sw.ts` holds `/^\/privacy/` and `/^\/terms/` in its denylist.
- `globPatterns` includes `html`, so the worker would precache the pages and serve an old text until the learner accepts an update.
- The PWA config adds `privacy/**` and `terms/**` to `globIgnores`. The pages then always come from Hosting.
- `app/build.test.ts` already tests the precache and the service worker. The Legal pages PR and both Auth domain PRs extend it.
- The extended tests check that the service worker holds the denylist patterns and that its precache manifest holds no legal page.

### Controller values

- The policy shows `<controller name>`, the operator's full name, and `<contact email>`, a data contact email.
- The fragments hold placeholders for both. The build fills them from the repository variables `LEGAL_CONTROLLER_NAME` and `LEGAL_CONTACT_EMAIL`.
- Workflows `deploy`, `preview-build` and `preview` pass both to the build.
- The page generator fails on an empty value with a message that names both variables, unless `VITE_EMULATORS=1`. So a local `npm run build -w app` without the values fails.
- Emulator builds fill fixed test values, so the gates need no variable.
- The builds of `app/build.test.ts` set both variables, because `npm run check` runs that test in CI.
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
| The Firebase heartbeat database and its consent | [ADR 0025](../adr/0025-heartbeat-database-consent.md), #15 |
| Performance Monitoring as it is live at the [Operator review](#operator-review). #473 owns the later policy edit when its consent banner ships | [ADR 0010](../adr/0010-app-check-and-consent.md#decision), #473 |
| Google user data: the `drive.file` scope and the Picker, what the app reads | [ADR 0009](../adr/0009-google-doc-access.md#decision), [ADR 0024](../adr/0024-learner-grant-for-doc-reads.md#decision) |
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

- App links go to the page in the UI language. A UI language without a legal page falls back to the `en` page. Links open in a new tab.
- The sign-in view, onboarding, the consent dialog of [Consent record](#consent-record) and Profile link both texts.
- The sign-in view gains a short description of the service. Google rejects a homepage that is only a login page, per [Consent screen](#consent-screen).
- Both catalogs get the description and the link labels.

### Design

One design step comes before any view code of the stage. The owner approves its mockups.

- The sign-in view in both states: with the fixed notice before [Open registration](#open-registration), and without it after.
- The onboarding checkbox of [Onboarding](#onboarding).
- The [Consent dialog](#consent-dialog).
- The banner and the refusal state of [Heartbeat consent](#heartbeat-consent), and the withdrawal controls of Settings and the sign-in view. The Heartbeat consent issue (#697) holds these mockups and their approval.

The step has its own issue. The Legal pages issue depends on it. The Consent record and Open registration PRs follow the Legal pages PR in the Order of work.

### Operator review

- The operator reviews the policy and the terms against the two content tables and the sources.
- The operator also judges which acts apply: the e-services act and the Polish language act.
- When the e-services act applies, the question of a postal address in the texts returns to the owner.
- The policy states the Performance Monitoring behaviour that is live at the review. #473 owns the later policy edit when its banner ships.
- The Legal pages issue records the review and the reviewed versions.

## Consent record

The record follows [Consent record](../adr/0011-privacy-and-data-rights.md#consent-record) in ADR 0011 and [Onboarding and consent](data.md#onboarding-and-consent) in the Data stage spec.

### Versions in the config

- `platformConfigSchema` gains `policyVersion` and `termsVersion`. Both are optional string function fields.
- A config that fails to parse yields `hardStop`. So the schema stays loose, and the tool below checks the `YYYY-MM-DD` form before the write.
- `tools/legal-versions.ts --project <project> --domain <APP_DOMAIN>` writes only these two fields. `tools/platform-config.ts` stays unchanged.
- The tool reads the `legal-version` meta of the four live pages. It refuses when the `en` and `pl` version of a text differ.
- So a learner accepts only a text that is live.
- The versions first enter `platform/config` at step 1 of [Open registration](#open-registration), after the Platform milestone closes. Until then no consent dialog shows.
- A later text change runs the same tool after the [production deploy](delivery.md#production-deploy) that ships it.

### Consent callable

`recordConsent` takes `policyVersion` and `termsVersion`. It runs in the region of [ADR 0002](../adr/0002-firestore-location.md#decision).

- It refuses when `platform/config` lacks a version, or when a sent version differs from it.
- It refuses when `accounts/{uid}` does not exist. A record before the onboarding batch would break that batch's create.
- It refuses in `hardStop` and works in `maintenance`, per the Consent row of [Functions](../architecture.md#functions).
- It sets `enforceAppCheck: false` until the Full App Check of the Platform stage, like the other callables, per [App Check](app-mvp.md#app-check). A Consent record PR that merges after Full App Check sets `true`.
- In a transaction it writes `accounts/{uid}.consents.{policyVersion}_{termsVersion}` with `acceptedAt` set to the server time.
- An existing key stays. The call then succeeds without a write.
- Its timeout and instance limit go into [Project limits](../parameters.md#project-limits) with the PR.

### Onboarding

- Onboarding gains a second required checkbox. It accepts the terms and acknowledges the policy, with a link to each.
- Submit stays disabled until both checkboxes are checked. The age confirmation stays unstored.
- After the onboarding batch commits, the app calls `recordConsent` with the versions of `platform/config`.
- A failed or refused call leaves no record. The consent dialog then asks at the next start.
- With no versions in `platform/config`, the call is refused and no dialog shows. The versions arrive at [Open registration](#open-registration).

### Consent dialog

- The app runs the check once at each start, after `accounts/{uid}` exists. It never runs in the onboarding session.
- The check compares `accounts/{uid}.consents` with the versions of `platform/config`.
- When both versions exist and their key is missing, a blocking dialog shows before Training.
- This covers a changed text, the two accounts from before this stage and a failed record after onboarding.
- The dialog shows both links, one checkbox and an accept button. Accept calls `recordConsent`.
- The dialog closes when the listener on `accounts/{uid}` shows the key.
- Accept needs a connection. Offline, the button stays disabled with a note.
- The dialog also offers sign-out and a link to the Data section of Profile, where the data export and account deletion live. Both work without acceptance.
- The dialog holds no export or deletion action of its own.
- A version change during a session applies at the next start.

## Auth domain

`authDomain` moves to `<APP_DOMAIN>`, so the Google sign-in shows the app domain. Brand verification of [Consent screen](#consent-screen) needs it.
The sign-in popup then opens `https://<APP_DOMAIN>/__/auth/handler`, inside the scope of the service worker. The navigation fallback would answer it with `index.html`.
So the first Auth domain PR adds `/^\/__\//` to the `NavigationRoute` denylist in `app/src/sw.ts` and extends `app/build.test.ts`, per [Service worker](#service-worker). Its [production deploy](delivery.md#production-deploy) runs before step 4. The second PR comes from step 9.

1. Open https://console.cloud.google.com/auth/branding?project=<project>. Click "Clients" in the left menu.
2. Click the web client that Firebase created. Under "Authorized redirect URIs", click "Add URI" and enter `https://<APP_DOMAIN>/__/auth/handler`. Click "Save".
3. Open https://console.firebase.google.com and select the project. Click "Authentication", then the "Settings" tab, then "Authorized domains". `<APP_DOMAIN>` is listed. If not, click "Add domain" and add it.
4. The owner runs `gh variable get FIREBASE_WEB_CONFIG` into a file outside the repository, sets `authDomain` to `<APP_DOMAIN>` in it and runs `gh variable set FIREBASE_WEB_CONFIG < <file>`. The owner deletes the file. Workflows `deploy`, `preview-build` and `preview` read this variable.
5. The next production deploy reads the new value. The [review site](delivery.md#review-site) gets it at its next build from `main`.
6. Check that `gh variable get FIREBASE_WEB_CONFIG | jq -r .authDomain` prints `<APP_DOMAIN>`. After both builds, sign in on `https://<APP_DOMAIN>/` and on the review site with the service worker installed, per [Open checks](#open-checks).
7. Open https://console.cloud.google.com/auth/branding?project=<project> and click "Clients" in the left menu. List every redirect URI and JavaScript origin of the Firebase web client and of the Picker client, and note each domain.
8. In both clients, remove every redirect URI and JavaScript origin on `<project>.firebaseapp.com`. Click "Save".
9. For each domain of step 7 other than `<authorized domain>` and `<project>.firebaseapp.com`, either verify it in Search Console or remove it from its client.
   The review site host takes a URL-prefix property with the HTML file method. The operator downloads the Google verification file in Search Console. The file is not a secret.
   A second Auth domain PR commits it to `app/public/`, so every build carries it. A build test checks that it is in `app/dist`.
   After that PR merges and its build reaches the review site, the operator clicks "Verify" in Search Console.
   Any other domain takes a Domain property with a DNS TXT record. [Open checks](#open-checks) holds the review site host.
10. Click "Branding" in the left menu. Under "Authorized domains", remove `<project>.firebaseapp.com` and each domain that step 9 removed. Click "Save".
11. Sign in again on `https://<APP_DOMAIN>/` and on the review site. Both still work.

Steps 7 to 11 wait until the review site holds a build made after step 4. An older build still uses the removed redirect URI.
Steps 7 to 11 also wait for the Picker client of #412 in the Claude integration stage. The Auth domain issue gets a native "blocked by" link to #412.

Record: the Auth domain issue records the version, both sign-ins, the domain list of step 7 and the outcome for each domain.

## Cookie check

#15 holds the check. The operator judges it from the sources.
It reads the storage inventory of #234. #15 gets a native "blocked by" link to #234.

Input:
- The inventory table of #234 in [Storage inventory](app-mvp.md#storage-inventory).
- The policy draft of [Legal pages](#legal-pages).
- The reCAPTCHA FAQ of Google: `_GRECAPTCHA` is a necessary cookie, and Google acts only as processor since 2026-04-02.
- CNIL decision MED-2020-015, which held reCAPTCHA subject to consent while Google also analysed the data.
- The cookie guidance of the UODO.

Output: the operator's position on #15, recorded as a comment.

- A position that confirms [ADR 0010](../adr/0010-app-check-and-consent.md#decision) closes #15.
- A position that fails it for `_GRECAPTCHA` or the Firebase heartbeat database makes a consent design for that storage an owner question. ADR 0010 then changes per the [lifecycle of ADR 0001](../adr/0001-record-architecture-decisions.md#lifecycle).
- #473 owns the Performance Monitoring consent. #15 settles `_GRECAPTCHA` and the Firebase heartbeat database of the [Measured inventory](app-mvp.md#measured-inventory).
- The operator ruled that the heartbeat database needs consent. [ADR 0025](../adr/0025-heartbeat-database-consent.md) records it, and [Heartbeat consent](#heartbeat-consent) holds the mechanism.

## Heartbeat consent

[ADR 0025](../adr/0025-heartbeat-database-consent.md) holds the decision. #15 holds the operator ruling. This section holds the mechanism, and #697 holds its issue. It ships in one PR, after the mockups of [Design](#design) are approved.

- **Start**: `app/src/main.tsx` runs `startApp()` only when the stored answer is an accept, or in the click handler of Accept. No Firebase module runs before that.
- **Answer**: the local storage key `repentitor.storageConsent` holds `{"heartbeat":true}`. Only an accept is stored. A device with no key asks again at the next launch. #473 adds its field to the same object.
- **Sign-out**: `removeAppKeys` keeps the key. The answer belongs to the device, not to the account.
- **Banner**: `app/src/boot/StorageConsent.tsx` shows the banner and the refusal state of [Storage consent](../../DESIGN.md#storage-consent). It imports no Firebase module.
- **Leftover database**: without an accept, `main.tsx` calls `indexedDB.deleteDatabase('firebase-heartbeat-database')` once before the banner. It does not wait for the request.
- **Withdrawal**: Settings and the sign-in view each hold a control. A click removes the key and reloads the page. The reload runs the leftover step.
- **Other tabs**: a `storage` event for the key, or a cleared storage, reloads a tab that runs without an accept. Its Firebase connection closes, so the delete can finish.
- **Scope**: only the heartbeat database goes. Auth, the Firestore cache and the App Check database stay strictly necessary, per [Storage inventory](app-mvp.md#storage-inventory).
- **Policy**: both privacy pages name the database, the consent and the withdrawal, under a new version date.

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
7. Note the date the console organization accepted the Commercial Terms, per [Open checks](#open-checks).

Check: the Privacy & Security page shows the addendum as accepted, or the Cloud Terms incorporate it with no accept control on the page.
Record: the Processor terms issue records the Google result of step 2 with its date, the Firebase terms finding, the Commercial Terms acceptance date, the DPA effective date and the subprocessor list URL.

## Consent screen

The consent screen moves to production with brand verification. The same screen serves Google sign-in and the Picker.
Verification is not mandatory with non-sensitive scopes only, and `drive.file` is non-sensitive. Without it, Google shows only the app domain, with no name.
The check uses the [test account](automation.md#test-account) of the Automation stage. The Consent screen issue carries the `parked` label until that work has an issue. It then gets a native "blocked by" link to it.

Branding:

1. Open https://console.cloud.google.com/auth/branding?project=<project>.
2. Enter the app name `RepENtitor` and the user support email.
3. Under "App domain", enter `https://<APP_DOMAIN>/` as the home page, `https://<APP_DOMAIN>/privacy/` as the privacy policy and `https://<APP_DOMAIN>/terms/` as the terms of service.
4. Under "Authorized domains", check that each listed domain is `<authorized domain>` or a domain that step 9 of [Auth domain](#auth-domain) verified. Click "Save".

Domain verification:

5. Open https://search.google.com/search-console. Click "Add property", choose "Domain" and enter `<authorized domain>`. Copy the TXT record value.
6. Open https://dash.cloudflare.com, select the domain and click "DNS", then "Records". Click "Add record", choose type `TXT`, name `@` and paste the value. Click "Save".
7. Back in Search Console, click "Verify".

Publish and verification:

8. Open the Branding page again and click "Audience" in the left menu. Under "Test users", remove the Stage 8 test learner.
9. Click "Publish app" and confirm.
10. Click "Verification Center" in the left menu and submit the brand verification. Google reviews it within the [brand verification review time](../parameters.md#vendor-limits).

Check: Audience shows "In production". The Verification Center shows the brand verified.
After the verification, the Stage 8 test learner signs in at `https://<APP_DOMAIN>/` and sees the app name on the Google screen. It is no longer a test user.
That account granted access before. When Google shows no consent screen, the operator first removes the app's access in that Google account's settings, as in [Open checks](#open-checks).
The Doc link under the production consent screen is proven by the fresh test account of the [Exit checks](#exit-checks).
Record: the Consent screen issue records the three results and the date.

## Cost monitoring

The app computes the cost of each call from token usage and the prices. The console spend limit of [ADR 0008](../adr/0008-claude-api-cost-guards.md#cost-recording-invariants-and-bounds) bounds any error of that accounting.
The console Cost page shows spend per day by workspace and model. It shows no cost per call.
The cost report API needs an organization and an Admin key, so neither check uses it.

### Day comparison

The exit check compares the cost of one day D with model calls of the test learner.
The app records a batch cost at collection, per [ADR 0015](../adr/0015-batch-api-for-unattended-syncs.md#decision). The day the console books a batch is an [open check](#open-checks).

1. The operator picks day D from the `syncRun` and `modelCall` logs of [Logs](automation.md#logs). Every batch sent on D was collected on D, and no batch collected on D was sent before D. Both days follow the console's day boundary, as in step 3.
2. When the test session's day fails that rule, the test learner runs a session that makes a model call, such as a level 2 hint, on a later day, and that day is D.
3. The comparison waits until D ends on the console's day boundary.
4. Open the Usage page of the Claude Console at https://platform.claude.com, grouped by API key. When another key made a model call on D, pick another D.
5. Open the Cost page of the Claude Console at https://platform.claude.com. Read the cost of the production workspace for D.
6. Open the Statistics tab of the admin panel. Read the cost of D.
7. The two costs are equal within the [cost exit tolerance](../parameters.md#project-limits).

The Cost monitoring issue runs the comparison once on a day of the operator's own training, and records both costs.
The [Exit checks](#exit-checks) run it again for the fresh test account.

### Monthly check

- In the first days of each month, the operator reads the month cost of the month before on the console Cost page and in the Statistics tab.
- A difference above the [monthly cost check tolerance](../parameters.md#project-limits) opens an issue.
- The check needs no Admin key.
- The first monthly check follows the first full month after the launch.

## Open registration

- The sign-in view loses the fixed notice `signIn.closed`.
- The refusal of `beforeUserCreated` keeps the key `signIn.closed`. The switch still closes on abuse or budget, per [ADR 0006](../adr/0006-auth-open-signup-and-admin.md#decision) and [ADR 0008](../adr/0008-claude-api-cost-guards.md#registration-and-imports).
- The `en` text of the key becomes "Sign-up is paused. Please try again later."
- The `pl` catalog gets its translation in the Open registration PR.
- [Sign-in and registration](app-mvp.md#sign-in-and-registration) in the App MVP stage spec states the fixed notice and describes the refusal as the fixed-notice message. The Open registration PR edits both places.
- `SignIn.test.tsx` loses the fixed notice case. `e2e/closed-registration.spec.ts` drops the visible-before-attempt step and keeps the refusal.
- The README already describes open sign-up.

Operator steps, after the deploy of the PR:

1. Run `node tools/legal-versions.ts --project <project> --domain <APP_DOMAIN>`. `platform/config` then holds both versions of [Versions in the config](#versions-in-the-config).
2. Sign in at `https://<APP_DOMAIN>/` with the admin account, open the admin panel and set the registration switch to open.

Check: the switch shows open, and the audit log shows the change.
Record: the Open registration issue records the date.

## Handoffs

The Platform stage builds what this stage uses. The [Platform stage spec](platform.md) holds the registration switch in [Registration guards](platform.md#registration-guards) and the [Statistics tab](platform.md#statistics-tab).

- The registration switch in the admin panel. [Open registration](#open-registration) opens it.
- [Account deletion](platform.md#account-deletion). The [Exit checks](#exit-checks) delete the Stage 8 test account with it. The consent dialog links to it in Profile.
- The Statistics tab shows the cost per day on the console's day boundary and the month cost, with at least the precision of the console Cost page. [Cost monitoring](#cost-monitoring) reads both. The scope line is in the [Platform stage](../roadmap.md#stage-9-platform).
- The Platform stage spec takes these items before its Statistics tab issue is created.

## Tests

- Emulator tests of `recordConsent`: it writes the key with `acceptedAt`, keeps an existing key, refuses an unknown version, refuses without versions in `platform/config`, refuses without `accounts/{uid}`, refuses in `hardStop` and works in `maintenance`.
- The rule test that a learner cannot write `consents` exists, per the [Data stage spec](data.md#tests).
- A unit test of `platformConfigSchema` accepts a config with and without both versions.
- Unit tests of `tools/legal-versions.ts`: it reads the versions from fixture pages, refuses differing `en` and `pl` versions, refuses a version not in the `YYYY-MM-DD` form and writes no field besides the two.
- Component tests of onboarding: Submit stays disabled without the second checkbox, and both links point at the pages of the UI language.
- Component tests of the consent dialog: it shows when the key is missing, stays hidden with the key or without versions, stays hidden in the onboarding session, offers sign-out and the link to the Data section of Profile, and disables accept offline.
- Component tests of the sign-in view: the description and both links show, the fixed notice does not, and the refusal shows the new text.
- `app/build.test.ts` gains these cases. Its builds set both controller variables.
  - The four pages exist in `app/dist` with their version meta and no placeholder, and the `en` and `pl` versions of a text match.
  - The page generator fails on an empty controller value with a message that names both variables, and `VITE_EMULATORS=1` fills the test values.
  - The service worker denylist holds `/^\/privacy/` and `/^\/terms/` from the Legal pages PR, and `/^\/__\//` from the first Auth domain PR. The precache manifest holds no legal page.
  - The Google verification file of the review site host is in `app/dist`, from the second Auth domain PR.
- Unit tests of the storage consent: no value, a bad value and `{"heartbeat":false}` read as not accepted. Accept stores the key and withdrawal removes it. A throwing storage reads as not accepted. `deleteDatabase` runs once with the heartbeat name, and an absent factory does nothing.
- Unit tests of the start: with a spy for `boot`, a launch with no key shows the banner, calls `boot` 0 times and calls `deleteDatabase` once. Refuse shows the refusal state and `boot` stays at 0. Accept calls `boot` once under `StrictMode` and stores the key. A stored accept starts the app with no banner, also after the signed-out cleanup.
- Component tests of the banner, the refusal state and the way back, of the withdrawal controls in Settings and the sign-in view, and of the reload of another tab on a `storage` event.
- `e2e/storage-consent.spec.ts` runs with no stored answer. A first launch shows the banner, makes no emulator request and holds no `firebase*` database. A refusal holds the same. Accept creates `firebase-heartbeat-database`, which is the positive control. A withdrawal in Settings deletes it and shows the banner. `playwright.config.ts` seeds an accept for the other specs.
- `e2e/closed-registration.spec.ts` and `newLearner` of `e2e/support.ts` check both onboarding checkboxes by label.

## Exit checks

Each [exit criterion](../roadmap.md#stage-11-public-launch) has one check. The Exit checks issue runs them. `close-stage` reads the records.
They wait for the closed milestones of the Platform and Cutover stages, per [Releases](../roadmap.md#releases).

| Criterion | Check |
|---|---|
| A fresh test account signs up, links a synthetic Doc and finishes a session | The operator deletes the [Stage 8 test account](automation.md#test-account) through account deletion. The same Google account signs up again at `https://<APP_DOMAIN>/`, links the synthetic Doc and finishes a session. The Exit checks issue records the day |
| The consent screen is in production status | Audience shows "In production". The Consent screen issue records it |
| The operator has reviewed the policy and the terms | The Legal pages issue records the review and the reviewed versions |
| The operator has accepted the Google and Anthropic data processing terms | The Processor terms issue records the Google result with its date and the Commercial Terms acceptance date |
| A test model call shows the same cost in the admin panel and the console | The [Day comparison](#day-comparison) of a day with the test learner's calls passes. The Exit checks issue records day D and both costs |

## Open checks

Each fact below is unconfirmed. The Check column names who runs it.

| Fact | Check | Fallback |
|---|---|---|
| Popup sign-in works with `authDomain` on `<APP_DOMAIN>` in production, with the service worker installed | The Auth domain issue, step 6, after the production deploy | An owner question |
| Popup sign-in works on the review site with that `authDomain`, with the service worker installed | The Auth domain issue, step 6, after the first review site build from `main` | An owner question |
| Search Console verifies the review site host with the Google verification file that the second Auth domain PR adds to `app/public/` | The Auth domain issue, step 9 | An owner question |
| Brand verification accepts the authorized domains after steps 8 to 10 of [Auth domain](#auth-domain) | The Consent screen issue, step 10 | An owner question |
| A Google account that granted access before sees the consent screen again after its account is deleted | The Exit checks issue, at the sign-up of the fresh test account | The operator removes the app's access in the Google account settings before the sign-up |
| Where the Firebase console shows the Firebase Data Processing and Security Terms | The Processor terms issue, step 4 | The issue records the terms URL and the Cloud console acceptance |
| The Privacy & Security page has fields for a DPO and an EU representative | The Processor terms issue, step 3 | The fields stay empty. The policy names `<contact email>` |
| The Privacy & Security page offers an accept control for the Cloud Data Processing Addendum | The Processor terms issue, step 2 | None needed. The Cloud Terms incorporate the addendum, and the issue records that |
| Where the console shows the date the organization accepted the Commercial Terms | The Processor terms issue, step 7 | An owner question |
| Whether "Publish app" checks the homepage, privacy and terms links, and whether Google asks for the homepage description without brand verification | The Consent screen issue, step 9 | None needed. The Consent screen runs after the Legal pages deploy |
| Which day boundary and precision the console Cost page uses | The operator reads the Cost page. The Platform stage spec takes the result before its Statistics tab issue is created | An owner question |
| Which day the console books a batch | The Cost monitoring issue | An owner question |
| Whether the e-services act applies to a free service | The Legal pages issue, in the [Operator review](#operator-review) | The address question returns to the owner |
| With the service worker installed, a navigation to `/privacy/` shows the deployed version of the policy | After the Legal pages PR merges and its build reaches the review site | An owner question |
| Hosting answers `/privacy` with the page or a redirect to `/privacy/` | After the Legal pages PR merges and its build reaches the review site | None needed. Every link and the Branding form use `/privacy/` |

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
- https://api.sejm.gov.pl/eli/acts/DU/2021/672/text.html (Polish language act Art. 7 and 8, Polish documents in consumer dealings, the Polish version governs for Polish citizens)
- https://eli.gov.pl/api/acts/DU/2024/1513/text.html (e-services act Art. 2 pkt 6 provider, Art. 5 ust. 2 address, Art. 8 terms content)
