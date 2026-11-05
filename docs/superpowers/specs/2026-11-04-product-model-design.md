# Product model design

Historical design record. Current decisions live in `docs/architecture.md` and `docs/adr/`. ADR numbers here predate the 2026-11-05 renumbering.

Started 2026-11-04. Status: approved by the owner on 2026-11-04. ADRs are the source of truth for decisions and numbers. It revises the product assumptions of
`2026-11-03-harness-design.md` Part C and of every document that rests on them.

## Intent

RepENtitor turns a learner's lesson notes into tailored English practice. The notes are a tutor's
live record of a spoken lesson: corrections, remarks and emphasised phrases. The first design
assumed one learner on a private instance. The app is now a public service. Anyone can sign up,
connect their own lesson notes and practise. One operator runs the platform and pays for the
model.

## Scope of this document

- It sets the product model that every document of the repo must follow.
- The harness PR applies it to the docs, the plan and the stage scopes. It builds no product code.
- Each stage later gets its own spec and plan from this model.

## Goals

- A stranger can sign up, configure a profile, connect a Google Doc and reach a first exercise
  without help.
- Exercises reflect what the tutor marked as worth practising, and fit the learner's profile.
- The operator controls cost, abuse and accounts from an admin panel.
- The app works in a browser and as an installed app on Android and iOS.
- The lesson source is replaceable without changes to the pipeline or the app.
- Lesson content, progress, profile and settings are stored in the EU. Account data lives in the US.
- Anthropic stores text sent to the model in the US. Inference may run in any geography.
- Personal data never reaches the repo or GitHub issues.

## Non-goals

- Native store apps. The PWA covers phones.
- Tutor accounts, tutor views or shared classes.
- Payments, plans or subscriptions.
- Target languages other than English.
- Roles other than learner and admin.
- Lesson sources other than a Google Doc link in the first version.

## Anti-goals

- Model spend above the global budget, for any reason.
- A feature that works only with the operator's own notes format.
- A UI string hard-coded in a component.
- A learner's text copied into a GitHub issue, a log line or a commit.
- Reuse of the legacy app's look. The behaviour is the reference, the visual design is new.

## Users and roles

| Role | Who | How the role is granted |
|---|---|---|
| Learner | anyone who signs up | self sign-up |
| Admin | the operator | an `admin` custom claim set once by a `tools/` script |

The operator also uses the app as a learner, on the same account.

## Sign-up and onboarding

1. The visitor opens `<APP_DOMAIN>` and signs up with email and password, or with Google.
2. Email and password accounts verify the address. Model features stay off until it is verified.
3. A consent step accepts the terms and the privacy policy. The minimum age is 16.
4. The profile step collects the fields in "Learner profile".
5. The source step takes a Google Doc link and shows the service account address to share with.
6. The first sync runs. The learner sees progress and then the lesson list.
7. The model suggests a level from the imported lessons and homework. The learner accepts it or
   picks another.
8. The learner starts a first training session.

Registration can be closed by the admin, and closes itself at 80% of the global budget. A closed
registration rejects new accounts in a blocking Auth function.

## Learner profile

The learner fills and edits the profile in a Profile tab. The model reads it to tailor exercises.

| Field | Use |
|---|---|
| display name | greetings and example sentences |
| origin (country or region) | example sentence context |
| native language | language of generated explanations, any language the model supports |
| level | CEFR level `A1`, `A2`, `B1`, `B2`, `C1` or `C2`, the difficulty of generated exercises |
| timezone | reminders and day boundaries for streaks |
| interests | topics of generated sentences |
| UI language | `en` or `pl` |
| reminder time and days | push reminders |

Learner fields (display name, origin, native language, level, interests) live in `students/{uid}`.
Timezone, UI language and reminders live in `users/{uid}`.
Only the owner writes either, and functions read both with the Admin SDK.

## Learner profile: level

The level is chosen from the fixed CEFR list, never typed. One model call suggests it with a
one-line reason after the first import. A "Suggest my level" button in the Profile tab
repeats the estimate on recent sections, within the learner's limits. The suggestion never
overwrites the level without the learner's choice.

## Languages

- The target language is English only.
- The UI ships in English and Polish from a message catalog. A new UI language is a new catalog
  file, with no component changes.
- The default UI language follows the browser, and the profile overrides it.
- Generated explanations, hints and verdicts use the profile's native language.

## Lesson sources

- A source adapter turns any input into a common `SourceDocument`: text plus metadata.
- Pull adapters fetch on a schedule. Push adapters receive a file or text from the app.
- The first version ships one pull adapter: a Google Doc shared with the runtime service account.
- Planned adapters: Word file upload, pasted text. They need no pipeline change.

## Lesson sources: splitting and linking

- Section splitting is a pluggable strategy per source. The first strategy is today's
  `# Lesson N` and `# HOMEWORK N` headings.
- A second strategy ships in the first version for notes without those headings. One model call
  marks the lesson and homework boundaries. The boundaries are stored, so later syncs reuse them.
- A learner has one source in the first version. The data model allows more.
- One Doc links to one account only. A second account cannot link a Doc that is already linked.
- The owner accepts that a Doc link works as a secret. The app does not prove access beyond it.

## Lesson pipeline

- Sync runs on a schedule and from a "Refresh" button. A check runs every 6 hours.
- `packages/core` splits the source into sections and hashes each one. Only new or changed
  sections go to the model.
- Each changed section is one Messages API call with structured outputs. Input: a versioned
  prompt, the learner profile, the section text and the previous JSON, to keep item ids stable.
- The output is schema-validated before any write. Content is written only by functions.
- The model gives extra weight to phrases in capitals and to phrases with a written explanation.
- It also infers what the lesson practised and adds exercises for it.
- Homework produces new exercises in the style of the homework, or on the same language problem.

## Lesson pipeline: rules

- Sync failures show in the app and in the admin panel.
- The first import takes the 20 most recent sections. The learner loads older ones on demand.
- A profile change does not regenerate existing lessons. New sections and on-demand
  generation use the new profile. The section hash covers only the source text.
- Learner-facing fields that the legacy schema calls `pl` become fields in the learner's native
  language.

## Exercises and training

- Exercise types in the first version: `gap`, `choice`, `fix`, `translate` (write a sentence)
  and `crossword`.
- Crosswords are built by code in `packages/core` from a lesson's vocabulary and clues.
  The model is not called for them.
- Quizzes and other forms are later candidates, behind the same exercise schema.
- Training modes: quick sessions of 5, 10 or 15 minutes, and a session from one lesson or one
  homework.
- An established spaced repetition algorithm schedules reviews. The candidates are FSRS and the
  legacy Leitner boxes. An ADR in the "Core logic" stage picks one.
- The app remembers what was practised, what fails most and what is due.

## Learner tools kept from the legacy app

- Hints in two levels, as in the legacy app: a letter pattern, then a short description.
- "Ask Claude whether my answer is correct" after a check, as in the legacy app.
- Mark an exercise as hard. Hard items return more often.
- Report an error in an exercise, with the legacy reasons and comment field.
- My words: the learner adds own words, with a model suggestion for the translation.
- Progress: streak, today, accuracy by week, minutes, items by review interval.
- Push reminders at a chosen time and on chosen days, in the learner's timezone.
- Export of all own data as JSON.

`docs/legacy-app.md` holds the exact legacy behaviour of each tool.

## Error reports

- A report is a document under the learner's content. A Firestore trigger processes it.
- The model returns a schema-validated patch to the learner's lesson content.
- The learner sees the status and the resolution, as in the legacy app.
- A report that needs a code fix goes to an approval queue in the admin panel.
- The admin creates a GitHub issue from `bug.md` or rejects the report.
- The issue carries only ids, the report category and the exercise type. It never carries the
  learner's text or the lesson content.
- The admin panel lists all reports with their outcome.

## Admin panel

A separate view, visible only with the `admin` claim.

| Function | Behaviour |
|---|---|
| Statistics | daily and weekly active users, new accounts, model requests, cost in total and per user |
| Block user | disables the Auth account and revokes its sessions. Data stays |
| Delete user | deletes the Auth account and all the user's data |
| Registration switch | opens or closes sign-up |
| Costs and limits | cost per user, a per-user limit override, a global switch for model features |
| Models | the model per task class, chosen from the allowlist |
| Reports and sync | all reports with outcomes, the issue approval queue, users whose sync fails |
| Audit log | who, when, what and to whom, for every admin action |
| Health | recent errors, failed syncs, model failures, status of external services |
| Telemetry | onboarding funnel, training modes, exercise outcomes, hint and "ask Claude" use |

Statistics come from counters that functions maintain. The panel never scans all user documents.

## Cost and abuse guards

| Guard | Value |
|---|---|
| Per user | 200 model requests a day, 3 USD a month |
| Admin account | no per-user limits, 10 USD of the global budget reserved |
| Global | 50 USD a month, the hard limit in the Anthropic console |
| Alerts | at 25 and 50 USD |
| Registration | closes itself at 80% of the global monthly budget. It reopens at the start of the next month, unless the admin closed it |
| Over a limit | model features turn off, training on existing exercises continues. `translate` exercises leave the mix |
| Abuse | Firebase App Check, verified email before model use, request size caps, a model allowlist |

## Cost guards: new accounts

| Guard | Value |
|---|---|
| First import | counts toward the monthly cost, not toward the daily request count |
| Import queue | first imports share a pool of 5 USD a day. A drained pool defers imports to the next day, with a message to the learner |
| Sign-ups | at most 20 new accounts a day |
| First 7 days | an account's monthly limit is 1 USD instead of 3 USD |

## Cost guards: Google Cloud

The Anthropic guards do not cap the Firebase bill on Blaze. Budget alerts alone only send email.

| Guard | Value |
|---|---|
| Budget | 20 USD a month for the Google Cloud project, separate from Anthropic |
| At 80% | a budget message on Pub/Sub turns on maintenance mode. Functions reject new requests, sync and reminders pause, and the app shows a banner |
| At 100% | a hard stop: Firestore rules switch to deny-all, schedules pause and functions reject every call. Billing stays attached, so no data is lost. One switch restores service |
| App Check | enforced for Firestore and every function, not only for model calls |

Billing data lags by hours, so the cap is approximate. Hosting keeps serving the static app.
Rejected: detaching billing. Google warns that it can delete resources irretrievably, including
Firestore data.

## Cost guards: enforcement

The operator's Anthropic key is the only key. It lives in Secret Manager. Every model call goes
through a function that checks the limits first and records the cost after. Google Cloud budget
alerts notify but do not stop spending.

Per-account limits do not stop one person with many accounts. The new-account pool, the sign-up
cap and the lower limit of the first week cap that risk at about 5 USD a day.

## Model selection

The function picks the model. The client never sends a model id. A model outside the allowlist
is rejected.

| Task class | Calls | Default model |
|---|---|---|
| Lesson pipeline | section analysis, exercise generation, model split, level suggestion | Claude Sonnet 5.5 |
| Interactive | hints, "ask Claude", sentence grading, explanations, word suggestions | Claude Haiku 5.5 |

- The allowlist holds Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5.
- The admin changes the model per task class in the admin panel. Every change goes to the audit log.
- `platform/config` holds the model per task class and the price per model, which the cost
  counters use.
- The golden tests of the "Claude integration" stage run per allowlisted model, so a switch has
  evidence behind it.

## Platforms and delivery

- One React PWA serves the browser, Android and iOS.
- iOS shows push only for an app added to the Home Screen. Onboarding says so on iOS.
- The app is public at `<APP_DOMAIN>`, a domain the operator owns, on Firebase Hosting.
- Auth emails are sent from that domain.
- Offline: training and progress writes work offline. Model features need a connection, and the
  UI says so.

## Observability: logs and errors

- Functions write structured JSON logs to Cloud Logging. Fields: uid, ids, operation, outcome,
  duration. Never names, emails, profile values or lesson text.
- Google Error Reporting groups exceptions from functions and from the client.
- A global error handler in the app sends client errors to a function. The payload holds the
  message, the stack, the app version, the browser and the view. The function logs it to Cloud
  Logging. App Check and a rate limit protect that endpoint.
- Every model call logs the model, input and output tokens, duration, cost, and the schema
  validation result.
- Firebase Performance Monitoring measures load time and network calls in the client.

## Observability: alerts and health

Cloud Monitoring sends every alert by email to the operator. Alerts fire on:

- a function error rate above a threshold,
- sync failures for many learners within an hour,
- model output that fails schema validation,
- Anthropic API errors or rate limits,
- `<APP_DOMAIN>` failing an uptime check,
- the budget thresholds in "Cost and abuse guards".

The admin panel has a Health tab: recent errors, failed syncs, model failures and the status of
Anthropic, Google Docs and FCM calls.

## Observability: product telemetry

- Functions and the app increment aggregated counters in Firestore. There are no per-person
  event logs, no cookies and no third-party analytics.
- Counters cover the onboarding funnel step by step and sessions by training mode.
- They also cover answers by exercise type and outcome, hint use, "ask Claude" use and reports.
- The admin panel shows them next to the statistics.

## Privacy

- The operator is the data controller. The app publishes a privacy policy and terms.
- Firestore and Functions run in `europe-central2`.
- Account data (email, sign-in identifiers) lives in Firebase Authentication in the US.
- Lesson section text and the needed profile fields go to the Anthropic API, which stores them in the US.
- Prompts never carry the email or the uid.
- Logs go to a Cloud Logging bucket in an EU region.
- The privacy policy names Google and Anthropic as processors, the US transfers and the data processing terms.
- Accepting both data processing agreements is a Public launch item.
- A learner can export all data and delete the account. Deletion removes all collections.
- Logs carry uids and ids, never names, emails or lesson text.
- The repo holds synthetic fixtures only.
- The code stays under the MIT license. Terms and the privacy policy govern the service.

## Data model changes

| Path | Holds | Written by |
|---|---|---|
| `users/{uid}` | account settings: UI language, timezone, reminder time and days, push tokens | the owner of the account |
| `students/{uid}` | learner profile: display name, origin, native language, CEFR level, interests | the owner of the account |
| `students/{uid}/sources/{sourceId}` | lesson source link and sync state | functions |
| `students/{uid}/lessons/{lessonId}` | lesson content | functions |
| `students/{uid}/progress/{lessonId}` | review state of one lesson | the owner of the account |
| `students/{uid}/words`, `hard`, `days`, `meta` | as in the legacy app | the owner of the account |
| `students/{uid}/reports/{id}` | error reports | learner creates, functions update |
| `usage/{uid}/...` | model requests and cost counters | functions |
| `platform/config` | registration switch, model switch, limits, model per task class, model prices | admin through a function |
| `platform/stats/...` | aggregated counters | functions |
| `auditLog/{id}` | admin actions | functions |

Onboarding creates `users/{uid}` and `students/{uid}` for the new account, see ADR 0007. Rules need no lookup.
A second learner per account would add a mapping later without moving data.

## Stages: build

| Name | Change from the harness spec |
|---|---|
| Setup | adds Identity Platform, App Check, the domain, the Google Cloud budget topic, a learner-shared Doc read test |
| Core logic | adds the `crossword` type and builder, and the repetition algorithm ADR |
| Data | rules for many learners and the admin claim. Onboarding replaces the `studentId` script |
| App MVP | sign-up, onboarding, profile, EN and PL UI, lessons, training, progress, the client error handler, Performance Monitoring, telemetry counters. It exits on seeded content with a sync stub, because the pipeline arrives in "Claude integration" |
| App complete | my words, hard items, progress, export, reports, reminders in the learner's timezone |
| Claude integration | profile-aware prompts, the model split fallback, the import cap, per-user and global cost guards, model call logs |
| Automation | scheduled sync per learner, reports trigger, sanitized GitHub issues, structured logs, email alerts |

## Stages: platform and launch

| Name | Change from the harness spec |
|---|---|
| Platform | new: admin panel with Health and Telemetry, audit log, account deletion, registration switch, full App Check, uptime check |
| Platform, cost | maintenance mode and the budget hard stop |
| Delivery | unchanged |
| Cutover | the operator's legacy data becomes the first account |
| Public launch | new: domain, privacy policy, terms, open registration, cost monitoring, acceptance of the Google and Anthropic data processing terms |
| Publish the repository | unchanged |

## Documents to update in the harness PR

Every document must agree with this design, finished ones included.

| File | Change |
|---|---|
| `docs/superpowers/specs/2026-11-03-harness-design.md` | decision rows for auth, costs, Doc access, languages. Stages table. Part C ADR list. Deferred table |
| `docs/superpowers/plans/2026-11-04-harness-setup.md` | Tasks 9 to 12, a task for the edits below, a new estimate |
| `AGENTS.md` | project line, UI language rule, data model rule |
| `.claude/rules/data.md` | profile writes by the owner, admin claim, report creation |
| `docs/architecture.md` | rewritten in Task 10 from this design |
| `docs/migration.md` | the legacy data becomes the operator's account. The import accepts the live legacy export by `schemaVersion` and shape, not by its format id |
| `README.md`, `docs/status.md` | public service description, new stage names |
| `seed/profile.json` | a synthetic fixture with `settings` (the `users/{uid}` shape) and `student` (the `students/{uid}` shape) |
| `package.json` | name `repentitor`, `"license": "MIT"` |

## New or changed ADRs

- Open sign-up with email and Google, an `admin` claim, a blocking function for the registration
  switch. Replaces "Google with one `studentId` claim".
- Learner profile owned by the learner, with a suggested CEFR level.
- Cost guards: per user, global, new accounts, Google Cloud hard stop, model per task class.
  Rejected: admin approval of each account, and billing detach.
- Google Doc access: the learner shares the Doc with the runtime service account. One Doc, one
  account. Rejected: a verification code in the Doc and an email match, because the owner accepts
  the link as a secret. Rejected for now: Google Picker with the `drive.file` scope, because
  scheduled sync then needs stored user refresh tokens.
- Section splitting: headings first, a stored model split as the fallback.

## New or changed ADRs: operations

- GitHub issues from error reports after admin approval, with ids only.
- UI languages from a message catalog, explanations in the native language.
- Observability: Cloud Logging, Error Reporting, own client error endpoint, Performance
  Monitoring, email alerts, own telemetry counters. Rejected: Sentry, because it adds a processor.
  Rejected: Google Analytics, because it needs a cookie banner.
- Privacy and data rights: EU location, export, deletion, processors.

## Left to the builder

- The sync interval within "a few hours", the crossword grid algorithm, the catalog library.
- The repetition algorithm, through its ADR.
- The App Check provider for the web.
- Counter shapes for usage and statistics.
- Wording of the privacy policy and terms, reviewed by the operator before launch.

## Open checks for the Setup stage

- The runtime service account can read a Doc that a learner shares with it.
- Blocking Auth functions need Identity Platform. Confirm the free tier covers the expected users.
- Auth emails can be sent from `<APP_DOMAIN>`.
- Test the hard stop on a scratch project: budget message, deny-all rules, paused schedules,
  restore.
- Check whether Performance Monitoring needs a consent banner. If it does, the own client handler
  measures load time instead.
