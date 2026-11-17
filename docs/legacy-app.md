# Legacy app (claude.ai artifact) – port reference

Source: `app/index.html` (single file, inline JS). Database: artifact DB (document API). Content comes from the tutor's Google Doc (`<GOOGLE_DOC_ID>`), sections `# Lesson N` / `# HOMEWORK N`, no dates.

## Notes
- `app/index.html` and `sync/*.md` are sanitized references. Production runs its own copies, so they differ.
- `app/index.html` and `sync/*.md` keep the legacy Polish text. They are the only files outside UI locale catalogs with non-English text. The removal of `app/index.html` is in [Stage 10: Cutover](roadmap.md#stage-10-cutover).
- Learner runbook: iOS push works only for an app added to the Home Screen.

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
- Claude produces data (JSON), never HTML; one rendering engine.
- Storage behind an interface (DbRepo / LocalRepo with localStorage + backup import; backup includes hard and days).
- Grading is deterministic; translate and "ask Claude" go through the model.
- Charts: own SVG. Palette: vocab #2a78d6, corrections #eb6834, grammar #1baf7a; blue ramp for levels; tooltip via `data-tip`.
