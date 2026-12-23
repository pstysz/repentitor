# Stage spec: App MVP

Status: Approved. It holds the mechanisms of stage "App MVP" in [roadmap.md](../roadmap.md#stage-4-app-mvp).

The decisions live elsewhere. This file holds the mechanisms behind them.

- [ADR 0004](../adr/0004-react-vite-pwa.md): the PWA and its offline follow-ups.
- [ADR 0006](../adr/0006-auth-open-signup-and-admin.md): Google sign-in, the blocking sign-up function and the `admin` claim.
- [ADR 0010](../adr/0010-app-check-and-consent.md): App Check, the cookie rule and the Performance Monitoring opt-in.
- [ADR 0025](../adr/0025-heartbeat-database-consent.md): the consent to the Firebase heartbeat database.
- [ADR 0011](../adr/0011-privacy-and-data-rights.md): the minimum age and the logging rule.
- [Stack](../architecture.md#stack): the only list of product technologies.
- [Non-functional requirements](../architecture.md#non-functional-requirements): phone width, card reaction time and offline training.
- [Placeholder shell](delivery.md#placeholder-shell): the build command, the output folder and `version.json` that this stage keeps.
- The [Data stage spec](data.md): the documents, the write rules and the offline cache that the app uses.
- The [Parity table](../legacy-app.md#parity): the rows of stage 4 name the views and their behaviour.

Current values are in [parameters.md](../parameters.md).

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Design. No view code merges before the owner approves the mockups and `DESIGN.md` is on `main`.
2. App shell, then Message catalogs.
3. Sign-in and registration, then Admin claim script.
4. Onboarding and profile, then Production entry, then Seeded content.
5. Lessons and search, then Training.
6. Offline follow-ups, Telemetry counters, Client errors and performance, App Check. Only Telemetry counters waits for #320 of Training. None of the four waits for #321 of Training. App Check is after Client errors and performance. These four have no other order between them.
7. Storage inventory, after App Check and the Performance Monitoring opt-in.
8. Playwright paths, then README. They have no order against Storage inventory.
9. Exit checks, after README and Storage inventory.

- iOS Simulator screenshots is a tool section outside this order. It waits for no stage work.
- A section that grows past one PR splits into issues, each with its own part of the section.
- Operator steps have no repository files. Each section names its own. Production entry holds only operator steps, so it has no PR.

## Design

The Impeccable plugin of [Tooling](../../AGENTS.md#tooling) produces the mockups.

- Mockups cover sign-in, onboarding, the Training view with the latest lesson card and its empty state, the tab bar and the rail.
- They also cover the lesson view with its tabs, a training card of each card type with its verdict panel, the session summary, the review view and the profile.
- They also cover the sign-out warning, the iOS Home Screen instruction and the unsynced answers count.
- Each mockup shows 375 px and desktop width, in the light and the dark theme.
- The owner reviews them. The approval is a comment on the design issue.
- Mockup files are not committed. A private link never enters git, per [Rules](../../AGENTS.md#rules).
- `DESIGN.md` at the repository root holds the palette, the type scale, the spacing scale, the navigation breakpoint and named anti-patterns.
- The dark theme follows the system setting with no toggle, per the visual design row of the [Parity table](../legacy-app.md#parity).

## App shell

The shell replaces the placeholder page of the [Delivery stage spec](delivery.md#placeholder-shell).

- The PR picks the styling, router and accessible primitives libraries, after the mockups.
  The primitives library is headless and unstyled, because [ADR 0004](../adr/0004-react-vite-pwa.md#decision) allows no component kit. The message catalog library is in [Stack](../architecture.md#stack).
- Each pick takes the newest stable version that supports the React and Vite versions of the app.
- Each pick goes into [Stack](../architecture.md#stack) in the same PR, with its major version in [parameters.md](../parameters.md#models-and-versions).
- `vite-plugin-pwa` writes the web app manifest and a Workbox service worker that precaches the shell.
- A new version shows a "reload" notice and never reloads during a training session.
- The app ships as one JavaScript chunk. A tab in a training session keeps its loaded code after a new worker takes over. A lazy chunk would be gone from Hosting after the deploy. The build turns code splitting off, so dynamic imports of dependencies are inlined. `app/build.test.ts` fails on a second chunk.
- The Firebase web config comes from repository variables at build time, never from git, per [Rules](../../AGENTS.md#rules).
- A build with `VITE_EMULATORS=1` connects to the local emulators and starts App Check with a `CustomProvider` token, per [Full App Check](platform.md#full-app-check).
- Routes follow the routes row of the [Parity table](../legacy-app.md#parity). Stage 6 and stage 8 routes show a "coming later" notice.
- The route `/diagnostics` opens only for the admin. The app reads the `admin` claim from `getIdTokenResult()`. Any other account gets the redirect of an unknown route. The view shows the live safe-area insets, the window, screen and visual viewport sizes, the display mode and the boxes of the line band and the tab bar. The operator opens it from its row in the Data section of Profile to measure the layout on a device. It reads no Firestore data.
- The loading placeholder, the boot error notice, the flash notice and the toast follow their rows of the [Parity table](../legacy-app.md#parity).

## Message catalogs

- Catalogs follow [UI languages](../architecture.md#ui-languages): `app/src/i18n/en.json` and `app/src/i18n/pl.json`, ICU MessageFormat.
- The build discovers every catalog file in that folder.
- `npm run i18n:check` fails when a catalog lacks a key of `en`, has a key `en` lacks, or holds a message that does not parse.
- `npm run check` runs it.
- The app picks the language from `accounts/{uid}.uiLanguage`, then the browser, then `en`.
- Dates and numbers use `Intl` with the chosen language.

## Sign-in and registration

The operator sets up Auth once:

1. Upgrade Firebase Authentication to Identity Platform in the Firebase console.
2. Create the service account `functions-runtime` with no key. Grant it `roles/datastore.user` and `roles/logging.logWriter` on the project.
3. Deploy `beforeUserCreated` with the first function deploy below. A missing switch keeps registration closed.
   The deploy enables the Cloud Build API, which creates the default compute account with no roles, so this first build fails.
   Grant the default compute account `roles/cloudbuild.builds.builder` and deploy again.
4. Enable the Google provider, only after step 3. The review site is public and uses production Auth, so an earlier provider would admit anyone.
5. Keep the authorized domains of the [Delivery stage spec](delivery.md#review-site) and add `<APP_DOMAIN>`.

The app signs in with `signInWithPopup` and the Google provider. The provider sets `prompt: 'select_account'`, so every sign-in shows the Google account chooser. The sign-in view shows the reCAPTCHA branding text, per [ADR 0010](../adr/0010-app-check-and-consent.md#decision).
The sign-in view shows a fixed notice that registration is closed, under the lead and above the button.
The [Public launch stage](../roadmap.md#stage-11-public-launch) removes it.

- The sign-in button stays busy until App Check has its first token or the warm-up cap passes.
- In an iOS Home Screen app, the Firebase SDK opens the sheet through a link click and never detects its close.
- The app releases the button when the page does not turn hidden within the start limit. It shows the generic sign-in error.
- The app also releases the button after the close grace once the page is visible again. It shows no message.
- The values are in [Project limits](../parameters.md#project-limits).
- The popup opened on the first tap in a Home Screen app on the iOS Simulator on 2026-12-14, per #949.
- The redirect fallback stays out. The review site uses a cross-site `authDomain`. Safari 16.1 and later need a same-site `authDomain` for `signInWithRedirect`, per https://firebase.google.com/docs/auth/web/redirect-best-practices.

`functions/src/auth/before-user-created.ts` holds `beforeUserCreated` from `firebase-functions/v2/identity`, in the region of [ADR 0002](../adr/0002-firestore-location.md#decision).

- It reads `platform/config` with the Admin SDK.
- It admits a sign-up only when `switches.registration` is `open` and `serviceState` is `normal`.
- A missing `serviceState` counts as `normal`. A missing document, a missing `switches.registration` or a failed read counts as closed.
- A refused sign-up throws `HttpsError` with code `permission-denied` and the message `REGISTRATION_CLOSED`.
- The client receives it wrapped as `auth/internal-error`. The app shows the same catalog message as the fixed notice in the status region when the error message holds `REGISTRATION_CLOSED`, and a generic sign-in error otherwise.
- `firebase deploy` registers the trigger with Identity Platform. No console step is needed.
- Its timeout and instance limit are in [Project limits](../parameters.md#project-limits).
- It runs as the runtime account `functions-runtime` of [Service accounts](../adr/0024-learner-grant-for-doc-reads.md#service-accounts) in ADR 0024. Cloud Build builds it as the default compute account.
- `packages/core/src/store/` gets the `platform/config` schema with `serviceState` and `switches.registration`. Both are function fields.
- Vite bundles `functions/src` with core into `functions/lib/index.js`. The Firebase libraries stay external.
- `tools/generate-functions-lock.mjs` writes `functions/package-lock.json` from the root lockfile, because the deploy uploads only `functions/`.

The Controls tab of the admin panel sets `switches.registration`, per [Registration guards](platform.md#registration-guards).

The version that ships the first function adds what the [Delivery stage spec](delivery.md#workload-identity-federation) hands to that stage.

- `functions` joins `--only` in the `production` job.
- The production account gets the functions role and `roles/iam.serviceAccountUser` on the runtime account.
- It also gets `roles/iam.serviceAccountUser` on the App Engine default account `<project id>@appspot.gserviceaccount.com`. firebase-tools checks this permission before every functions deploy.
  That account holds no project role and gets none, so the grant adds no access.
- It also gets `roles/iam.serviceAccountUser` on the Compute Engine default service account `<project number>-compute`, because Cloud Build builds the functions as that account.
- The full grant list of the production account is in the production account row of [Workload Identity Federation](delivery.md#workload-identity-federation).
- The operator runs that first function deploy by hand once, so the IAM policy of the service agents changes.

## Admin claim script

`tools/set-admin.ts --email <email> --project <id>` sets the `admin` claim of [ADR 0006](../adr/0006-auth-open-signup-and-admin.md#decision).

Firebase Authentication rejects user credentials made with the default gcloud OAuth client. So the scripts act as a service account through impersonation.

The operator sets up the credentials once:

1. Create the service account `admin-tools` with no key.
2. Grant it `roles/firebaseauth.admin` and `roles/datastore.user` on the project.
3. Grant the operator's account `roles/iam.serviceAccountTokenCreator` on `admin-tools`.

Before a run, the operator calls `gcloud auth application-default login --impersonate-service-account=<admin-tools email>`.

- The scripts run with these Application Default Credentials. No key file exists, per [Roles](../architecture.md#roles).
- The scripts pass the project id to the Admin SDK.
- Impersonation needs the operator's Google account, so recovery is unchanged.
- It merges `admin: true` into the existing claims. A second run changes nothing.
- `--check` prints the uid and the claims and changes nothing.
- It prints no email, per the [logging rule](../adr/0011-privacy-and-data-rights.md#other-rules). The email never enters git.
- The claim reaches the app at the next ID token refresh. The operator signs in again or waits up to the [ID token validity](../parameters.md#vendor-limits).
- This answers the claim script row of [Risks and open questions](../architecture.md#risks-and-open-questions).
  The operator's Google account also holds the Owner role of the Google Cloud project. Its loss cuts off the project and the claim together, so recovery is the Google account recovery.
- The Admin claim script PR updates the claim script rows of [Threats](../architecture.md#threats) and [Risks and open questions](../architecture.md#risks-and-open-questions).

## Onboarding and profile

A signed-in account without `learners/{uid}` opens onboarding.

- The form asks for the display name, the native language, the CEFR level and the interests. The display name starts as the first word of the Google profile name.
- It also offers the UI language. A choice that differs from the browser language sets `uiLanguage`.
- A required checkbox confirms the [minimum age](../parameters.md#project-limits). Submit stays disabled without it.
- The confirmation is not stored. The consent callable of the [consent record](../adr/0011-privacy-and-data-rights.md#consent-record) belongs to the [Public launch stage](public-launch.md#consent-record).
- Submit commits the onboarding batch of the [Data stage spec](data.md#onboarding-and-consent). The consent callable is not part of this stage.
- `timezone` comes from `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- `reminders` starts as `on: false`, `time: "19:00"` and `days` 1 to 7. `pushTokens` starts empty.

The profile view edits the four profile fields and the UI language.
It saves the chosen UI language also when it equals the browser language.
Save is enabled on an untouched form while `uiLanguage` is absent.
It holds the Performance Monitoring opt-in of [Client errors and performance](#client-errors-and-performance) and the sign-out of [Offline follow-ups](#offline-follow-ups).
The settings view of the [App complete stage](../roadmap.md#stage-6-app-complete) takes over the opt-in.

## Production entry

This section needs a version with the onboarding view in production.
It also needs the app domain of the [Delivery stage spec](delivery.md#domain).

The operator's account enters production once:

1. Set `switches.registration` of `platform/config` to `open` with the Admin SDK and the credentials of [Admin claim script](#admin-claim-script). The Controls tab needs the `admin` claim, which no account holds yet.
2. The operator signs in at `<APP_DOMAIN>` and onboards.
3. `tools/set-admin.ts` with the operator's email, then `--check`.
4. The operator signs in again and closes registration in the Controls tab.

## Seeded content

The seed script stands in for sync until the [Automation stage](../roadmap.md#stage-8-automation).

- `tools/seed-content.ts --uid <uid>` writes `seed/L01.json` and `seed/H01.json` to `learners/{uid}/lessons/{lessonId}`.
- It parses each lesson with the [lesson schema](core-logic.md#lesson-schema) first.
- It writes with the Admin SDK and sets `updatedAt` to the server time, as sync will. So [Delta loading](data.md#delta-loading) picks the lessons up.
- It refuses to run unless `FIRESTORE_EMULATOR_HOST` is set. Production gets no seeded lessons, apart from the one lesson of [Storage inventory](#storage-inventory).
- A second run writes the same documents.
- It writes no source document. The source fields arrive with the Doc link of the [Claude integration stage](../roadmap.md#stage-7-claude-integration).
- The Playwright paths and the README screenshots use it. A path reloads the app after the seed, so the start runs a delta read.
- Before the first lesson, the Training view shows the empty state of the [Parity table](../legacy-app.md#parity).

## Lessons and search

- The lesson list, the lesson view, its tabs, grammar cards, source chips and CAPS highlighting follow their stage 4 rows of the [Parity table](../legacy-app.md#parity).
- Lessons come from the persistent cache and [Delta loading](data.md#delta-loading).
- A grammar rule card shows its title, rule, examples and source chip. The status chips last wrong and done sit on the rows of the Exercises tab, because the lesson schema links an exercise to no rule.
- A tap on a task row of Corrections, Vocabulary or Exercises expands it in place. A second tap collapses it.
- Library marks the lesson the learner last opened.
- Library shows the Training empty state when the Training view would.
- Training shows the latest lesson card once lessons exist. The card opens the lesson from its head and its item counts. A Practise button on the card starts the whole lesson. It shows the empty state only when a server read or an offline start holds zero lessons.
- Search filters the lesson list of the Library view on the cached lessons. It matches the lesson id, title, topic and item text, case-insensitive. It sends no query to the server.

## Training

- Quick training, review, lesson practice, card types, controls, the verdict panel, relearn, the session summary and Redo wrong follow their stage 4 rows of the [Parity table](../legacy-app.md#parity).
- `buildMix` of the [Session mix](core-logic.md#session-mix) builds the session. `translate` cards stay out until the [Claude integration stage](../roadmap.md#stage-7-claude-integration), per [Cost guards](../architecture.md#cost-guards).
- Core checks each answer and updates the review state, per the [answered card sequence](../architecture.md#one-answered-card). The verdict never waits for a write.
- Writes follow [Writes across devices](data.md#writes-across-devices). Day counters follow [Day counters and summary](data.md#day-counters-and-summary).
- `packages/core/src/hint/` builds the ladder per [Hint ladder](core-logic.md#hint-ladder). Labels follow `DESIGN.md`.
- Before stage 7 the ladder ends at the last letter step. Choice cards and answered cards offer no hint.
- The outcome after a hint follows [Rating](../adr/0014-repetition-algorithm.md#rating).
- Skip opens the skip dialog of `DESIGN.md`. "Skip in this session" calls `skipAnswer` and takes the card out of the session. The app writes no entry state.
- "Remove this task" takes the card out of the session and sets a removal mark, per [ADR 0017](../adr/0017-removal-marks.md#decision). It writes no skip record.
- After an answer, More holds "Remove this task". It sets the removal mark and keeps the recorded answer, its station mark and the tally. Later copies of the card leave the session, and Redo wrong does not bring it back. No skip follows an answer.
- A skipped card gets no station mark. Redo wrong does not bring it back. The session summary shows no skip count.
- The review view shows the interval histogram of [Stats](core-logic.md#stats) instead of the box distribution.

## Offline follow-ups

The follow-ups of [ADR 0004](../adr/0004-react-vite-pwa.md#consequences).

- Unsynced answers count: the app counts answer writes whose promise has not resolved. The Training view and the Profile view above Sign out show the count when it is above 0.
- The count is kept in local storage. After a reload the app shows the stored count until `waitForPendingWrites()` resolves, then 0.
- Sign-out with pending writes: sign-out first awaits `waitForPendingWrites()` for at most 2 s.
  If it has not resolved, a dialog names the count. "Stay" is the default. "Sign out anyway" goes on.
- Sign-out then calls `terminate()`, `clearIndexedDbPersistence()` and `signOut()`, in that order, per the [Offline cache](data.md#offline-cache).
  The clear works only on a terminated or an unused instance, and it deletes the pending writes.
- Sign-out also removes the app's local storage keys, so the next account on the device starts with the Performance Monitoring opt-in off.
  The push key of the [App complete stage spec](app-complete.md#push-registration) stays until its own removal succeeds, in sign-out and in the signed-out cleanup.
- Signed-out start: when the first auth state of a browser tab has no signed-in learner, the app calls `clearIndexedDbPersistence()` and removes the app's local storage keys.
  Firestore is still unused at that point. A failure is ignored and not retried in that browser tab. The next signed-out start tries again.
- Every change from a signed-in learner to no signed-in learner reloads the browser tab. The reloaded tab starts signed out and runs the cleanup.
- The cleanup covers a sign-out the app did not start, such as a failed token refresh. This includes one found at a cold start.
  It also covers a failed or slow clear in sign-out.
- A sign-out the app did not start first asks for a new token of the last learner, for at most 2 s, then reloads. An `auth/user-disabled` answer sets the session storage key `repentitor.blocked`. The key outlives the reload and not the browser tab. The reloaded tab reads and removes it at start. Its sign-in view shows the blocked message.
- While a learner is signed in, the app keeps a copy of the refresh token in the local storage key `repentitor.refreshToken`. A first auth state with no learner and a copy present sends the copy to the token endpoint, for at most 2 s, and removes it. A `USER_DISABLED` answer shows the blocked message on the sign-in view. Any other answer shows none. The signed-out cleanup waits for this check, so it starts up to 2 s later.
- The cleanup never runs while a learner is signed in.
- The app reads the Performance Monitoring opt-in before the first auth state, so an old opt-in can load the SDK.
  The cleanup then turns Performance Monitoring off again.
- Persistent storage: at every app start of a signed-in learner the app calls `navigator.storage.persist()` if `navigator.storage.persisted()` is false.
- iOS Home Screen: on iOS outside a Home Screen app, a card explains how to add the app and why.
  The reasons are the 7-day storage deletion and push. Its dismissal is kept in local storage.

## Telemetry counters

The counters follow option 9 of [ADR 0007](../adr/0007-data-model.md#decision). The app writes its own day counters, and a scheduled function sums them later.

They live in `stats/{YYYY-MM}` under `days.{DD}.telemetry`:

This stage defines every counter of the scope. A counter of a later feature starts counting when its feature ships.

| Counter | Counts | Written by |
|---|---|---|
| `sessions.{mode}` | finished sessions. `mode` is `quick`, `review`, `random`, `lesson` or `redo`. The [App complete stage](app-complete.md#telemetry) adds `own`, `hard` and `weak` | this stage |
| `answers.{cardType}.{outcome}` | answers. `cardType` and `outcome` are the core `CardType` and `Outcome` values | this stage |
| `hints.l1` | level 1 hints shown | this stage |
| `hints.l2` | level 2 hints shown | the [Claude integration stage](../roadmap.md#stage-7-claude-integration) |
| `ask` | "ask Claude" calls | the [Claude integration stage](../roadmap.md#stage-7-claude-integration) |
| `reports` | reports created | the [App complete stage](../roadmap.md#stage-6-app-complete) |

- A session with at least one answer counts when it ends by End or by its last card. A route change that ends it does not count.
- Writes are `increment()` in the flush of [Day counters and summary](data.md#day-counters-and-summary).
- `hints.l1` counts each ladder step shown.
- A skip adds `answers.{cardType}.skip`. A session with only skips does not count.
- A flush with only telemetry writes it into a day that already exists, without `buckets`.
- The funnel steps are the Auth sign-up time, the existence of `learners/{uid}`, the first day with answers and the first finished session.
- A day enters `activeDays` and the streak only when its `n` is above 0. A day with only skips keeps its `skip` counter and stays out of both.
- `storedDaySchema` in `packages/core/src/store/entry.ts` gains the `telemetry` map. The rules do not change, because they name only top-level fields.
- `schemaVersion` stays 1, because no client build has written stats yet.
- The daily platform sum and the Telemetry tab are outside this stage, per [Functions](../architecture.md#functions).

## Client errors and performance

The client handler follows [Observability](../architecture.md#observability).

- `window.onerror`, `unhandledrejection` and a React error boundary feed one handler.
- It sends the error name, the stack frames, the route without its query and the version to the callable `clientError`.
- It drops the error message and the message line of the stack, because a message can quote profile, lesson or answer text.
  Function logs then carry ids and code locations only, per the [logging rule](../adr/0011-privacy-and-data-rights.md#other-rules).
- It sends at most the client errors per page load of [Project limits](../parameters.md#project-limits), each distinct stack once.
- A view boundary around the routes shows a notice with Reload. The navigation stays, and a route change clears the notice.
- An app boundary shows a full-screen notice with Reload for an error outside the views.
- `clientError` needs a signed-in account. An error before sign-in stays in the browser console.
- It writes one structured log entry that Error Reporting groups as an error event.
- It counts calls per uid in instance memory. Over the client error rate limit it returns without a log entry.
- It refuses calls in `hardStop`, per [Functions](../architecture.md#functions). It caches `platform/config` for 60 s.
- Its timeout and instance limit are in [Project limits](../parameters.md#project-limits).

The Performance Monitoring opt-in follows [ADR 0010](../adr/0010-app-check-and-consent.md#decision).

- The profile toggle is off by default. Its value is kept in local storage on the device.
- Turning it on imports `firebase/performance` dynamically and calls `initializePerformance()` once.
- Turning it off sets `instrumentationEnabled` and `dataCollectionEnabled` to false at once. The SDK stops loading at the next start.

## App Check

App Check runs in monitor mode, per the [ADR 0010 follow-up](../adr/0010-app-check-and-consent.md#consequences).

The operator sets it up once:

1. Create a score-based reCAPTCHA Enterprise key for `<APP_DOMAIN>`, the default Hosting domains and the host of the review site.
   The host of the review site is not a subdomain of the default domain, so it is listed on its own.
2. Register the web app in App Check with that key and the [App Check token TTL](../parameters.md#project-limits).
3. Leave enforcement off for Firestore in the console.
4. Set the repository variable `RECAPTCHA_SITE_KEY` to the site key.

- `clientError` set `enforceAppCheck: false` in this stage. [Full App Check](platform.md#full-app-check) sets it to `true`. Functions enforcement is set in code.
- The site key reaches the build from the repository variable `RECAPTCHA_SITE_KEY`.
- The app loads the reCAPTCHA Enterprise script itself. When reCAPTCHA reports ready, it calls `initializeAppCheck` with `ReCaptchaEnterpriseProvider` and token auto-refresh.
- A failed load retries on the next `online` event. Until then, requests go without an App Check token, which monitor mode accepts.
- The app hides the reCAPTCHA badge. The sign-in view shows the branding text, per [ADR 0010](../adr/0010-app-check-and-consent.md#decision).
- A preview or production build without the site key shows the boot error notice.
- The App Check metrics in the Firebase console show the share of verified requests.
- Enforcement is the "Full App Check" of the [Platform stage](../roadmap.md#stage-9-platform).
- Emulator builds start App Check with a token of their own, per [Full App Check](platform.md#full-app-check).
- Preview and production builds load App Check and show the Performance Monitoring opt-in.

## Storage inventory

The inventory is the follow-up of [ADR 0010](../adr/0010-app-check-and-consent.md#consequences).

- It runs on the review site of the [Delivery stage spec](delivery.md#review-site), in a fresh Chromium profile.
- It covers the first load, sign-in, the Performance Monitoring opt-in and one training session, with App Check loaded.

The training session needs one lesson in production. The PR adds the production flags `--inventory`, `--remove` and `--check` to the seed script:

1. `--inventory --project <id> --uid <uid>` writes `seed/L01.json` to the operator's account of [Production entry](#production-entry).
2. The operator runs the training session of the inventory, waits until the unsynced answers count is 0 and signs out.
   A write still queued in the browser could recreate a removed document.
3. `--remove --project <id> --uid <uid>` deletes `lessons/L01`, `progress/L01` and `stats/summary`.
   It also deletes every review log day, and the `days` and `activeDays` fields of every stats month.
   Production holds no imported progress before cutover, per the [Review site](delivery.md#review-site).
   Step 0 of [Cutover](../migration.md#cutover) deletes any other progress of the operator's account.
4. `--check --project <id> --uid <uid>` reports each document and field that remains, or that none remain.

Each production flag refuses to run when `FIRESTORE_EMULATOR_HOST` is set, so a `--check` never passes on the emulator.

- `--check` is the gate. The verify step of [Cutover](../migration.md#cutover) is a second net for a leftover entry, review log record or day, because it compares their counts.
- A cleanup issue in the stage milestone removes the three production flags after the clean `--check`.
- It records every cookie, local storage key, session storage key, IndexedDB database, Cache Storage cache and service worker, with its domain.
- Each row names what sets it, its purpose and whether it is strictly necessary.
- The table goes into this section. The same PR updates the status of ADR 0010, per its follow-up.
- A comment on issue #15 links the table.
- This PR deletes the production switch of the build. Production builds then load [App Check](#app-check) and the Performance Monitoring opt-in.
  The `production` job of the [Delivery stage spec](delivery.md#production-deploy) passes the site key.
  The next version ships both to production.
  Release PRs merge as usual before it.

### Measured inventory

The inventory was measured on 2026-12-07 on the review site in a fresh Chrome profile over the DevTools protocol. It captured the first load, sign-in, the Performance Monitoring opt-in, one training session and sign-out.
The origin, kind and key names of the Firebase Auth iframe and popup rows were measured again on 2026-12-22 on production, up to the Google sign-in page.
The web storage and IndexedDB writes of `__sak` by the app page were measured on 2026-12-22 on a local build with the emulators, over first load, heartbeat consent accept, sign-in, reload and sign-out.
The Doc link rows were measured on 2026-12-16 with the same method, over Profile open, the code client popup, the Picker and sign-out.
In that run the Picker frame on `docs.google.com` and the two Google scripts named in `app/src/profile/picker.ts` set no storage entry.
From Profile open to sign-out no new entry appeared on `<APP_ORIGIN>` beyond the Firestore keys of the table and the `__sak` probe of Firebase Auth at sign-out.
Rows marked transient were seen only in the browser's storage write log, not at a capture point.
In the Firestore key names, `…` stands for `firestore/[DEFAULT]/<PROJECT_ID>/`.

The app now starts Firebase only after the learner accepts the [heartbeat consent](public-launch.md#heartbeat-consent). So the Firebase rows of the first load are first seen after accept, from code. Measured rows keep their text.

| Kind | Name | Domain | Set by | Purpose | Strictly necessary | First seen | After sign-out |
|---|---|---|---|---|---|---|---|
| Cookie | `_GRECAPTCHA` | `www.google.com`, path `/recaptcha`, Secure, HttpOnly, SameSite None | reCAPTCHA Enterprise script of App Check | bot risk analysis for App Check | yes, per ADR 0010 | first load. A headless first load with no address bar set only this cookie. | stays |
| Cookie | Google account cookies: `SID`, `HSID`, `SSID`, `APISID`, `SAPISID`, `SIDCC`, `NID`, `LSID`, `OTZ`, `ACCOUNT_CHOOSER`, `__Host-GAPS`, `__Host-GAPSTS`, `__Host-1PLSID`, `__Host-3PLSID`, `__Secure-ENID` and the `__Secure-1P*` and `__Secure-3P*` variants | `accounts.google.com`, `.google.com`, a country Google domain, `.youtube.com` | Google sign-in page in the sign-in popup | Google account session | Google's own cookies on Google domains, not set by the app | sign-in. `NID` may first appear at the Doc link consent. The code client popup sets `__Host-GAPSTS` again. | stay (Google session) |
| Cookie | `COMPASS` | `lh3.googleusercontent.com`, path `/`, Secure, HttpOnly, SameSite None | Google user content host that serves the Picker's images | Google's own | Google's own cookies on Google domains, not set by the app | Picker open | stays |
| Local storage | `_grecaptcha` | `<APP_ORIGIN>` | reCAPTCHA script | reCAPTCHA client state | yes, part of App Check | first load | stays |
| Local storage | `firestore_clients_firestore/[DEFAULT]/<PROJECT_ID>/_<clientId>` | `<APP_ORIGIN>` | Firestore multi-tab manager (`app/src/boot/boot.ts`) | tab presence for offline sync | yes | sign-in | removed |
| Local storage | `firestore_online_state_…`, `firestore_sequence_number_…`, `firestore_targets_…_<n>` | `<APP_ORIGIN>` | Firestore multi-tab manager | online state and query state shared across tabs | yes | sign-in | stay |
| Local storage | `firestore_mutations_…_<n>_<uid>` | `<APP_ORIGIN>` | Firestore | pending writes shared across tabs | yes | transient during the session | removed |
| Local storage | `firestore_zombie_…_<clientId>` | `<APP_ORIGIN>` | Firestore on page hide | marks a closed tab | yes | sign-out | stays |
| Local storage | `repentitor.marks.<uid>` | `<APP_ORIGIN>` | `app/src/learner/marks.ts` | delta sync watermarks | yes | sign-in, from code. Not measured: the review site ran newer code than the production rules of v0.2.0, so one read was denied and the app skipped the write. | removed |
| Local storage | `repentitor.reportsSeen.<uid>` | `<APP_ORIGIN>` | `app/src/reports/seen.ts` | the seen count and time of report answers on this device | yes | sign-in, from code. Not measured | removed |
| Local storage | `repentitor.refreshToken` | `<APP_ORIGIN>` | `app/src/auth/firebase-auth.ts` | a copy of the refresh token, to ask for the account state after the SDK drops the user at a cold start | yes, it carries the sign-in refusal | sign-in, from code. Not measured | removed |
| Local storage | `repentitor.unsynced` | `<APP_ORIGIN>` | `app/src/offline/unsynced.ts` | count of answers not uploaded yet | yes | transient during the session | removed at 0 |
| Local storage | `repentitor.perf` | `<APP_ORIGIN>` | `app/src/perf/opt-in.ts` | the opt-in choice | yes, it records the choice | opt-in | removed |
| Local storage | `repentitor.storageConsent` | `<APP_ORIGIN>` | `app/src/boot/` | records the storage answer | yes, it records the choice | first launch, from code. Not measured | stays. A withdrawal removes it. |
| Local storage | `@firebase/performance/config`, `@firebase/performance/configexpire` | `<APP_ORIGIN>` | Performance Monitoring SDK | cached sampling config | no, opt-in only | opt-in | removed. An opt-out removes them too. |
| Local storage | `repentitor.push` | `<APP_ORIGIN>` | `app/src/push/register.ts` | the push id and its uid | yes, with reminders on | reminders on, from code. Not measured | removed after `unregister()` succeeds |
| Local storage, session storage and IndexedDB | `__sak` (local, session and in `firebaseLocalStorageDb`, transient) | `<APP_ORIGIN>` | Firebase Auth | storage availability probe | yes | transient | removed at once |
| Local and session storage | `rc::a` (local), `rc::b` and `rc::c` (session), `rc::d-<time>` and `rc::f` (transient) | `www.google.com` frame, partitioned under `<APP_ORIGIN>` | reCAPTCHA anchor frame | reCAPTCHA signals | yes, part of App Check | first load | `rc::a` stays |
| Local and session storage | numeric keys and `__sak` (local and session, transient) | `<APP_DOMAIN>` frame | Firebase Auth iframe | sign-in handshake | yes | sign-in | removed |
| Local and session storage | `firebase:oauthHelperState` and `firebase:sessionId:<apiKey>:[DEFAULT]` (session), numeric keys and `__sak` (local and session, transient) | `<APP_DOMAIN>` in the popup | Firebase Auth handler | popup sign-in state | yes | sign-in | gone when the popup closes |
| Session storage | `sessionPrivateKey`, `accessTest`, `prfOutputChecksum`, `prfOutputHash` | `accounts.google.com` in the popup | Google sign-in page | Google's own | Google's own | sign-in | gone when the popup closes |
| Session storage | `sessionPrivateKey`, `accessTest` (transient) | `accounts.google.com` in the code client popup | Google consent page | Google's own | Google's own | Doc link consent | gone when the popup closes |
| Session storage | `repentitor.blocked` | `<APP_ORIGIN>` | `app/src/auth/firebase-auth.ts` | carries the blocked account message across the reload of a forced sign-out | yes, it carries the sign-in refusal | forced sign-out of a blocked account, from code. Not measured | set at the forced sign-out. The next start of the tab removes it. |
| IndexedDB | `firebaseLocalStorageDb` | `<APP_ORIGIN>` | Firebase Auth | signed-in user and tokens | yes | first load | database stays, user entry removed |
| IndexedDB | `firestore/[DEFAULT]/<PROJECT_ID>/main` | `<APP_ORIGIN>` | Firestore persistent cache (`app/src/boot/boot.ts`) | offline lessons, progress and the write queue | yes | sign-in | removed |
| IndexedDB | `firebase-app-check-database` | `<APP_ORIGIN>` | App Check | cached App Check token | yes, per ADR 0010 | first load | stays |
| IndexedDB | `firebase-heartbeat-database` | `<APP_ORIGIN>` | Firebase SDK | dates of SDK use and the SDK version string, sent as a header with Firebase requests. No identifier. The app cannot turn it off. | no, it needs consent per ADR 0025 | after accept, from code. Not measured | stays. A withdrawal deletes it. |
| IndexedDB | `firebase-installations-database` | `<APP_ORIGIN>` | Firebase Installations, pulled in by Performance Monitoring and by FCM (`app/src/push/register.ts`) | installation ID for Performance Monitoring and the push id | yes while reminders are on. Otherwise no, opt-in only | opt-in | deleted after `unregister()` succeeds and `repentitor.push` is gone. An opt-out deletes it only while `repentitor.push` does not exist. |
| IndexedDB | `firebase-messaging-database` | `<APP_ORIGIN>` | FCM | the FID registration and its refresh time | yes, with reminders on | reminders on, from code. Not measured | the registration entry is removed by `unregister()` |
| Cache Storage | `workbox-precache-v2-<APP_ORIGIN>/` | `<APP_ORIGIN>` | Workbox service worker (`app/src/sw.ts`) | precached app shell | yes | first load | stays |
| Service worker | `sw.js`, scope `/` | `<APP_ORIGIN>` | `app/src/sw.ts` | offline shell, update prompt and push notifications | yes | first load | stays |
| Push subscription | the subscription of the service worker | the push service of the browser | FCM, through `pushManager.subscribe` on the service worker | delivers reminders | yes, with reminders on | reminders on, from code. Not measured | stays |

## Playwright paths

This section writes the Playwright paths of the [Exit checks](#exit-checks) table, apart from the Closed registration path.
The Sign-in and registration PR writes that path, because two of the [Open checks](#open-checks) run it.
That PR also adds Playwright and the `test:e2e` script, because it writes the first path.
Playwright paths run on the Auth, Firestore and Functions emulators through `npm run test:e2e`.
The [Quality gates stage](../roadmap.md#stage-13-quality-gates) makes them a CI gate, per its [stage spec](quality-gates.md#e2e-job).

## iOS Simulator screenshots

[DESIGN.md](../../DESIGN.md#viewport) says when a phone layout change needs iOS Simulator screenshots.
The script [`tools/simulator-screenshots.mjs`](../../tools/simulator-screenshots.mjs) takes one screenshot per model and view.
The models, in the order of `MODELS` in the script:

- iPhone 17 Pro
- iPhone SE (3rd generation)
- iPhone 18 Pro Max

### Run

- Command: `npm run screenshots:ios -- --url <base>`. Run it as an unsandboxed call, because `simctl` fails inside the Claude Code Bash sandbox.
- `<base>` is the URL of a local build or of the review site. The review site host stays out of git.
- `--view <name>=<path>` adds a view and can repeat. The default view is `start=/`.
- Each model uses its own device, named `<model> screenshots`.
- The PNG files go to `.superpowers/ios-screens`, which git ignores. `--out <dir>` changes the folder.
- Screenshots of the review site can show production data, so they never go to `docs/screenshots/`.

### Simulator limits

- At most one simulator is booted on the machine, across all sessions.
- Check for a booted device before a boot. Wait while another session uses one.
- Use only the devices of the three models above.
- Only the script creates a device, and only a missing one of these three.
- Never turn on VoiceOver in a simulator.

### Probe of 2026-12-16

The probe ran on the iOS 27.2 Simulator with the device booted headless.

- `simctl openurl` and `simctl io screenshot` work without Simulator.app.
- The first run needs 30 s before the page renders. The script waits 30 s after each open.
- A hand-written `.webclip` bundle in `Library/WebClips` of a shut-down device does not appear on the Home Screen. `simctl listapps` does not list it and `simctl launch` cannot start it.
- simctl has no command that taps, types or shows the keyboard.
- The default run captures Safari pages only. It does not meet the Home Screen app and keyboard condition of DESIGN.md alone.

### Manual steps

The Home Screen app and keyboard condition needs the manual steps of `--wait` mode. The script prompts before each shot.

1. Open `DeviceHub.app` from `/Applications/Xcode.app/Contents/Applications`. The next steps need the screen of the device named `<model> screenshots`. The probe did not run this step.
2. Open the site in Safari on the device.
3. Choose Share, then Add to Home Screen.
4. Open the Home Screen app and sign in inside it.
5. Focus a field and show the software keyboard.
6. Press Enter in the script.

After a change of the manifest or the status bar style, remove the Home Screen app and install it again.

## README

- Screenshots come from the [Playwright paths](#playwright-paths) on the emulator with seeded content, at phone width.
- They live in `docs/screenshots/` and show synthetic data only, per [Other rules](../adr/0011-privacy-and-data-rights.md#other-rules).
- The badge shows the latest `pull_request` run of the `CI` workflow.

## Exit checks

The [App MVP stage](../roadmap.md#stage-4-app-mvp) closed with one check per exit criterion.
This section runs the [Playwright paths](#playwright-paths) and records the results.

| Criterion | Check |
|---|---|
| Mockups and `DESIGN.md` | The owner's approval comment on the design issue and `DESIGN.md` on `main`. |
| Cookie inventory | The table in [Storage inventory](#storage-inventory), the comment on issue #15 and a clean `--check` of the seed script. |
| ADR 0010 follow-up | ADR 0010 has its new status before the version that ships App Check or Performance Monitoring. |
| Fresh account to a first exercise | Playwright at 375 px: the test opens registration in the emulator, signs up, onboards, runs the seed script and answers a first exercise. |
| Closed registration | Playwright: with the field absent, a new sign-up shows the closed message. An account created before signs in. |
| Offline queue | Playwright: offline, answer 3 cards, reconnect. The Admin SDK reads every review log record and entry state the 3 answers wrote. An exercise with a linked item writes 2 records. |
| Sign-out warning | Playwright: offline, answer 1 card, sign out. The dialog shows the count, and "Stay" keeps the cache. |
| `admin` claim | After [Production entry](#production-entry), `tools/set-admin.ts --check` on production prints `admin: true` for the operator's account. |
| Card reaction time | Playwright with CPU throttling 4 times slower: from the answer key to the verdict render, every typed card of the session but the slowest one under the time of [Non-functional requirements](../architecture.md#non-functional-requirements). |
| Impeccable audit | The final `/impeccable audit` output lists no open P0 or P1 finding. |

## Open checks

Each fact below is unconfirmed. The PR that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| An account the Admin SDK creates skips blocking functions | The Closed registration path creates the earlier account that way | The test creates it while registration is open |
| The `REGISTRATION_CLOSED` message reaches the client inside `auth/internal-error` | The Closed registration path | The app shows the closed message for every `auth/internal-error` at sign-up |
| The Admin SDK accepts impersonated Application Default Credentials for Auth and Firestore calls | The first `tools/set-admin.ts --check` | An owner question |
| Repository variables reach the `preview-build` workflow | The first preview of the App shell PR | An owner question |

## Sources

Read on 2026-11-19.

- https://firebase.google.com/docs/auth/extend-with-blocking-functions (7-second response limit, Identity Platform needed, errors reach the client as `auth/internal-error`)
- https://github.com/firebase/firebase-tools/blob/main/src/deploy/functions/services/auth.ts (deploy registers the blocking trigger)
- https://github.com/firebase/firebase-tools/blob/main/src/emulator/auth/operations.ts (the Auth emulator runs `beforeCreate`, not for Admin SDK calls)
- https://firebase.google.com/docs/emulator-suite/connect_auth (the Auth emulator works with the other emulators)
- https://firebase.google.com/docs/auth/admin/custom-claims (claims arrive at sign-in, token refresh or forced refresh)
- https://firebase.google.com/docs/admin/setup (Firebase Authentication rejects user credentials of the default gcloud OAuth client)
- https://docs.cloud.google.com/docs/authentication/use-service-account-impersonation (Application Default Credentials through impersonation, Token Creator role)
- https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider (no rejection before enforcement)
- https://firebase.google.com/docs/app-check/enable-enforcement (enforcement per product in the console)
- https://firebase.google.com/docs/app-check/cloud-functions (`enforceAppCheck` in function code)
- https://docs.cloud.google.com/recaptcha/docs/create-key-website (a listed domain covers its subdomains)
- https://firebase.google.com/docs/hosting/test-preview-deploy (channel host format)
- https://firebase.google.com/docs/reference/js/firestore_.md (`waitForPendingWrites()`, `terminate()`, `clearIndexedDbPersistence()`, no pending write count)
- https://firebase.google.com/docs/reference/js/performance.performancesettings.md (`instrumentationEnabled`, `dataCollectionEnabled`)
- https://webkit.org/blog/14403/updates-to-storage-policy/ (persistence granted by heuristics)
- https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Create_a_standalone_app (`display-mode: standalone`)
- https://vite-pwa-org.netlify.app/guide/prompt-for-update.html (`prompt` is the default `registerType`)
- https://playwright.dev/docs/api/class-cdpsession (CDP sessions only on Chromium)
