# Stage spec: App complete

Status: Approved. It holds the mechanisms of stage "App complete" in [roadmap.md](../roadmap.md#stage-6-app-complete).

The decisions live elsewhere. This file holds the mechanisms behind them and the tests that prove them.

- [ADR 0019](../adr/0019-reminder-schedule.md): the next reminder time in the account and the reminder check.
- [ADR 0011](../adr/0011-privacy-and-data-rights.md): the export and the locations of account data.
- [ADR 0008](../adr/0008-claude-api-cost-guards.md): the report cap and the service state of each function.
- [ADR 0010](../adr/0010-app-check-and-consent.md): the storage rule for the push registration.
- [ADR 0017](../adr/0017-removal-marks.md): removed entries stay out of every set, count and export of cards.
- The [App MVP stage spec](app-mvp.md): the shell, the telemetry counters, the sign-out sequence and the storage inventory that this stage extends.
- The [Data stage spec](data.md): the documents, the write rules and the delta loading.
- The [Parity table](../legacy-app.md#parity): the rows of stage 6 name the features.
- `DESIGN.md`: the look of every view.

Current values are in [parameters.md](../parameters.md).
#261 built "Remove a task and restore it from Profile" in this milestone. It needs no section.

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. Design. No stage 6 view code merges before the owner approves the mockups and `DESIGN.md` holds the new components and views.
2. Navigation.
3. Own words, then Hard entries, then Report form. Progress and Settings have no order between them or against these three.
4. Push registration, after Settings. Reminder function, after Push registration and Progress. Data export, after Navigation. Anki export, after Data export and Own words.
5. Exit checks, after every section above.

- A section that grows past one PR splits into issues, each with its own part of the section.
- Operator steps have no repository files. Each section names its own.
- The hard entries view hosts the Explain and New sentences buttons, and the own word form hosts the word suggestion, of the [Claude integration stage spec](claude-integration.md#order-of-work).

## Design

The Impeccable plugin of [Tooling](../../AGENTS.md#tooling) produces the mockups, as in the [App MVP Design](app-mvp.md#design).

- Mockups cover the My words list and the own word form, the hard entries view with Often confused, the hard entry suggestion and the auto-removal toast.
- They also cover the Progress view, the More popover with the report form, the Settings view with the reminders editor and its permission states, and the Export view.
- Each mockup shows 375 px and desktop width, in the light and the dark theme.
- The owner reviews them. The approval is a comment on the design issue.
- Mockup files are not committed.
- `DESIGN.md` gains the new components and views. It keeps the tokens and rules of stage 4.

## Navigation

- Progress joins the tab bar and the rail as the fourth of five tabs, before Profile, per `DESIGN.md`.
- Library gets the view switch with Lessons, My words and Tricky, per `DESIGN.md`.
- The routes `/progress`, `/library/words`, `/library/tricky` and `/export` replace their "coming later" notice when their section ships. `/sync` keeps it until the [Automation stage](../roadmap.md#stage-8-automation).
- The Data section of Profile gains the rows Settings and Export.
- Navigation adds the route `/settings` with the "coming later" notice until [Settings](#settings) ships.

## Own words

The own word rows of the [Parity table](../legacy-app.md#parity) name the features.

- The My words view lists the learner's own words, newest first, with a search on the native and the English text.
- The own word form asks for the native text, which is required, the English text, an example, a note and up to 3 accepted variants.
- A tap on a word opens the form with its fields. Save edits the word.
- Delete takes two clicks: Delete, then Confirm. It follows [Own word removal](data.md#own-word-removal).
- A word without English stays out of every card set and of the due, new and mastered counts. The own word count of the Training stats line counts every word.
- "Practise own words" starts a session of own word cards. The session mode is `own`.
- An own word card is a vocab card from the native text to the English text, with the accepted variants.

Writes:

- A new word goes to the current word page of [Word pages, hard flags and level](data.md#word-pages-hard-flags-and-level). Its id is a random id of 12 characters of the [entry key](data.md#entry-keys) alphabet.
- An edit and an answer write field paths of the word's own page, `words.{id}` or `items.{id}`.
- The answer path of [Writes across devices](data.md#writes-across-devices) covers `own:` keys. Today it rejects them.
- Delta loading of word pages exists. The loader now builds cards and entry states from them.

## Hard entries

The hard entry rows of the [Parity table](../legacy-app.md#parity) name the features. The rules are in [Entry state](core-logic.md#entry-state).

- This PR builds the More popover of the verdict band, per `DESIGN.md`. [Report form](#report-form) adds its entry later.
- "Mark as tricky" sits in the More popover and in an expanded task row of the lesson view.
- It shows only on an entry with at least one review. On a hard entry it reads "Not tricky".
- The toggle writes `hard: {state, at, auto: false}` with the entry's other fields unchanged.
- After an answer that makes `suggestHard` true, the verdict band shows the suggestion with "Mark as tricky".
- Next declines the suggestion when its whole "Mark as tricky" button was visible above the action row at any moment. It writes `hard: {state: 'off', at: now, auto: false}`. The count of mistakes starts again.
- When the whole button never was visible above the action row, as on a low phone screen, Next writes nothing. The suggestion shows again after the next answer to the task that makes `suggestHard` true.
- When `reviewAnswer` turns a flag off by itself, the app shows the auto-removal toast with the task title.

The hard entries view at `/library/tricky`:

- "Practise tricky" starts a session of the hard entries. The session mode is `hard`.
- The list shows hard entries by marked time, newest first, with the mistakes in their recent answers and a button to unmark.
- Often confused lists up to 12 entries for which `suggestHard` is true, with "Mark as tricky".
- Removed entries appear in neither list.

## Progress

The Progress rows of the [Parity table](../legacy-app.md#parity) name the features. `packages/core/src/stats/` computes every figure. The view only draws it.

| Part | Input | Rule |
|---|---|---|
| KPIs | stats months, entry states | streak, answers today, 7-day accuracy, minutes this week, mastered of total, hard entries |
| Activity calendar | stats months | 18 weeks of `n`, today outlined |
| Weekly accuracy | stats months | 12 weeks, two lines: items from the categories `vocab` and `corr` of `cat`, and grammar from `gram`. A point needs 5 answers in its line and week |
| 7-day forecast | entry states | due entries per day, today with the overdue ones, and the count of new entries |
| Minutes per week | stats months | 12 weeks of `ms` |
| Retention | stored `buckets` | the last 30 days that hold `buckets`, and today from the entry states |
| Weakest lessons and tags | the recent answers of each entry state | share of right answers, at least 6 answers, the 6 weakest of each kind |

- "Practise" on a weak lesson or tag starts a session of up to 15 of its entries, the stalest first, with a bonus for hard entries. The session mode is `weak`.
- A day with `approx` adds the approximate days note.
- Each chart mark has a tooltip, per `DESIGN.md`.
- Charts are own SVG, per [ADR 0004](../adr/0004-react-vite-pwa.md#decision).
- Older stats months come from the cache, per [Delta loading](data.md#delta-loading).

The forecast also feeds the reminder:

- Each write of `stats/summary` adds `forecast`, the 7 due counts of the forecast from the day of `at`.
- `statsSummarySchema` gains `forecast` as an optional tuple of 7 non-negative integers. The generated rules list grows with it.
- An older build writes the summary without `forecast`.
- `schemaVersion` stays 1, because no build reads the summary back. The loader drops it.

## Report form

The report form row of the [Parity table](../legacy-app.md#parity) names the feature. The rules are in [Report counters](data.md#report-counters).

- "Report an error" sits in the More popover of the verdict band and in an expanded task row of the lesson view.
- The form offers 6 reasons from `REPORT_REASONS` in `packages/core/src/store/report.ts`: `accept`, `wrong-answer`, `nonsense`, `explain`, `app` and `other`.
- The default is `accept` after a `wrong` verdict and `nonsense` otherwise.
- A comment is optional. Its cap is in [Report text caps](../parameters.md#project-limits).
- The snapshot is the target's content: the item, the exercise or the own word.
- A report from the lesson view has `userAnswer` and `verdict` set to `null`.
- Submit commits one batch: the report and the raise of both counters.
- With `openReports` at the cap the form shows the cap notice, and Submit is disabled.
- A queued report that the rules reject shows a toast when the write fails.
- Each report adds 1 to the `reports` counter of [Telemetry counters](app-mvp.md#telemetry-counters).
- Until the [Error reports stage](../roadmap.md#stage-15-error-reports), every report stays `open`.

## Settings

The view at `/settings` holds the reminders editor and the Performance Monitoring opt-in of [Client errors and performance](app-mvp.md#client-errors-and-performance). The opt-in leaves Profile.

The reminders editor:

- It edits `reminders.on`, the weekdays and the time. The time steps as in the [Reminder check](../parameters.md#project-limits).
- On with no weekday is refused with a message.
- Save writes the whole `reminders` map with `language`, the current UI language, and `nextAt`.
- `nextReminderAt(reminders, timezone, now)` in `packages/core/src/reminders/next.ts` computes `nextAt`. Off removes `nextAt`.
- The editor shows the next reminder from `nextAt`, in the account timezone.
- Until the [Push registration](#push-registration) PR, the switch is disabled with the reason, as in a build without the key.
- A UI language save in Profile also rewrites `reminders.language` while reminders are on.
- The app changes `timezone` only at onboarding, so `nextAt` never follows a timezone change.
- `accountSchema` gains `reminders.language` and `reminders.nextAt`, both `exactOptional`. Onboarding writes `reminders` without them.
- The app reads the account without the schema, so an older build is unaffected.

## Push registration

The push setup of FCM. It follows #234, which records the storage inventory table.

The operator sets it up once:

1. Generate the Web Push certificate key pair in the Cloud Messaging settings of the Firebase console.
2. Set the repository variable `FCM_VAPID_KEY` to its public key.
3. Grant `functions-runtime` the role `roles/firebasecloudmessaging.admin`.

- The build reads the key as `VITE_FCM_VAPID_KEY` from that variable, as it reads the reCAPTCHA site key.
- A build without the key shows the reminders switch disabled with the reason.

The service worker:

- `vite-plugin-pwa` moves to the `injectManifest` strategy with `app/src/sw.ts`.
- `globPatterns` and `globIgnores` move to the `injectManifest` options unchanged.
- The worker precaches the shell and serves `index.html` for navigations, as the generated worker does today.
- It keeps the update flow of the [App shell](app-mvp.md#app-shell). It activates only on the reload notice, as `app/build.test.ts` checks.
- Its own `push` listener shows the `notification` of the payload as a notification on every push. It does not import `firebase/messaging/sw`.
- The FCM worker SDK skips the notification while a window of the app is visible. iOS revokes a subscription after a push without a notification.
- Its `notificationclick` handler opens `/#/training`.

The app:

- This PR adds the permission step to the reminders switch of [Settings](#settings). A refused permission keeps reminders off and says how to allow it.
- It loads `firebase/messaging` only when the learner turns reminders on, at a start with reminders on, or when sign-out or the signed-out start cleanup finds `repentitor.push`.
- Permission is asked from the tap on the switch.
- It registers with `register()` and the worker registration, and gets the installation id from `onRegistered()`.
- It adds that id to `accounts/{uid}.pushTokens` with `arrayUnion()`. The local storage key `repentitor.push` keeps the id with the uid.
- A changed id at a later start replaces the stored one with `arrayRemove()` and `arrayUnion()`.
- A registration with no `repentitor.push` key, or with the key of another uid, calls `deleteInstallations()` first. A previous account's id on the device then stops working.
- Sign-out removes the id with `arrayRemove()` before the wait of [Offline follow-ups](app-mvp.md#offline-follow-ups), then calls `unregister()`.
- The signed-out start cleanup of [Offline follow-ups](app-mvp.md#offline-follow-ups) calls `unregister()` when `repentitor.push` exists. FCM then rejects the id, and the reminder function removes it from the old account.
- Sign-out and the cleanup remove `repentitor.push` only after `unregister()` succeeds. The next signed-out start tries again.
- This PR adds the FCM databases, the push subscription and the local storage key of the id to the table of [Storage inventory](app-mvp.md#storage-inventory). They are strictly necessary for reminders the learner turned on.

## Reminder function

The scheduled function `reminders` implements [ADR 0019](../adr/0019-reminder-schedule.md). Its schedule and limits are in [Project limits](../parameters.md#project-limits).

1. It reads `platform/config`. In `hardStop` it exits with no push and no write, per [ADR 0008](../adr/0008-claude-api-cost-guards.md#service-state).
2. It queries `accounts` for `reminders.nextAt` up to now, in pages of 100.
3. Per account it reads `learners/{uid}`. When it is absent, the account is skipped with no write.
4. It sends nothing in `maintenance`, for a `nextAt` older than the stale reminder limit or when today holds answers.
5. Otherwise it sends one push to every id of `pushTokens`.
6. One transaction re-reads the account and writes the next `nextAt` and the removal of each id that FCM rejected as not registered.
7. When `reminders.on`, `time` or `days` changed since the query, the transaction writes only the removals. The learner's save already set `nextAt`.

- "Today" and the streak come from the stats months of the account timezone, per [Day boundary](data.md#day-boundary).
- It reads one stats month per month the streak spans, back to the first month with a day without answers.
- The due count is the sum of `forecast` up to today's offset from the day of `at`. Without `forecast`, or after 7 days, it is `due`.
- The hard count is `hard` of `stats/summary`.
- So a push costs 3 reads after the query plus one per stats month: the learner document, the summary and the re-read of the transaction.
- The push names the streak, due entries and hard entries. It names no new entries.
- Push texts come from the app catalogs in `reminders.language`, then `en`, per [UI languages](../architecture.md#ui-languages). The function bundles the push keys of `app/src/i18n/`.
- Every write is an update, so the function never creates `accounts/{uid}`.
- A push while the app is open shows as a notification too, per [Push registration](#push-registration).

The operator sets it up once:

1. Enable the Cloud Scheduler API.
2. Grant the production deploy account `ci-deploy` of the [Delivery stage spec](delivery.md#workload-identity-federation) the role `roles/cloudscheduler.admin`, so the deploy creates the job.
- One log line per run holds the counts of sent, skipped and failed pushes, and no text.

## Data export

The export follows [Backups and export](../adr/0011-privacy-and-data-rights.md#backups-and-export).

- `ACCOUNT_LOCATIONS` in `packages/core/src/store/` lists every location of account data of ADR 0011, with how each is found: a path, a collection or a query on `uid`, `subjectUid` or `actorUid`.
- The list adds `removed` of [ADR 0017](../adr/0017-removal-marks.md), which ADR 0011 predates.
- The list adds `grants/{uid}` of [ADR 0024](../adr/0024-learner-grant-for-doc-reads.md), which ADR 0011 predates.
- A location may name secret fields. The export leaves them out of the documents it returns. The grant location names `token`, so the export holds `createdAt` and no ciphertext.
- The callable `exportData` reads each location for the caller's uid.
- A location whose writer ships in a later stage, such as `auditLog`, gives an empty result.
- It also returns the Auth record: uid, email, display name, providers and the creation and last sign-in times.
- The result is `{format: 'repentitor-export', version: 1, exportedAt, auth, documents}`. `documents` maps each full path to its data. Timestamps become ISO strings.
- It works in every service state but runs no model call, per [ADR 0008](../adr/0008-claude-api-cost-guards.md#service-state).
- `enforceAppCheck` is false until the [Platform stage](../roadmap.md#stage-9-platform), as for `clientError`.
- It counts calls per uid in instance memory. Over the export rate limit it returns `resource-exhausted`.
- Its limits and rate are in [Project limits](../parameters.md#project-limits).
- Operator step: grant `functions-runtime` the role `roles/firebaseauth.viewer`.

The Export view at `/export`:

- "Download all my data" calls `exportData` and downloads `repentitor-export-{YYYY-MM-DD}.json`.
- "Show as text" puts the same file in a read-only text area with Copy. It is the fallback where a download fails.
- Export needs a connection. Offline the button is disabled with the reason.

## Anki export

The Anki export row of the [Parity table](../legacy-app.md#parity) names the feature.

- The Export view lists the lessons and My words with checkboxes. The file comes from the cached content, with no function call.
- `ankiText` in `packages/core/src/export/` writes a tab-separated file with the headers `#separator:tab`, `#html:true`, `#deck:RepENtitor` and `#tags column:3`.
- One line per item or own word: front, back and tags. Removed entries are left out.
- The front is the native side. A correction adds its cloze or wrong sentence.
- The back is the answer in bold, then the context or the full sentence, then the note.
- Tags: `repentitor::{lessonId}` or `repentitor::own`, `type::{kind}`, `source::{source}` and `tag::{tag}` per lesson tag. Each run of whitespace inside a lesson tag becomes one `_`.
- Text is HTML-escaped. Tabs and line breaks become spaces.
- The file is `repentitor-anki.txt`, with the download and "Show as text" of [Data export](#data-export).

## Telemetry

- `sessions.{mode}` of [Telemetry counters](app-mvp.md#telemetry-counters) gains the modes `own`, `hard` and `weak`. Each ships with its section.
- `telemetrySchema` in `packages/core/src/store/entry.ts` checks the modes as an enum. The Navigation PR changes it to accept any mode key of lower-case letters, so a later mode never breaks a build.
- A build from before that PR fails to parse a stats month with a new mode, and drops the month. It then shows a wrong streak and today, and can write a wrong `streak` to `stats/summary`.
- No month data is lost, because the next write is a merge. The next start of an updated build recomputes the summary.
- `reports` starts counting with [Report form](#report-form).

## Tests

Each stage 6 row of the [Parity table](../legacy-app.md#parity) has a test, plus the two stage 1 rows whose prompt and toast ship in [Hard entries](#hard-entries).

- A row of a view has a component test. A row of the reminder function, the reminder status and the study reminder job, has the `reminders` emulator tests below.
- Each test file has a top `describe` title that quotes the start of its Feature cell, so a search finds the test of a row.
- The "Remove a task and restore it from Profile" row uses the tests of #261.
- Each bullet of this section ships with the section that holds its mechanism.

Unit tests in core:

- Each Progress figure on a synthetic month of the `Europe/Berlin` time zone, with a day of `approx`.
- `nextReminderAt` across a daylight saving change, a week with one day and each time step.
- `ankiText` escaping, tags and the left-out removed entries.
- Every path builder of `packages/core/src/store/paths.ts` that takes a uid is in `ACCOUNT_LOCATIONS`. A new collection without a location fails it.

Emulator tests:

- `exportData` returns a document from every location of `ACCOUNT_LOCATIONS` for its uid, and none of another uid.
- `reminders` sends to an account whose `nextAt` has passed and advances it.
- It sends nothing for a day with answers, a stale `nextAt` or `maintenance`, and still advances.
- It writes nothing for an account without `learners/{uid}`.
- It removes an id that the stubbed FCM rejects as not registered, in the same write that advances `nextAt`.
- A learner write of `reminders` between its query and its transaction wins.
- A write of another account field, such as `uiLanguage`, between its query and its transaction does not stop the advance.
- It exits with no write in `hardStop`.

## Exit checks

Each [exit criterion](../roadmap.md#stage-6-app-complete) has one check.

| Criterion | Check |
|---|---|
| Component tests per Parity row | The exit issue lists each view row of [Tests](#tests) with its component test file. The two rows of the reminder function list their emulator tests. Each component test file passes in `npm run check`. Each emulator test file passes in `npm run test:emulator`. |
| The export holds every collection | The `exportData` emulator test and the `ACCOUNT_LOCATIONS` unit test of [Tests](#tests) pass. |
| A reminder in an iOS Home Screen app | The operator turns reminders on in production in an iPhone Home Screen app, and the push arrives. The owner reported it on 2026-12-23 on #459. The report holds no system version and no times. The check does not need them, per the owner's decision on #459. Android is not checked on a phone, per the same decision. |

## Open checks

Each fact below is unconfirmed. The PR that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| After `deleteInstallations()`, FCM rejects the previous installation id as not registered | After the Push registration PR merges and its build reaches the review site, with two accounts | Call `unregister()` before `register()` at the first registration after a sign-in |
| The push event data is JSON that holds the `notification` of the send | The Reminder function PR, with one push to the operator's device | The worker reads the payload as the FCM worker SDK does in `getMessagePayloadInternal` |
| The deploy creates the Cloud Scheduler job with `roles/cloudscheduler.admin` | The first production deploy of `reminders` | Add the role that the error names |
| The callable response holds an export of the operator's size, about 11 MiB | The first export of the operator's account after the legacy import of [Cutover](../migration.md#cutover) | The app calls `exportData` once per location and joins the results |
| A download link works in an iOS Home Screen app | The Data export PR, on an iPhone | "Show as text" is the path on iOS |
| `roles/firebasecloudmessaging.admin` lets the runtime account send with `sendEachForMulticast` and `fids` | The Reminder function PR, with one push to the operator's device | An owner question |

## Sources

Read on 2026-11-30.

- https://firebase.google.com/docs/reference/js/messaging_.md (`register()`, `onRegistered()`, `unregister()`, `getToken()` obsolete)
- https://firebase.google.com/docs/reference/js/messaging_.registeroptions (`serviceWorkerRegistration`, `vapidKey`)
- https://firebase.google.com/docs/cloud-messaging/js/receive (`firebase/messaging/sw` and background messages)
- `node_modules/@firebase/messaging/dist/esm/index.sw.esm.js` of firebase 13.4.0, `onPush` (no notification while a window client is visible)
- https://firebase.google.com/docs/cloud-messaging/js/client (the Web Push certificate key pair)
- https://firebase.google.com/docs/cloud-messaging/manage-tokens (stale registrations and their cleanup)
- https://firebase.google.com/docs/cloud-messaging/error-codes (`UNREGISTERED`)
- https://firebase.google.com/docs/reference/admin/node/firebase-admin.messaging.messaging (`sendEachForMulticast` with up to 500 ids)
- https://firebase.google.com/pricing (FCM at no cost)
- https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ (iOS 16.4, Home Screen apps only, permission from a user gesture)
- https://webkit.org/blog/12945/meet-web-push/ (`userVisibleOnly`, a silent push revokes the subscription)
- https://raw.githubusercontent.com/firebase/firebase-js-sdk/main/packages/messaging/src/internals/idb-manager.ts (`firebase-messaging-database`)
- https://vite-pwa-org.netlify.app/guide/inject-manifest.html (`injectManifest` with an own worker)
- https://firebase.google.com/docs/functions/quotas (2nd gen response of 32 MB)
- https://firebase.google.com/docs/functions/schedule-functions (Cloud Scheduler price per job, not per run)
- https://firebase.google.com/docs/firestore/pricing (a query with no result bills one read)
