# Legacy app (claude.ai artifact) – port reference

The new app takes these features as a reference, not as a 1:1 specification, per [Non-goals](architecture.md#non-goals).

Source: `legacy/index.html` (single file, inline JS). Database: artifact DB (document API). Content comes from the tutor's Google Doc (`<GOOGLE_DOC_ID>`), sections `# Lesson N` / `# HOMEWORK N`, no dates.

## Notes
- `legacy/index.html` and `sync/*.md` are sanitized references. Production runs its own copies, so they differ.
- `legacy/index.html` and `sync/*.md` keep the legacy Polish text. They are the only files outside UI locale catalogs with non-English text. The removal of `legacy/index.html` is in [Stage 10: Cutover](roadmap.md#stage-10-cutover).
- Learner runbook: iOS push works only for an app added to the Home Screen.
- `legacy/index.html` is a sanitized copy of version 6 of 2026-11-02. Commit a24ffad of 2026-11-04 brought it to that version. It had not changed as of 2026-11-17.

## Scheduled Claude jobs (current)
- Sync – on a schedule set in the job; prompt `sync/PROMPT.md`.
- Reports – daily 21:00 + triggered by the page after a report is sent; prompt `sync/REPORTS_PROMPT.md`. Fixes lesson content and page code.
- Study reminder – daily 19:00, push. Reads `meta/status`; if `lastDay == today` does nothing, otherwise push with streak / due / hard. Time, days and on/off are changed from the page settings.

## Features (version 6, 2026-11-02)
- Layout: side panel (Quick training, Review, My words, Hard, Progress, Export, search + lesson list, footer → #sync); lesson view in tabs.
- Quick training 5/10/15 min: ~50% SRS items, ~33% grammar, ~17% translations (Claude). Hard items and hard grammar exercises +3 weight, hard translations none.
- Hints: level 1 letter pattern (`l____ e___`; for `fix` only the words to change/add); level 2 English description (sampled, answer words masked). Correct answer after a hint = outcome `typo` (box not promoted).
- Hard items: `hard/{key}` `{state: hard|off, at, auto?, explain?}`. Max interval box 3 (7 days). Suggested after ≥3 mistakes since the last change; auto-removed after 3 correct in a row at intervals of at least 3 days minus 3 hours. "Explain differently" (memo / comparison / 3 examples, saved in `explain`). "New sentences with hard items" – Claude generates gaps, result counts toward the original item's SRS.
- Progress (#stats): daily log `days/{YYYY-MM-DD}` `{n, ok, typo, wrong, hint, ms, cat{vocab|corr|gram:{n,ok}}, boxes[7]}`; days before 2026-11-02 reconstructed from SRS history (approximate). KPIs (streak, today, 7-day accuracy, weekly minutes, mastered, hard), activity calendar, weekly accuracy (3 series), 7-day forecast, minutes/week, retention (box distribution over time), weakest lessons and tags with "practice".
- Reminder status: `meta/status` `{lastDay, lastAt, streak, due, hard}`.
- Report answers: dot on Menu and counter in the footer when something was resolved since the last #sync visit (localStorage `repentitor:repSeen`).
- #sync: sync status, schedule, reminders, list of reports.

## Answer checking
- Normalising: lowercase, unify quotes and dashes, and expand contractions, also without the apostrophe.
- Punctuation is stripped unless `strictPunct` is set. A leading "to ", "a " or "an " is ignored.
- An exact match in `accept` is correct. An exact match in `alt` is correct but not the target.
- One word may differ from an `accept` variant by 1 letter in a target word of 5 or more letters.
- In a target word of 9 or more letters it may differ by 2 letters. That verdict is typo.
- `strictPunct` and `strictSpelling` turn the typo verdict off.
- Blank input is not an answer. Any other answer is wrong, and so is "skip".
- For review state, `alt` counts as correct, a correct answer after a hint as typo, and "skip" as wrong.

## Data model (artifact DB)
- `students/{studentId}` – meta: tutor, source, sync {lastSyncAt, lastResult, sections{id: {hash, chars, imported}}, note}, reports {schedule}, reminders {schedule}
- `students/{studentId}/lessons/{L09|H08|…}` – schemaVersion, id, kind, number, title, order, date (+dateApprox), topic, items[], grammar[], exercises[]
  - item: `{id, kind: vocab|correction, pl, en | cloze+answer | wrong+answer, full, accept[], alt[], strictPunct?, strictSpelling?, context, note (PL), tags[], source}`
  - exercise: `{id, type: gap|choice|fix|translate, prompt, sentence|pl, options?, answer, accept[], alt[], explain, itemId?}`
- `students/{studentId}/reports/{id}` – status open|in-progress|fixed|rejected|needs-code, key, lessonId, kind, targetId, reason, comment, userAnswer, verdict, claudeVerdict, snapshot, createdAt, resolution {at, note, changes[], by}
- `data/users/{uid}/profile/srs/{key}` – Leitner box 0..6 (intervals 0, 1, 3, 7, 16, 35, 90 days), due, history (last 8)
- `data/users/{uid}/profile/words/{id}`, `/hard/{key}`, `/days/{date}`, `/meta/status`
- Rules: `students` read for viewers, write for owner; user data private.

## Other decisions carried over
The [Parity](#parity) table states which of them the port keeps.
- Claude produces data (JSON), never HTML; one rendering engine.
- Storage behind an interface (DbRepo / LocalRepo with localStorage + backup import; backup includes hard and days).
- Grading is deterministic; translate and "ask Claude" go through the model.
- Charts: own SVG. Palette: vocab #2a78d6, corrections #eb6834, grammar #1baf7a; blue ramp for levels; tooltip via `data-tip`.

## Parity

Each legacy feature, its release and stage, and how it ports.
Port is `ported`, `changed` or `dropped`. A `changed` or `dropped` row gives the reason or links where the decision is recorded.
A dropped row has no release and no stage.
A row of stage 1 is done, so its release is `done`.

| Feature | Release | Stage | Port | Reason or record |
|---|---|---|---|---|
| Routes for training, review, own words, hard entries, progress, export, sync and each lesson. An unknown route opens Quick training. A route change ends the session and resets the lesson tab. | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Side menu with the current route highlighted, the due badge on Review and the own word and hard entry counters | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | A bottom tab bar below 1024 px and a narrow left rail from 1024 px replace it. The stage 4 tabs are Training, Review, Library and Profile. Stage 6 adds Progress. Navigation holds no own word or hard entry counter. The Training stats line keeps both counts. Navigation follows `DESIGN.md`. |
| Lesson search: a side menu filter by lesson id, title, topic and item text | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | Search filters the lesson list of the Library view. Navigation follows `DESIGN.md`. |
| Lesson list: newest first, homework labelled, current lesson highlighted | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Side menu footer: last sync time, failure mark and a link to the sync view | A | [8: Automation](roadmap.md#stage-8-automation) | changed | The sync status sits in the Data section of Profile. Navigation follows `DESIGN.md`. |
| Loading placeholder and boot error notice | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Flash notice of 4 s and toast of 6 s | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| A background data update does not re-render a field with typed text | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Visual design: layout, palette, dark theme from the system setting with no toggle, mobile drawer below 860 px | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | The look is new, per [Non-goals](architecture.md#non-goals). The dark theme follows `DESIGN.md` of the stage. The tab bar and the rail replace the drawer, per `DESIGN.md`. |
| UI language | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | The UI has `en` and `pl` catalogs, per [UI languages](architecture.md#ui-languages). The legacy UI is Polish only. |
| Artifact platform messages: the access-revoked notice and the errors of the scheduled job connector | none | none | dropped | They report claude.ai artifact permissions and connectors. The new app is a PWA, per [Context](architecture.md#context). |
| Quick training of 5, 10 or 15 min with an estimated card count | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Training stats line: due, learned of total, exercises, own words, hard entries | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | Learned counted box 3 or higher. It becomes the mastered count of [Stats](specs/core-logic.md#stats). Boxes become intervals, per [ADR 0014](adr/0014-repetition-algorithm.md#stats). |
| Notice that translations leave the session while the model is unavailable | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | [Cost guards](architecture.md#cost-guards) and [Offline](architecture.md#offline) |
| Latest lesson card and the empty state before the first sync | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Session mix: shares of items, grammar and translations by time budget, seconds per card type, interleaving of kinds | done | [1: Core logic](roadmap.md#stage-1-core-logic) | ported | [Session mix](specs/core-logic.md#session-mix) |
| Session mix weights: due, low box, hard entry bonus, never seen, grammar by staleness, translations only with the model | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | The weight uses the interval bucket instead of the box. Every hard entry gets the bonus, `translate` included. See [Session mix](specs/core-logic.md#session-mix). |
| Card types: vocab from Polish to English, fix, cloze, gap, choice with click and colours | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | The prompt side of a vocab card is the learner's native language, per [Content languages](architecture.md#content-languages). |
| Translate cards: a textarea answer graded by the model, with an automatic model check when not correct | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | |
| Training card controls: Check, Skip, Next, End, the keys Enter, Shift+Enter and Esc. A blank answer is ignored. | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | Skip opens a dialog. "Skip in this session" leaves the review state unchanged, per [Rating](adr/0014-repetition-algorithm.md#rating). Legacy rated a skip as wrong. |
| Session header with a progress bar and a lesson chip | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Verdict panel with every outcome, the answer reveal, the explanation and the full sentence with CAPS | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Relearn: a wrong card comes back once in the session | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | A skipped card gets no relearn copy, per [Rating](adr/0014-repetition-algorithm.md#rating). Legacy counted a skip as wrong. |
| Session summary and Redo wrong | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | A skipped card has no place in the summary tally and no Redo wrong, per [Rating](adr/0014-repetition-algorithm.md#rating). Legacy counted a skip as wrong. |
| Answer time logged and capped at 120 s | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Review state update per answer: the exercise and its linked item, a generated card writes to its original entry | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | FSRS replaces the Leitner boxes, per [ADR 0014](adr/0014-repetition-algorithm.md). The mechanisms are in [Scheduler](specs/core-logic.md#scheduler). |
| Correct answer after a hint | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | It maps to the rating Again. Legacy saved it as `typo` and kept the box. See [Rating](adr/0014-repetition-algorithm.md#rating). |
| Level 1 hint: letter pattern, for `fix` the words to change or add | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| No hints on choice cards or after an answer | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Level 2 hint: a model description in English with the answer words masked, cached per card | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | |
| Ask Claude "Is my version OK too?" on a wrong or alt verdict, with the verdict box, explanation, correction, loading and error states | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | |
| Override "count my answer": outcome acceptable, fixes stats, day log and review state, removes the relearn copy | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | changed | The override also recomputes the exercise entry. Legacy recomputed only the linked item. See [Scheduler](specs/core-logic.md#scheduler). |
| Hard entry toggle on session cards, lesson corrections, vocabulary details and exercises | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | Stage 6 offers the toggle only on an entry with answers. Legacy also flagged an entry with no answers. The parity test `test/legacy/mix.test.ts` pins this divergence. |
| Hard entry suggestion after 3 or more mistakes, with Not now | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | The rule is in [Entry state](specs/core-logic.md#entry-state). Its prompt ships with the hard entries of stage 6. A skip is no mistake, per [Rating](adr/0014-repetition-algorithm.md#rating). Legacy counted a skip as wrong. |
| Hard entry interval cap | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | The cap applies to the FSRS interval instead of box 3. See [Scheduler](adr/0014-repetition-algorithm.md#scheduler) and [Project limits](parameters.md#project-limits). |
| Hard entry auto-removal after 3 correct answers at least 3 days minus 3 hours apart, with a toast | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | The rule is in [Entry state](specs/core-logic.md#entry-state). Its toast ships with the hard entries of stage 6. A skip does not break the run of correct answers, per [Rating](adr/0014-repetition-algorithm.md#rating). Legacy counted a skip as wrong. |
| Hard entries view: Practise hard, the list by marked time, the mistake counter, remove | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | The counter reads the last 8 answers of the entry. A skip is no answer there, per [Rating](adr/0014-repetition-algorithm.md#rating). Legacy counted a skip as a mistake. |
| Often confused section with up to 12 suggestions | A | [6: App complete](roadmap.md#stage-6-app-complete) | ported | |
| "Explain differently": a memo, a comparison and 3 examples, saved, with Explain once more | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | Stored in `explanations`, per [ADR 0007](adr/0007-data-model.md#layout) and [Word pages, hard flags and level](specs/data.md#word-pages-hard-flags-and-level). |
| New sentences with hard entries: up to 8 hard entries become gap cards. A generated card has a label and no report flag. | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | |
| Own word form: Polish required, English, example, note | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | The required side is the learner's native language, per [Content languages](architecture.md#content-languages). |
| Own word suggestion by the model: English, example, note and up to 3 accept variants | A | [7: Claude integration](roadmap.md#stage-7-claude-integration) | ported | |
| My words: the list newest first, words without English stay out of review, word search, practise own words, two-click delete | A | [6: App complete](roadmap.md#stage-6-app-complete) | ported | |
| Own words as entries with the key `own:{id}` in review, review state and export | A | [3: Data](roadmap.md#stage-3-data) | ported | [Entry keys](specs/data.md#entry-keys) |
| Lesson view: id, title, homework chip, topic, date with the approximate mark, the empty state of an unknown lesson | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Lesson tabs Corrections, Vocabulary, Grammar and Exercises with counts. Empty tabs are hidden. | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Lesson practice: corrections, vocab, exercises, whole lesson | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Grammar rule cards with correct and wrong examples, exercise status chips last wrong and done | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Source chips and CAPS highlighting | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | ported | |
| Review view: due count, Start with at most 25 due, Random 20, box distribution | A | [4: App MVP](roadmap.md#stage-4-app-mvp) | changed | The box distribution becomes an interval histogram, per [ADR 0014](adr/0014-repetition-algorithm.md#stats). |
| Progress KPIs: streak, today, 7-day accuracy, minutes this week, mastered, hard entries | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | Mastered counts entries by the interval threshold of [Project limits](parameters.md#project-limits), with rounding. See [Stats](specs/core-logic.md#stats). A skip does not lower accuracy. A day with only skips is no active day, per [Telemetry counters](specs/app-mvp.md#telemetry-counters). Legacy counted a skip as wrong. |
| Progress charts: activity calendar of 18 weeks, weekly accuracy, 7-day forecast with the count not yet practised, minutes per week | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | A skip does not lower weekly accuracy, per [Stats](specs/core-logic.md#stats). Legacy counted a skip as wrong. |
| Retention chart from the box snapshots | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | It reads the stored interval buckets of each day. See [Stats](specs/core-logic.md#stats). |
| Weakest lessons and tags with practise | A | [6: App complete](roadmap.md#stage-6-app-complete) | ported | |
| Approximate days note and chart tooltips | A | [6: App complete](roadmap.md#stage-6-app-complete) | ported | |
| Charts as own SVG with the legacy palette | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | Charts stay own SVG, per [ADR 0004](adr/0004-react-vite-pwa.md#decision). The legacy palette is a reference only. `DESIGN.md` decides. |
| Day counters | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | The day counters stay as in legacy. Both legacy daily-stats bugs of issue #9 are fixed. See [Stats](specs/core-logic.md#stats). |
| Day log flush: legacy debounced 1.5 s | A | [3: Data](roadmap.md#stage-3-data) | changed | The flush policy is in [Day counters and summary](specs/data.md#day-counters-and-summary). |
| Reminder status in `meta/status` | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | The reminder function reads the stats months, per [Day boundary](specs/data.md#day-boundary). |
| Report form: 6 reasons, default by verdict, comment, snapshot | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | Open reports per learner are capped, per [Report cap](adr/0008-claude-api-cost-guards.md#report-cap). Legacy had no cap. |
| Report processing: the page fires the reports job, which also runs daily and fixes content and page code. A toast reports the timing. | A | [15: Error reports](roadmap.md#stage-15-error-reports) | changed | A code fix goes to an approval queue. No job edits page code. See [Error reports](architecture.md#error-reports). |
| Report list in the sync view: the last 40 with status chips and the resolution note | A | [15: Error reports](roadmap.md#stage-15-error-reports) | ported | |
| Report answers indicator: the dot on Menu, the new answers and open report counts in the footer, the seen state | A | [15: Error reports](roadmap.md#stage-15-error-reports) | changed | The dot sits on the Profile tab. The counts sit in the Data section of Profile. Navigation follows `DESIGN.md`. |
| Sync view: last sync, result, sections imported of total, note, source title, section chips | A | [8: Automation](roadmap.md#stage-8-automation) | ported | |
| Sync now with an in-progress state | A | [8: Automation](roadmap.md#stage-8-automation) | ported | It is the "Refresh" of [Sync runs](architecture.md#sync-runs). |
| Sync schedule editor: weekdays and time | A | [8: Automation](roadmap.md#stage-8-automation) | changed | One platform-wide sync check schedule, in [Project limits](parameters.md#project-limits), plus "Refresh" per learner. |
| Sync job: a scheduled Claude job that skips a changed section under 300 characters | A | [14: Lesson pipeline](roadmap.md#stage-14-lesson-pipeline), [8: Automation](roadmap.md#stage-8-automation) | changed | The code pipeline of [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md) runs on a schedule. The skip rule stays, per [Lesson split](specs/core-logic.md#lesson-split). |
| Claude produces JSON, never HTML. One rendering engine. | A | [14: Lesson pipeline](roadmap.md#stage-14-lesson-pipeline) | ported | [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md#decision) |
| Reminders editor: on or off, weekdays, time, next check | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | Reminders use the learner's timezone. Legacy used one fixed timezone for every learner. See [Day boundary](specs/data.md#day-boundary). |
| Study reminder job: a daily push with streak, due and hard entries | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | Reminders use the learner's timezone, as in the reminders editor row. |
| Answer checking rules | done | [1: Core logic](roadmap.md#stage-1-core-logic) | ported | [Answer checking](#answer-checking). The hint rule changes, see the row Correct answer after a hint. |
| Contraction tables | done | [1: Core logic](roadmap.md#stage-1-core-logic) | changed | The port reads them by own keys only. See [Answer checking](specs/core-logic.md#answer-checking). |
| Deterministic grading. Translate and "ask Claude" go through the model. | done | [1: Core logic](roadmap.md#stage-1-core-logic) | ported | |
| Artifact database storage with one document per entry, own word, hard entry and day | A | [3: Data](roadmap.md#stage-3-data) | changed | Per-lesson progress, month pages and the `hard` field replace them, per [ADR 0007](adr/0007-data-model.md#layout). |
| Local mode with browser storage, which also refuses reports | none | none | dropped | The offline cache of [ADR 0004](adr/0004-react-vite-pwa.md#consequences) replaces it. See [Offline cache](specs/data.md#offline-cache). |
| Anki export: lesson and own word selection, a tab-separated `.txt` file, the deck and tag scheme | A | [6: App complete](roadmap.md#stage-6-app-complete) | ported | |
| JSON backup export | A | [6: App complete](roadmap.md#stage-6-app-complete) | changed | The export holds every collection of the account, per [Backups and export](adr/0011-privacy-and-data-rights.md#backups-and-export). |
| Download fallback: a textarea with Copy | A | [6: App complete](roadmap.md#stage-6-app-complete) | ported | |
| Backup import with a format check and "also load lessons" | none | none | dropped | Account data lives in the database. The operator's legacy data moves once through the import of [Before cutover](migration.md#before-cutover). |
| Stored days and the approximate days before 2026-11-02 | A | [3: Data](roadmap.md#stage-3-data) | changed | Stored legacy days are copied, and older days are rebuilt once as approximate, per [Before cutover](migration.md#before-cutover). A restore takes a day whole, per the [invariants of ADR 0007](adr/0007-data-model.md#invariants). |
| Own words of the legacy data | none | none | dropped | The legacy import brings no own words, per [Word pages, hard flags and level](specs/data.md#word-pages-hard-flags-and-level). |
