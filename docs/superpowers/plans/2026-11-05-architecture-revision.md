# Architecture revision before Core logic

Issue #13. One branch, one PR. Docs and GitHub metadata only, no application code.

## Decisions taken

| Area | Decision |
|---|---|
| ADR rule | An ADR only for a decision that is hard to reverse and has real alternatives. Consolidate the existing set. |
| Platform counters | The app increments counters only in `students/{uid}/stats`. A daily function sums them into `platform/stats`. `platform/*` stays functions-only. |
| Budget hard stop | A `platform/config` flag. Functions refuse model calls, sync and reminders. Rules keep accepting progress writes. The handler is idempotent and never lowers the state. Only the admin restores. |
| Doc linking | One-time Google Picker with `drive.file`. A function requires a named permission for the account email, not link access. A `docLinks` uniqueness index: one Doc, one account. An admin unlink path. No stored user token. Sync stays on the service account. Fact recorded: the Doc is editable by anyone with the link, so the link is not a secret. |
| Region | `europe-west4` for Firestore and Functions. Learners come from all of Europe. It has the best median latency across EU cities and Tier 1 function prices. Compared with `europe-central2`, `europe-west1`, `europe-west3`, `europe-north1` and `eur3`. |
| Database | The `(default)` database, Standard edition, so SDKs and rules need no database name. The free quota goes to the first database created in a project, and to the next one after it is deleted. The `freeTier` field confirms the holder. Both empty databases from early setup are deleted and `(default)` is created again. |
| Week-one cap | The first import is outside the 1 USD week-one cap. It stays capped by 20 sections and the 5 USD daily import pool. State the capacity of the 50 USD budget. |
| Stage order | A pipeline CLI spike right after Core logic. Delivery right after App MVP. The repetition algorithm ADR is the first Core logic task. |
| Migration | Compare due counts once on the same snapshot right after import. Cut over the same day. Rollback only within the first day, from the last legacy export. |
| Backups | Firestore scheduled backups kept 30 days, or daily 7 days plus weekly 4 weeks if the daily schedule caps retention. PITR is on once real data arrives. No custom export, since it spends free reads. The privacy ADR states the backup period, 30 days for the Anthropic API and 180 days for Firebase Auth. |
| Sync | Delta loading from the start: documents carry an update timestamp and the client reads only changes since its last sync. Network egress is part of the budget. |
| Doc link gap | A link holder who adds their own email as a named editor is out of scope. The notes are not sensitive enough to justify more friction. |
| reCAPTCHA cookie | Treated as strictly necessary, no consent banner. Issue #15 confirms it before the public launch. |
| Names in prompts | The learner's first name goes into prompts, as in the legacy app. Example sentences from the notes stay verbatim. |
| Account deletion | One function deletes all data, then the Auth user, writes an audit entry and repeats the data pass one hour later. Audit entries stay without `subjectUid`. Self-service deletion needs a sign-in within 5 minutes. |
| ADR status | The owner accepted ADRs 0001 to 0009 and 0011 on 2026-11-05. ADR 0010 stays Proposed until #14. |
| Device conflicts | Two offline devices answering the same card: last write wins for that card. Counters stay correct as increments. |
| Setup checks | One issue in milestone Stage 0 with a checklist and the outcome per item: #14. |
| ADR set | Kept and renumbered 0001 to 0011: ADR process, region, Firebase on Blaze, React PWA, pipeline and Claude API, sign-up and admin, data model, cost guards, Doc access, App Check and consent, privacy. Folded and deleted: sources and splitting, repo and CI, delivery, migration, agent workflow, learner profile, error reports, UI languages. Git history keeps them. |
| Milestones | Keep Stage 0, Stage 1, Cutover and Publish. The last two lose the stage number. Delete the eight empty ones. A milestone is created when its stage starts. |
| Report cap | A monotonic `reportSeq` on `students/{uid}`. A report create needs `reportSeq` +1 and `openReports` +1 in one batch, and the id `r{new reportSeq}`. One report fits per batch. Functions lower `openReports` and never touch `reportSeq`. ADR 0008. |
| Deletion of Doc links | Deletion queries `docLinks` by `uid` and deletes those entries before the sources, so a retry completes a partial run. ADR 0011. |
| Cutover Doc link | The import seeds a source document with the section hashes of the imported lessons and keeps item ids. The operator links the Doc through the ADR 0009 flow into that source. The first sync generates only the sections the tutor changed after the export. `docs/migration.md`. |
| Missed sync total | The end-of-run add to `platform/usage` stays. The daily sum recomputes `platform/usage` for the month from `usage/{uid}`. ADR 0008. |
| Sign-in | Google accounts only. The Doc link needs a Google account whose email the tutor added. No passwords, reset or email verification, so no `email_verified` check and no Auth emails. ADR 0006. |
| Schema version | A write never lowers `schemaVersion`. Rules require the new value to be at least the stored one. ADR 0007. |
| Stats summary | A cache recomputed from the stats months at each start. Last write wins. The reminder reads the stats months. ADR 0007. |
| Cost guard | Reserve, call, settle: two transactions around the model call. A stale reservation is released by the next guard check or the daily sum. 4 reads and 4 writes per call. ADR 0008, budget in ADR 0007. |
| Session mix | Model-graded exercises such as `translate` leave the mix while the learner is over a limit or `serviceState` is not `normal`. `docs/architecture.md`, Cost guards. |
| Auth delete trigger | 2nd-gen `onUserDeleted` exists as a Preview release. Accounts are deleted only through the deletion function. The trigger stays a safety net the design does not rely on. ADR 0011. |
| ADR numbers | Stable links apply from the first application code merge. Before it, records may be renumbered, as on 2026-11-05. ADR 0001. |

## Tasks

### GitHub
- [x] Open the umbrella issue #13 in Stage 0. Branch `docs/13-architecture-revision`.
- [x] Open the issue #14 "Run the Setup checks" in Stage 0.
- [x] Move #8, #10, #12 to Stage 0. Rewrite #4 (add the `gh` token), #10 (verify the stale-token case), #12 (drop the `Signed-off-by` case). Comment on #9: only `pagehide` lacks a flush.
- [x] Milestones: rename Cutover and Publish, delete the eight empty ones.
- [ ] After the merge: point the milestone descriptions at the new `docs/architecture.md` anchors.
- [ ] After the merge: in #15, change "ADR 0018" to "ADR 0010".
- [x] #14: Region done, export format moved to the Pipeline spike, sign-in email check added.
- [x] #15 and milestone "Public launch": legal check of the reCAPTCHA cookie.

### Rules and process
- [x] `AGENTS.md`: the ADR rule. A docs PR between stages is allowed and carries the `docs/status.md` update. A review finding becomes an issue only when it is actionable and not covered by a doc. A milestone is created when its stage starts.
- [x] `.claude/rules/docs.md`: one home for rationale and numbers. ADRs may be revised or removed until the first application code merges.
- [x] `.claude/lessons.md`: a missing file is not a done removal. Check its trigger and look for it first.
- [x] `.claude/rules/data.md`: align with the counter and Doc-link decisions.
- [x] `.claude/rules/data.md`: replace the legacy `hard`, `days` and `meta` names with the data model ADR layout.

### ADRs
Numbers below are the final ones, after the renumbering.
- [x] 0007 data model, rewritten from the progress-per-lesson record: layout, counters, field-path writes, delta loading, read and egress budget, scheduled backups, versioning, day boundary. Absorbs the learner profile, the quota lines of 0003 and the cache decision of 0004.
- [x] 0008 cost guards: `serviceState` flag instead of deny-all rules, idempotent budget handler, import outside the week-one cap, capacity, App Check cost, report cap, burst limit.
- [x] 0009 Doc access: Picker check of a named permission, `docLinks` index, admin unlink.
- [x] 0002 location: `europe-west4` with the six-region comparison.
- [x] Migration: the same-day cutover moved into `docs/migration.md`. The old migration record is deleted.
- [x] 0010 App Check and consent: Proposed until #14, cookie position checked in #15.
- [x] 0011 privacy: retention table, one deletion function with a second pass, consent record, people named in the notes.
- [x] Data model review: independent review applied, owner answers recorded above.
- [x] Six records folded into `docs/architecture.md` and deleted, the rest renumbered 0001 to 0011, links fixed.

### Architecture and specs
- [x] `docs/architecture.md`: new stage order, spike stage, Doc flatten moved to the spike, sync lease and dead-letter, deletion trigger, admin recovery path, links to the Setup issue. Remove the contradictions on counters and `sources`.
- [x] Both specs under `docs/superpowers/specs/`: one header line that `docs/architecture.md` and the ADRs hold the current decisions.
- [x] `docs/status.md`: current state and next step.

### Verification
- [x] Repo checks pass: pre-commit, gitleaks, commitlint on the title.
- [x] A fresh-context consistency check: ADR against ADR, ADR against `architecture.md`, rules against docs.
- [x] `code-review` skill on the branch. Findings fixed.
- [x] The owner reviews the decision list and accepts the ADRs before the commit.

## Execution
- The main session dispatches one implementer subagent per group: rules, data ADR, other ADRs, architecture. The region research runs in parallel with the first group.
- The owner reviews the data ADR draft and the region comparison before the rest builds on them.

## Review
- 19 ADRs became 11. Six were folded into `docs/architecture.md`, two into the data model and `docs/migration.md`.
- An independent data model review gave "accept with fixes". All its findings are applied.
- A consistency check found 3 high and 11 medium issues. All are fixed.
- `code-review` found 12 issues. All are fixed, one with an owner decision: Google-only sign-in.
- Live project facts: the `(default)` database in `europe-west4`, Standard edition, `freeTier` true.
