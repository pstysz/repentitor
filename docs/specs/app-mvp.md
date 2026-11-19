# Stage spec: App MVP

Status: Draft. It holds the mechanisms of stage "App MVP" in [roadmap.md](../roadmap.md#stage-4-app-mvp).

The decisions live elsewhere. This file holds the mechanisms behind them.

- [ADR 0004](../adr/0004-react-vite-pwa.md): the PWA and its offline follow-ups.
- [ADR 0006](../adr/0006-auth-open-signup-and-admin.md): Google sign-in, the blocking sign-up function and the `admin` claim.
- [ADR 0010](../adr/0010-app-check-and-consent.md): App Check, the cookie rule and the Performance Monitoring opt-in.
- [ADR 0011](../adr/0011-privacy-and-data-rights.md): the minimum age and the logging rule.
- [Stack](../architecture.md#stack): the only list of product technologies.
- [Non-functional requirements](../architecture.md#non-functional-requirements): phone width, card reaction time and offline training.
- [Placeholder shell](delivery.md#placeholder-shell): the build command, the output folder and `version.json` that this stage keeps.
- The [Data stage spec](data.md): the documents, the write rules and the offline cache that the app uses.
- The [Parity table](../legacy-app.md#parity): the rows of stage 4 name the views and their behaviour.

Current values are in [parameters.md](../parameters.md).

## Order of work

Each section below ships in one PR, in this order.

1. Design. No view code merges before the owner approves the mockups and `DESIGN.md` is on `main`.
2. App shell, then Message catalogs.
3. Sign-in and registration, then Admin claim script.
4. Onboarding and profile, then Seeded content.
5. Lessons and search, then Training.
6. Offline follow-ups, Telemetry counters, Client errors and performance, App Check. These four have no order between them.
7. Storage inventory, after App Check and the Performance Monitoring opt-in.
8. README, then Exit checks.

- A section that grows past one PR splits into issues, each with its own part of the section.
- Operator steps have no repository files. Each section names its own.

## Design

The Impeccable plugin of [Tooling](../../AGENTS.md#tooling) produces the mockups.

- Mockups cover sign-in, onboarding, the home view with the latest lesson card and its empty state, the side menu and the drawer.
- They also cover the lesson view with its tabs, a training card of each card type with its verdict panel, the session summary, the review view and the profile.
- They also cover the sign-out warning, the iOS Home Screen instruction and the unsynced answers count.
- Each mockup shows 375 px and desktop width, in the light and the dark theme.
- The owner reviews them. The approval is a comment on the design issue.
- Mockup files are not committed. A private link never enters git, per [Rules](../../AGENTS.md#rules).
- `DESIGN.md` at the repository root holds the palette, the type scale, the spacing scale, the drawer breakpoint and named anti-patterns.
- The dark theme follows the system setting with no toggle, per the visual design row of the [Parity table](../legacy-app.md#parity).

## App shell

The shell replaces the placeholder page of the [Delivery stage spec](delivery.md#placeholder-shell). It keeps `npm run build -w app`, `app/dist` and `version.json`.

- The PR picks the styling, router and accessible primitives libraries, after the mockups. The message catalog library is picked in Message catalogs.
- Each pick takes the newest stable version that supports the React and Vite versions of the app.
- Each pick goes into [Stack](../architecture.md#stack) in the same PR, with its major version in [parameters.md](../parameters.md#models-and-versions).
- `vite-plugin-pwa` writes the web app manifest and a Workbox service worker that precaches the shell.
- A new version shows a "reload" notice and never reloads during a training session.
- The Firebase web config comes from repository variables at build time, never from git, per [Rules](../../AGENTS.md#rules).
- A build with `VITE_EMULATORS=1` connects to the local emulators and skips App Check.
- Routes follow the routes row of the [Parity table](../legacy-app.md#parity). Stage 6 and stage 8 routes show a "coming later" notice.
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
2. Enable the Google provider.
3. Keep the authorized domains of the [Delivery stage spec](delivery.md#review-channel) and add `<APP_DOMAIN>`.

The app signs in with `signInWithPopup` and the Google provider. The sign-in view shows the reCAPTCHA branding text, per [ADR 0010](../adr/0010-app-check-and-consent.md#decision).

`functions/src/auth/before-user-created.ts` holds `beforeUserCreated` from `firebase-functions/v2/identity`, in the region of [ADR 0002](../adr/0002-firestore-location.md#decision).

- It reads `platform/config` with the Admin SDK.
- It admits a sign-up only when `switches.registration` is `open` and `serviceState` is `normal`.
- A missing document, a missing field or a failed read counts as closed.
- A refused sign-up throws `HttpsError` with code `permission-denied`. The app shows the catalog message for closed registration.
- Its timeout and instance limit are in [Project limits](../parameters.md#project-limits).
- `packages/core/src/store/` gets the `platform/config` schema with `serviceState` and `switches.registration`. Both are function fields.

`tools/registration.ts open|closed --project <id>` sets `switches.registration`.

- It runs with the operator's Application Default Credentials, as the Admin claim script does.
- It merges the one field and prints the new value.
- The registration switch of the [Platform stage](../roadmap.md#stage-9-platform) takes over the same field.

The release that ships the first function adds what the [Delivery stage spec](delivery.md#workload-identity-federation) hands to that stage.

- `functions` joins `--only` in the `production` job.
- The production account gets the functions role and `roles/iam.serviceAccountUser` on the runtime account.
- The operator runs that first function deploy by hand once, so the IAM policy of the service agents changes.

## Admin claim script

`tools/set-admin.ts --email <email> --project <id>` sets the `admin` claim of [ADR 0006](../adr/0006-auth-open-signup-and-admin.md#decision).

- It runs with Application Default Credentials from `gcloud auth application-default login` of the operator. It never reads a key file, per [Roles](../architecture.md#roles).
- It merges `admin: true` into the existing claims. A second run changes nothing.
- `--check` prints the uid and the claims and changes nothing.
- It prints no email, per the [logging rule](../adr/0011-privacy-and-data-rights.md#other-rules). The email never enters git.
- The claim reaches the app at the next ID token refresh. The operator signs in again or waits up to the [ID token validity](../parameters.md#vendor-limits).
- This answers the claim script row of [Risks and open questions](../architecture.md#risks-and-open-questions).
  The operator's Google account is also the project owner. Its loss cuts off the project and the claim together, so recovery is the Google account recovery.

The operator's account enters production once:

1. `tools/registration.ts open`.
2. The operator signs in at `<APP_DOMAIN>` and onboards.
3. `tools/registration.ts closed`.
4. `tools/set-admin.ts` with the operator's email, then `--check`.

## Onboarding and profile

A signed-in account without `learners/{uid}` opens onboarding.

- The form asks for the display name, the native language, the CEFR level and the interests. The display name starts as the first word of the Google profile name.
- It also offers the UI language. A choice that differs from the browser language sets `uiLanguage`.
- A required checkbox confirms the [minimum age](../parameters.md#project-limits). Submit stays disabled without it.
- The confirmation is not stored. The consent record of [ADR 0011](../adr/0011-privacy-and-data-rights.md#consent-record) arrives with the [Public launch stage](../roadmap.md#stage-11-public-launch).
- Submit commits the onboarding batch of the [Data stage spec](data.md#onboarding-and-consent). The consent callable is not part of this stage.
- `timezone` comes from `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- `reminders` starts as `on: false`, `time: "19:00"` and every weekday. `pushTokens` starts empty.
- The same batch writes the `onboarded` counter of [Telemetry counters](#telemetry-counters).

The profile view edits the four profile fields and the UI language.
It holds the Performance Monitoring opt-in of [Client errors and performance](#client-errors-and-performance) and the sign-out of [Offline follow-ups](#offline-follow-ups).
The settings view of the [App complete stage](../roadmap.md#stage-6-app-complete) takes over the opt-in.

## Seeded content

The seed script stands in for sync until the [Automation stage](../roadmap.md#stage-8-automation).

- `tools/seed-content.ts --uid <uid>` writes `seed/L01.json` and `seed/H01.json` to `learners/{uid}/lessons/{lessonId}`.
- It parses each lesson with the [lesson schema](core-logic.md#lesson-schema) first.
- It writes with the Admin SDK and sets `updatedAt` to the server time, as sync will. So [Delta loading](data.md#delta-loading) picks the lessons up.
- It refuses to run unless `FIRESTORE_EMULATOR_HOST` is set. Production gets no seeded lessons.
- A second run writes the same documents.
- It writes no source document. The source fields arrive with the Doc link of the [Claude integration stage](../roadmap.md#stage-7-claude-integration).
- The Playwright paths and the README screenshots use it.
- Before the first lesson, the home view shows the empty state of the [Parity table](../legacy-app.md#parity).

## Lessons and search

- The lesson list, the lesson view, its tabs, practice, grammar cards, source chips and CAPS highlighting follow their stage 4 rows of the [Parity table](../legacy-app.md#parity).
- Lessons come from the persistent cache and [Delta loading](data.md#delta-loading).
- Search filters the side menu on the cached lessons. It matches the lesson id, title, topic and item text, case-insensitive. It sends no query to the server.

## Training

- Quick training, review, lesson practice, card types, controls, the verdict panel, relearn, the session summary and Redo wrong follow their stage 4 rows of the [Parity table](../legacy-app.md#parity).
- `buildMix` of the [Session mix](core-logic.md#session-mix) builds the session. `translate` cards stay out until the [Claude integration stage](../roadmap.md#stage-7-claude-integration), per [Cost guards](../architecture.md#cost-guards).
- Core checks each answer and updates the review state, per the [answered card sequence](../architecture.md#one-answered-card). The verdict never waits for a write.
- Writes follow [Writes across devices](data.md#writes-across-devices). Day counters follow [Day counters and summary](data.md#day-counters-and-summary).
- `packages/core/src/hint/` builds the level 1 hint. It is a letter pattern such as `l____ e___`. For `fix` it shows only the words to change or add.
- Choice cards and answered cards offer no hint. A correct answer after a hint has the outcome `hint`, per [Rating](../adr/0012-repetition-algorithm.md#rating).
- The review view shows the interval histogram of [Stats](core-logic.md#stats) instead of the box distribution.

## Offline follow-ups

The follow-ups of [ADR 0004](../adr/0004-react-vite-pwa.md#consequences).

- Unsynced answers count: the app counts answer writes whose promise has not resolved. The side menu shows the count when it is above 0.
- The count is kept in local storage. After a reload the app shows the stored count until `waitForPendingWrites()` resolves, then 0.
- Sign-out with pending writes: sign-out first awaits `waitForPendingWrites()` for at most 2 s.
  If it has not resolved, a dialog names the count. "Stay" is the default. "Sign out anyway" goes on.
- Sign-out then terminates Firestore, clears the persistent cache and signs out, per the [Offline cache](data.md#offline-cache).
- Persistent storage: after onboarding the app calls `navigator.storage.persist()` once if `navigator.storage.persisted()` is false.
- iOS Home Screen: on iOS outside a Home Screen app, a card explains how to add the app and why.
  The reasons are the 7-day storage deletion and push. Its dismissal is kept in local storage.

## Telemetry counters

The counters follow option 9 of [ADR 0007](../adr/0007-data-model.md#decision). The app writes its own day counters, and a scheduled function sums them later.

They live in `stats/{YYYY-MM}` under `days.{DD}.telemetry`:

| Counter | Counts | Written by |
|---|---|---|
| `onboarded` | 1 on the onboarding day | this stage |
| `sessions.{mode}` | finished sessions. `mode` is `quick`, `review`, `random`, `lesson` or `redo` | this stage |
| `answers.{cardType}.{outcome}` | answers. `cardType` and `outcome` are the core `CardType` and `Outcome` values | this stage |
| `hints.l1` | level 1 hints shown | this stage |
| `hints.l2` | level 2 hints shown | the [Claude integration stage](../roadmap.md#stage-7-claude-integration) |
| `ask` | "ask Claude" calls | the [Claude integration stage](../roadmap.md#stage-7-claude-integration) |
| `reports` | reports created | the [App complete stage](../roadmap.md#stage-6-app-complete) |

- A session counts when it ends by End or by its last card. A route change that ends it does not count.
- Writes are `increment()` in the flush of [Day counters and summary](data.md#day-counters-and-summary).
- The funnel steps are the Auth sign-up time, `onboarded`, the first day with answers and the first finished session.
- `storedDaySchema` in `packages/core/src/store/entry.ts` gains the `telemetry` map. `npm run rules:generate` updates the rules.
- `schemaVersion` stays 1, because no client build has written stats yet.
- The daily platform sum and the Telemetry tab are outside this stage, per [Functions](../architecture.md#functions).

## Client errors and performance

The client handler follows [Observability](../architecture.md#observability).

- `window.onerror`, `unhandledrejection` and a React error boundary feed one handler.
- It sends the message, the stack, the route without its query and the version to the callable `clientError`.
- It sends no profile value and no lesson or answer text, per the [logging rule](../adr/0011-privacy-and-data-rights.md#other-rules).
- It sends at most the client errors per page load of [Project limits](../parameters.md#project-limits), each distinct message once.
- `clientError` needs a signed-in account. An error before sign-in stays in the browser console.
- It writes one structured log entry that Error Reporting groups as an error event.
- It counts calls per uid in instance memory. Over the client error rate limit it returns without a log entry.
- It refuses calls in `hardStop`, per [Functions](../architecture.md#functions). It caches `platform/config` for 60 s.
- Its timeout and instance limit are in [Project limits](../parameters.md#project-limits).

The Performance Monitoring opt-in follows [ADR 0010](../adr/0010-app-check-and-consent.md#decision).

- The profile toggle is off by default. Its value is kept in local storage on the device.
- Turning it on imports `firebase/performance` dynamically and initializes it.
- Turning it off disables data collection at once. The SDK stops loading at the next start.

## App Check

App Check runs in monitor mode, per the [ADR 0010 follow-up](../adr/0010-app-check-and-consent.md#consequences).

The operator sets it up once:

1. Create a score-based reCAPTCHA Enterprise key for `<APP_DOMAIN>` and the default Hosting domains.
2. Register the web app in App Check with that key and the [App Check token TTL](../parameters.md#project-limits).
3. Leave enforcement off for Firestore and Cloud Functions.

- The site key reaches the build from a repository variable.
- The app calls `initializeAppCheck` with `ReCaptchaEnterpriseProvider` and token auto-refresh, before it uses Firestore or Functions.
- The App Check metrics in the Firebase console show the share of verified requests.
- Enforcement is the "Full App Check" of the [Platform stage](../roadmap.md#stage-9-platform).
- Emulator builds skip App Check.

## Storage inventory

The inventory is the follow-up of [ADR 0010](../adr/0010-app-check-and-consent.md#consequences).

- It runs on the `review` channel of the [Delivery stage spec](delivery.md#review-channel), in a fresh Chromium profile.
- It covers the first load, sign-in, the Performance Monitoring opt-in and one training session.
- Production has no seeded lessons, so the training session part runs on the emulator build. Both runs use the same app build.
- It records every cookie, local storage key, session storage key, IndexedDB database, Cache Storage cache and service worker, with its domain.
- Each row names what sets it, its purpose and whether it is strictly necessary.
- The table goes into this section. The same PR updates the status of ADR 0010, per its follow-up.
- A comment on issue #15 links the table.
- The release PR that first ships App Check or Performance Monitoring to production merges after this PR.

## README

- Screenshots come from the Playwright paths on the emulator with seeded content, at phone width.
- They live in `docs/screenshots/` and show synthetic data only, per [Other rules](../adr/0011-privacy-and-data-rights.md#other-rules).
- The badge shows the `CI` workflow on `main`.

## Exit checks

Each [exit criterion](../roadmap.md#stage-4-app-mvp) has one check.
Playwright paths run on the Auth, Firestore and Functions emulators through `npm run test:e2e`.
The [Quality gates stage](../roadmap.md#stage-13-quality-gates) makes them a CI gate.

| Criterion | Check |
|---|---|
| Mockups and `DESIGN.md` | The owner's approval comment on the design issue and `DESIGN.md` on `main`. |
| Cookie inventory | The table in [Storage inventory](#storage-inventory) and the comment on issue #15. |
| ADR 0010 follow-up | ADR 0010 has its new status before the release that ships App Check or Performance Monitoring. |
| Fresh account to a first exercise | Playwright at 375 px: the test opens registration in the emulator, signs up, onboards, runs the seed script and answers a first exercise. |
| Closed registration | Playwright: with the field absent, a new sign-up shows the closed message. An account created before signs in. |
| Offline queue | Playwright: offline, answer 3 cards, reconnect. The Admin SDK reads 3 review log records and the entry states. |
| Sign-out warning | Playwright: offline, answer 1 card, sign out. The dialog shows the count, and "Stay" keeps the cache. |
| `admin` claim | `tools/set-admin.ts --check` on production prints `admin: true` for the operator's account. |
| Card reaction time | Playwright with CPU throttling 4 times slower: from the answer key to the verdict render, under the time of [Non-functional requirements](../architecture.md#non-functional-requirements). |
| Impeccable audit | The final `/impeccable audit` output lists no open P0 or P1 finding. |

## Open checks

Each fact below is unconfirmed. The PR that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| The Auth emulator runs `beforeUserCreated` | The Closed registration path | An emulator test calls the handler directly |
| An account the Admin SDK creates skips blocking functions | The Closed registration path creates the earlier account that way | The test creates it while registration is open |
| `firebase deploy` registers the blocking function with Identity Platform | The first function deploy | The operator registers it in the console |
| Admin SDK Auth calls work with user ADC | The first `tools/set-admin.ts --check` | Set a quota project with `gcloud auth application-default set-quota-project` |
| `signInWithPopup` works in an iOS Home Screen app | A sign-in on an iPhone Home Screen app from the `review` channel | `signInWithRedirect` |
| Repository variables reach the `preview-build` workflow | The first preview of the App shell PR | An owner question |
| The functions role of the production account covers the deploy | The first `production` run with `functions` | Add the role that the error names |

## Sources

- https://firebase.google.com/docs/auth/extend-with-blocking-functions (blocking functions, Identity Platform)
- https://firebase.google.com/docs/auth/admin/custom-claims (claim propagation)
- https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider (provider setup)
- https://firebase.google.com/docs/app-check/monitor-metrics (metrics before enforcement)
- https://firebase.google.com/docs/reference/js/firestore_.md#waitforpendingwrites (pending writes)
- https://firebase.google.com/docs/perf-mon/disable-sdk (opt-in)
- https://vite-pwa-org.netlify.app/guide/ (manifest, Workbox precache, update prompt)
- https://playwright.dev/docs/api/class-cdpsession (CPU throttling through CDP)
