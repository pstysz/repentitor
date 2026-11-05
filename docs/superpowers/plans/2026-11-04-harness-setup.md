# Harness setup Implementation Plan

Historical design record. Current decisions live in `docs/architecture.md` and `docs/adr/`. ADR numbers here predate the 2026-11-05 renumbering.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean the git history, then land the development harness and the architecture revision in one PR on `chore/harness-setup`.

**Architecture:** Configuration only: Claude Code settings, three git hooks, gitleaks and commitlint configs, agent instruction files, templates, ADRs and a rewritten architecture overview. GitHub milestones, labels and issues are created through `gh api`. No application code.

**Tech Stack:** git, git-filter-repo, gitleaks, commitlint (Node 22, npm), Claude Code 2.1.281 or newer, GitHub REST API through `gh`.

**Spec:** `docs/superpowers/specs/2026-11-03-harness-design.md` (approved 2026-11-04). Read it with this plan. Section names below refer to it. The product model in `docs/superpowers/specs/2026-11-04-product-model-design.md` (approved 2026-11-04) overrides it where they differ. Tasks 9 to 16 were rewritten on 2026-11-04 for that model.

## Global Constraints

- Owner approves every commit, push and merge. Subagents never commit. The main session commits after showing `git diff --cached --stat` and the message.
- No AI attribution anywhere: no `Co-Authored-By: Claude`, no `Claude-Session`, no "Generated with".
- Conventional Commits, English, subject at most 72 characters, body at most 5 lines.
- PR description at most 15 lines. Dry-run evidence and the review record go into one PR comment.
- All tracked text is English. Docs and comments describe the system factually, with no promotional or author-referential language.
- Prose in docs: one idea per sentence, at most 20 words, no em dashes, no semicolons, a doc section at most 150 words.
- Nothing private in tracked files or PR text: Google Doc IDs and URLs, `claude.ai` URLs with a path, personal emails, the terms of `private/gitleaks.toml`.
- `private/` is read and written by the main session only. Implementer subagents never read `private/` or the Claude memory, and never get a fork subagent's context. Briefs to them carry neutral extracts.
- A session inside a worktree cannot write to the main checkout with the edit tools. Main-checkout files are written by copying from the session scratchpad with `cp`, or from a main-checkout session.
- Stages are named as in the spec's "Stages" table. Never refer to a stage by number alone.
- `AGENTS.md` at most 60 lines. `CLAUDE.md` is `@AGENTS.md` only.
- Commit email `3833002+pstysz@users.noreply.github.com`.
- Implementer briefs carry the spec text they need verbatim: the permission lists for Task 5, the "Main session" bullets for Task 6, the exercise types for Task 8.
- Outputs that may show private terms (Task 1 Step 5, Task 2 Step 6) are recorded in the PR comment as "pass" only.
- The product is RepENtitor and the repo is `pstysz/repentitor`. The legacy product name appears nowhere. It is a private gitleaks term.
- Every document follows the product model: a public service, self sign-up, an admin, UI in `en` and `pl`, the operator's model key with guards.
- The domain is the placeholder `<APP_DOMAIN>` in every tracked file.

## Review Focus

1. A commit made inside a worktree must pick up `private/gitleaks.toml` of the main checkout, not a missing path relative to the worktree. Test in Task 4.
2. Attribution lines in any casing (`co-authored-by: claude`, a `Co-Authored-By` line naming a Claude model with an Anthropic noreply address) must be refused. Test in Task 4.
3. Every push form that targets `main` (`HEAD:main`, `refs/heads/main`, `+main`) must be refused, because `pre-push` reads refs from stdin. Test in Task 4.
4. A clone without `private/` (another machine, CI) must still commit with `.gitleaks.toml` alone, and a machine without gitleaks must fail closed with a clear message. Test in Task 4.
5. 16-character hex hashes as in `seed/student.json`, and long base64 strings, must not trip the Google Doc ID rule. The rule matches IDs only inside Docs or Drive URLs, with or without a scheme, or after a file or document id key. Test in Task 4.
6. A finished document that still describes one learner, an allowlist, a Polish-only UI or the old stage list. Greps in Task 10 Step 5 and Task 11 Step 5.
7. A cost number written outside its ADR, which then drifts from it. Grep in Task 12 Step 2.

---

### Task 1: Private files and the gitleaks project config (native, main session)

**Files:**
- Create: `<main checkout>/private/gitleaks.toml`, `<main checkout>/private/replacements.txt` (via scratchpad and `cp`)
- Create: `.gitleaks.toml` in the worktree, untracked until Task 4
- Modify: `<main checkout>/private/README.md`: the `replacements.txt` trigger becomes "after the legacy app is sanitized in plan Task 8"

**Interfaces:**
- Produces: `.gitleaks.toml` with `[extend] useDefault = true` and rules `google-doc-url`, `google-doc-file-id`, `claude-ai-url`, `personal-email` (allowlist `users.noreply.github.com`). `private/gitleaks.toml` with `[extend] path = ".gitleaks.toml"` and one rule `private-term`. `extend.path` resolves against the working directory, so every caller runs gitleaks from the repo root.
- Produces: `private/replacements.txt` in `git-filter-repo --replace-text` format. Short names use `regex:\bName\b==>Tutor` so they match whole words only, because literal lines match substrings.
- Produces: the source token `tutor`. The tutor name is also a data key in the legacy code and lessons (`source: "<name>"`, `SOURCE_LABEL.<name>`, `.chip.<name>`). Both case forms map to `tutor` and `Tutor`. The synthetic seed in Task 8 and the zod schema in stage "Core logic" use `tutor` as the source enum value.

- [ ] **Step 1: Owner installs gitleaks.** Run: `brew install gitleaks`. Expected: `gitleaks version` prints 8.19 or newer, and `gitleaks git --help` lists `--staged` and `--pre-commit`.
- [ ] **Step 2: Write `.gitleaks.toml`** with the four rules above. `claude-ai-url` matches `claude\.ai/[A-Za-z]` and not the bare word.
- [ ] **Step 3: Write `private/gitleaks.toml`.** The `private-term` regex is a case-insensitive alternation of whole words: tutor name, platform name, learner profession, schedule, timezone, hobbies, city, and forbidden wording. Not the owner's name.
- [ ] **Step 4: Write `private/replacements.txt`** with the same terms mapped to neutral words, every term in its capitalized and lowercase form, the tutor name mapped to `Tutor` and `tutor`, plus `students/<old id>==>students/{studentId}` and the doc title. Not the owner's name. Never write the old student id into a tracked file, this plan included.
- [ ] **Step 5: Check the rules fire.** From the worktree root, pipe test strings into `gitleaks stdin --config <main checkout>/private/gitleaks.toml`. Build each string in the shell at run time, never as a literal in a tracked file: a Docs document URL with a 44-character id, one private term, a `claude.ai` URL with a path, and a personal address at a public mail provider. Expected: exit 1 and one finding each. Repeat with `3833002+pstysz@users.noreply.github.com` and with a 16-character hex string. Expected: exit 0.

### Task 2: History cleanup (native, main session, main checkout)

**Files:**
- Create: `<main checkout>/private/seed/`, `<main checkout>/private/backup/main.bundle`
- Rewrite: all history of `main`

**Interfaces:**
- Consumes: `private/replacements.txt`, `private/gitleaks.toml`, `.gitleaks.toml` from Task 1.
- Produces: a rewritten `origin/main` and branch `chore/harness-setup` on top of it.

Every path in this task is absolute or uses `git -C <main checkout>`, because the session may sit in the worktree and `ExitWorktree` does nothing unless this process created the worktree.

- [ ] **Step 1: Copy real lessons.** `mkdir -p <main checkout>/private/seed && cp <main checkout>/seed/*.json <main checkout>/private/seed/`. Expected: 19 files.
- [ ] **Step 2: Bundle.** `mkdir -p <main checkout>/private/backup && git -C <main checkout> bundle create <main checkout>/private/backup/main.bundle main`. Expected: `git bundle verify` on that file passes.
- [ ] **Step 3: Fresh clone** into the session scratchpad: `git clone --no-local <main checkout> <scratch>/rewrite`.
- [ ] **Step 4: Write `<scratch>/mailmap`** with two lines, both mapping to `Paweł Stysz <3833002+pstysz@users.noreply.github.com>`: one for the old personal author and committer address, one for GitHub's own committer identity on the initial commit.
- [ ] **Step 5: Rewrite.** In the clone run `git filter-repo --path-glob 'seed/L*.json' --path-glob 'seed/H*.json' --invert-paths --replace-text <main checkout>/private/replacements.txt --mailmap <scratch>/mailmap`.
- [ ] **Step 6: Verify.** Copy `.gitleaks.toml` from the worktree into the clone root, then run `gitleaks git --config <main checkout>/private/gitleaks.toml` there. Expected: no leaks. `git log --format='%ae %ce' | sort -u` prints only the noreply address. `git ls-tree -r --name-only HEAD` equals the old tree minus the 18 dropped files. `diff -r` of the old and new working trees, excluding `.git`, shows only the intended replacements. Outputs of this step may contain real terms, so the PR comment records only "pass".
- [ ] **Step 7: Point the clone at GitHub.** `git filter-repo` removes `origin`, and the clone's origin was the local checkout. Run `git remote add origin` with the repo's SSH URL. Record the old head: `git -C <main checkout> rev-parse origin/main`.
- [ ] **Step 8: Owner force push.** The owner is at the keyboard and runs `! git -C <scratch>/rewrite push --force-with-lease=main:<old head> origin main` after reading the Step 6 output.
- [ ] **Step 9: Realign.** `git -C <main checkout> config user.email 3833002+pstysz@users.noreply.github.com`, `git -C <main checkout> fetch origin`, `git -C <main checkout> reset --hard origin/main`. Then in the worktree: `git reset --hard origin/main`, `git branch -m worktree-harness-setup chore/harness-setup`. Untracked spec, plan, lessons and `.gitleaks.toml` survive the reset, because no tracked path collides with them.
- [ ] **Step 10: Clean up.** Delete `<scratch>/rewrite`. Keep `private/replacements.txt`, Task 8 still needs it.

### Task 3: Commit the design (commit 1)

**Files:**
- Add: `docs/superpowers/specs/2026-11-03-harness-design.md`, `docs/superpowers/plans/2026-11-04-harness-setup.md`, `.claude/lessons.md`

- [ ] **Step 1: Show and commit.** Message `docs: add harness design spec and implementation plan`, with no trailers. Hooks and the `attribution` setting do not exist yet, so the owner prompt is the only gate.
- [ ] **Step 2: Check the message.** `git log -1 --format=%B`. Expected: no `Co-Authored-By` or `Claude-Session` line. Amend if one slipped in, nothing is pushed yet.
- [ ] **Step 3: Clean up.** Delete `<main checkout>/private/drafts/` and its line in `private/README.md`.

### Task 4: Git guards (commit 2)

**Files:**
- Modify: `.gitignore` (keep existing entries, add `.claude/worktrees/`, `.claude/settings.local.json`, `CLAUDE.local.md`, `private/`, `node_modules/`)
- Create: `package.json`, `package-lock.json`, `commitlint.config.js`, `.githooks/pre-commit`, `.githooks/commit-msg`, `.githooks/pre-push`
- Add: `.gitleaks.toml` from Task 1

**Interfaces:**
- Produces: `package.json` with `"private": true`, devDependencies `@commitlint/cli` and `@commitlint/config-conventional`, script `"prepare": "git config core.hooksPath .githooks"`.
- Produces: `commitlint.config.js` extending `@commitlint/config-conventional`, `header-max-length` 72, local rule `body-max-lines` with limit 5.
- Produces hook contract, used by Task 16: `pre-commit` exits 1 on branch `main`, on staged paths under `private/`, `.env*` or files holding a service account key (a JSON `type` field with the value `service_account`), on a gitleaks finding (inline `gitleaks:allow` ignored), on a root or staged `.gitleaksignore`, on a failing `npm run --if-present check`, and when `gitleaks` is not on `PATH`. It uses `"$(git rev-parse --path-format=absolute --git-common-dir)/../private/gitleaks.toml"` when present, else `.gitleaks.toml`. `commit-msg` exits 1 on a commitlint failure, on a case-insensitive match of `co-authored-by:.*(claude|anthropic)`, `claude-session`, `generated with`, and on a gitleaks finding in the message. `pre-push` exits 1 when any remote ref on stdin is `refs/heads/main`.

- [ ] **Step 1: Write failing checks.** In a scratch clone of the branch, stage a file with a fake Doc URL and run `git commit`. Expected today: the commit succeeds, which proves no guard exists.
- [ ] **Step 2: Write the files** above with the contract. Hook files are POSIX `sh`, executable on disk (`chmod +x`) and mode 100755 in git (`git update-index --chmod=+x` after staging).
- [ ] **Step 3: Install.** `npm install`. Expected: `git rev-parse --git-path hooks` prints a path ending in `.githooks`.
- [ ] **Step 4: Prepare the scratch clone.** `git clone -b chore/harness-setup <main checkout> <scratch>/guard`. The files of this task are not committed yet, so copy them from the worktree into the clone, then run `npm install` there. Create a fake `<scratch>/guard/private/gitleaks.toml` with one test term, beside the clone's `.git`, and add a worktree of the clone for Review Focus 1.
- [ ] **Step 5: Run the guard checks** in that clone and its worktree. Each must exit 1 with a readable message: commit on `main`, staged `private/x`, staged `.env`, a staged fake API key, fake Doc URL, a private term (Review Focus 1), subject over 72 characters, 6-line body, each attribution variant (Review Focus 2), `git push --dry-run origin HEAD:main`, `refs/heads/main`, `+main` (Review Focus 3), `PATH` without gitleaks (Review Focus 4). Each must exit 0: a valid commit on a feature branch, the synthetic hex hash (Review Focus 5), a commit in a clone without `private/` (Review Focus 4).
- [ ] **Step 6: Show and commit.** Message `chore: add git guards with gitleaks and commitlint`, with no trailers. Check with `git log -1 --format=%B`. From now on the hooks run on every commit.

### Task 5: Claude Code settings (commit 3)

**Files:**
- Create: `.claude/settings.json`

**Interfaces:**
- Produces: the permissions, `disableBypassPermissionsMode`, `attribution`, Impeccable marketplace pin `skill-v4.8.0`, and the inline SessionStart and CwdChanged hook, exactly as listed in the spec's "`.claude/settings.json`" section.

- [ ] **Step 1: Write the file.** The hook command derives the owner from `git remote get-url origin` as the path segment before the repo name, after `:` or `/`, so an SSH URL with a host alias yields `pstysz`. It runs `gh auth token -u <owner>` and appends `export GH_TOKEN=...` to `"$CLAUDE_ENV_FILE"` only on success. Tasks 11 and 13 depend on this hook, because the active `gh` account today gets 404 on this repo.
- [ ] **Step 2: Validate.** `node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json','utf8'))"`. Expected: no output.
- [ ] **Step 3: Show and commit.** Message `chore: add Claude Code project settings`.
- [ ] **Step 4: Owner restarts the session** with `claude --continue` in the worktree directory. Execution resumes at Task 6. Then check: `gh api user --jq .login` prints `pstysz`. Run `cd docs` in one Bash call and `gh api user --jq .login` in the next. Expected: `pstysz`. A Bash call with `git commit --no-verify` is denied. `git clean -fdx --dry-run` and `rm -rf private/x` are denied. `git clean -n` shows the owner prompt. An edit of `CLAUDE.md` shows the owner prompt.

### Task 6: Agent instructions (commit 4)

**Files:**
- Create: `AGENTS.md`, `.claude/rules/core.md`, `.claude/rules/data.md`, `.claude/rules/docs.md`
- Modify: `CLAUDE.md` (becomes `@AGENTS.md` only)

**Interfaces:**
- Consumes: the rules of the current `CLAUDE.md`, the spec's "Agent instructions in three layers" section and its stack list.
- Produces: `AGENTS.md` headings `## Project`, `## Stack`, `## Layout`, `## Rules`, `## Main session`. Rules file frontmatter `paths:` lists exactly the globs in the spec.

- [ ] **Step 1: Write the files.** Every rule from the old `CLAUDE.md` survives in `AGENTS.md`. The "Main session" section carries the spec's bullets. Run `wc -l AGENTS.md` while writing. The budget is tight, so the "not added" stack sentence stays one line.
- [ ] **Step 2: Check size.** `wc -l AGENTS.md`. Expected: 60 or fewer.
- [ ] **Step 3 (owner): Check loading.** The agent reads a scratch file under `packages/core/`, not committed. The owner runs `/memory` and reports. Expected: `core.md` listed. After reading a file under `docs/` in a fresh session, `core.md` not listed.
- [ ] **Step 4: Show and commit.** Message `docs: add AGENTS.md and path-scoped agent rules`.

### Task 7: Templates (commit 5)

**Files:**
- Create: `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/feature.md`, `.github/ISSUE_TEMPLATE/bug.md`, `docs/adr/0000-template.md`, `docs/adr/0001-record-architecture-decisions.md`

**Interfaces:**
- Produces: ADR file name pattern `docs/adr/NNNN-kebab-title.md`. ADR sections `Status`, `Context`, `Options`, `Decision`, `Consequences`. Status values `Proposed`, `Accepted`, `Superseded by NNNN`.
- Produces: PR template sections `Why`, `What changed`, `Decisions` (checkbox "ADR added or updated"), `Verification`, `Closes #`, at most 15 lines.

- [ ] **Step 1: Write the files.** Issue templates carry an "Acceptance criteria" list.
- [ ] **Step 2: Show and commit.** Message `docs: add PR, issue and ADR templates`.

### Task 8: Status, README, seed and legacy reference (commit 6)

Split by who may read the source. Step 1 is native, because the source is in `private/`.

**Files:**
- Modify: `app/index.html` (sanitized v6), `docs/legacy-app.md`, `docs/status.md`
- Create: `README.md`, `seed/L01.json`, `seed/H01.json` (synthetic)
- Modify: `seed/student.json` (synthetic)

**Interfaces:**
- Consumes: lesson schema from `docs/legacy-app.md` (schemaVersion 1).
- Produces: `docs/status.md` sections `## Now` and `## Log`.

- [ ] **Step 1 (native): Sanitize the legacy app.** Copy `private/legacy/index.html` to `app/index.html`, apply every line of `private/replacements.txt` in both case forms, replace the `STUDENT_ID` constant's value with a placeholder, and remove the artifact-specific capability declarations. Run `gitleaks dir app/index.html --config <main checkout>/private/gitleaks.toml`. Expected: no leaks. Then the owner deletes `private/replacements.txt` with `! rm`, because the deny rule blocks the agent, per `private/README.md`.
- [ ] **Step 2: Synthetic seed.** Source values use the `tutor` token from Task 1. One lesson and one homework with invented English content, each with at least one vocab item, one correction, one grammar rule and one exercise of each type `gap`, `choice`, `fix`, `translate`. `student.json` with neutral values and a placeholder `fileId`.
- [ ] **Step 3: Write `docs/status.md`, `README.md`, and in `docs/legacy-app.md` the sanitized-reference note and the iOS note: push works only for an app added to the Home Screen.**
- [ ] **Step 4: Show and commit.** Message `docs: refresh status, readme, legacy reference and test seed`.

### Task 9: Project rename (commit 7)

The product is RepENtitor and the GitHub repo is `pstysz/repentitor`. Local paths under `<main checkout>` stay until Task 16, because the worktree lives there.

**Files:**
- Modify: `package.json` (`"name": "repentitor"`, add `"license": "MIT"`), `package-lock.json` (regenerated), `.claude/marketplace/.claude-plugin/marketplace.json` (`name`, `owner.name` and `description` say `repentitor`), `.claude/settings.json` (marketplace key `repentitor`, plugin key `impeccable@repentitor`), `.gitleaks.toml` (`title = "repentitor"`), `AGENTS.md` (line 1 `# RepENtitor`)

**Interfaces:**
- Produces: marketplace name `repentitor`, plugin id `impeccable@repentitor`. The SHA pin inside `marketplace.json` stays unchanged.

- [ ] **Step 1: Edit the files.** Edits of `.claude/settings.json`, `.claude/marketplace/**` and `AGENTS.md` show the owner prompt. Then `npm install --package-lock-only`.
- [ ] **Step 2: Check.** `git grep -n -i 'en-tutor' -- . ':!docs/superpowers'`. Expected: no output. Both JSON files parse with `node -e`. `git diff package-lock.json` changes only the two `name` fields.
- [ ] **Step 3: Show and commit.** Message `chore: rename project to repentitor`.

### Task 10: Harness spec follows the product model (commit 8)

**Files:**
- Modify: `docs/superpowers/specs/2026-11-03-harness-design.md`
- Add: `docs/superpowers/specs/2026-11-04-product-model-design.md` (approved, unchanged), this plan with Tasks 9 to 16 rewritten, `.claude/lessons.md` (pending owner lessons)

**Interfaces:**
- Consumes: the product design's "Stages: build", "Stages: platform and launch", "New or changed ADRs" and "Cost guards" sections.
- Produces: a "Stages" table of 12 rows, N 0 to 11: Setup, Core logic, Data, App MVP, App complete, Claude integration, Automation, Platform, Delivery, Cutover, Public launch, Publish the repository. Tasks 13 to 15 rely on these names and numbers.

- [ ] **Step 1: Header and decisions.** Revision 5, 2026-11-04, revised by the product design. Decision rows: "Claude API cost guards" and "Google Doc access" point to the product design sections. New rows: the product model (public service, self sign-up, admin) and the name RepENtitor with repo `pstysz/repentitor`. Also UI languages `en` and `pl`, and the MIT license.
- [ ] **Step 2: Stages table.** The 12 rows above. Scope lines merge the old scope with the product design's change column. Reminders move from "Delivery" to "App complete".
- [ ] **Step 3: Part C.** The ADR list equals the file list of Task 12. The line "Auth with Google and one `studentId` custom claim" goes. The estimate becomes 23 to 28 days.
- [ ] **Step 4: Other sections.** "Agent instructions": the catalog sentence names `en` and `pl`, and the stack list adds Identity Platform, App Check, Performance Monitoring, Cloud Logging, Error Reporting, Cloud Monitoring and Secret Manager. "Deferred to stages" gets "Platform" and "Public launch" rows from the product design. "Commit order" lists the 12 commits of this plan. "Verification" uses `repos/pstysz/repentitor` and 12 milestones. Drop every "owner decided" aside and split the marketplace sentence over 20 words.
- [ ] **Step 5: Check.** `grep -n -E 'studentId. custom claim|repos/pstysz/en-tutor|14 to 18|owner decided' docs/superpowers/specs/2026-11-03-harness-design.md`. Expected: no output. `awk '/^## Stages/,/^Cutover runs/' docs/superpowers/specs/2026-11-03-harness-design.md | grep -c '^| [0-9]'` prints `12`.
- [ ] **Step 6: Show and commit.** Message `docs: revise harness spec for the public product model`.

### Task 11: Agent rules and docs follow the product model (commit 9)

**Files:**
- Modify: `AGENTS.md`, `.claude/rules/data.md`, `README.md`, `docs/status.md`
- Create: `seed/profile.json`

**Interfaces:**
- Consumes: the product design's "Learner profile", "Languages" and "Data model changes" sections, stage names from Task 10.
- Produces: `seed/profile.json` in the `users/{uid}` profile shape with keys `displayName`, `origin`, `nativeLanguage`, `level`, `timezone`, `interests`, `uiLanguage`, `reminders` (`time`, `days`). Stage specs use it as a fixture.

- [ ] **Step 1: `AGENTS.md`.** Project: a public service with self sign-up and an admin. Stack: the additions of Task 10 Step 4. Rules: UI text in `en` and `pl` catalogs, explanations in the profile's native language, content written only by functions, profile and progress written by their owner, ADRs in `docs/adr/`, no AI attribution anywhere, `docs/status.md` updated every session and every PR. At most 60 lines.
- [ ] **Step 2: `.claude/rules/data.md`.** Keep the `paths` globs. Bullets: content under `students/{studentId}` written by functions only. Profile, settings and progress under `users/{uid}` written by their owner. The `studentId` field written by functions only. Reports created by the learner, updated by functions. Admin actions only through functions that check the `admin` claim. Emulator tests for every rule.
- [ ] **Step 3: `README.md` and `docs/status.md`.** README: what the service is, status, Markdown links to `AGENTS.md`, `docs/architecture.md`, `docs/adr/` and the product design. Status: stage names from Task 10. Every sentence at most 20 words.
- [ ] **Step 4: `seed/profile.json`.** Synthetic values: `displayName` `Learner`, `origin` `Poland`, `nativeLanguage` `pl`, `level` `B1`, `timezone` `UTC`, `interests` `["cooking", "music"]`, `uiLanguage` `en`, `reminders` `{ "time": "19:00", "days": [1, 3, 5] }`.
- [ ] **Step 5: Check.** `wc -l AGENTS.md` prints 60 or fewer. `grep -rn -i -E 'polish learner|only locale|studentId. claim|allowlist' AGENTS.md .claude/rules README.md docs/status.md` prints nothing. `node -e` parses `seed/profile.json`.
- [ ] **Step 6: Show and commit.** Message `docs: align agent rules and docs with the public product model`.

### Task 12: ADRs (commit 10)

The main session writes a neutral brief per ADR from a private review report, the harness spec and the product design. It re-checks each cited source. Implementers get only the brief. Where the review argued from one learner on a private instance, the product design wins.

**Files:**
- Create: `docs/adr/0002-firestore-location.md`, `0003-firebase-hosting-and-functions-on-blaze.md`, `0004-react-vite-pwa.md`, `0005-lesson-pipeline-code-and-claude-api.md`, `0006-lesson-sources-and-splitting.md`, `0007-auth-open-signup-and-admin.md`, `0008-progress-per-lesson.md`, `0009-repo-tests-ci.md`, `0010-delivery-and-release.md`, `0011-migration-dual-run-rollback.md`, `0012-claude-api-cost-guards.md`, `0013-agent-driven-workflow.md`, `0014-learner-profile.md`, `0015-google-doc-access.md`, `0016-error-reports-and-issues.md`, `0017-ui-languages.md`, `0018-observability.md`, `0019-privacy-and-data-rights.md`

**Interfaces:**
- Consumes: ADR template from Task 7.
- Produces: the file names above, linked from `docs/architecture.md` in Task 13.

- [ ] **Step 1: Write the ADRs.** Each has at least two options with trade-offs. 0005 lists the open checks and the model split fallback, and refers to the import cap in ADR 0012. 0006 holds the port, the splitting strategies and one source per learner. 0007 holds sign-up with email and Google, verified email, the blocking function and the `admin` claim. 0009 records Biome and the floating-promise gap check. 0012 holds every cost number, including the new-account pool, the sign-up cap and the Google Cloud budget with its two thresholds. It also holds the model per task class, the allowlist and the prices. 0013 records why the workflow has approval gates, guards and review seats, and the Impeccable pin, without restating the rules in `AGENTS.md`. 0014 holds the CEFR level list and the model suggestion. 0015 to 0019 carry the rejected options named in the product design.
- [ ] **Step 2: Check one source of truth.** `grep -rn -E '200 requests|50 USD|20 USD|3 USD|5 USD|europe-central2' docs/ --exclude-dir=adr --exclude-dir=superpowers`. Expected: no output.
- [ ] **Step 3: Show and commit.** Message `docs: record architecture decisions as ADRs`.

### Task 13: Architecture overview (commit 11)

**Files:**
- Modify: `docs/architecture.md` (full rewrite)

**Interfaces:**
- Consumes: ADR file names from Task 12, the stage table of Task 10, the spec's "Deferred to stages" table.
- Produces: stage headings `### Stage <N>: <name>` for the 12 stages, from `### Stage 0: Setup` to `### Stage 11: Publish the repository`. GitHub anchors follow, for example `#stage-7-platform`. Task 14 links to them.

- [ ] **Step 1: Write the overview.** Sections: context, roles, NFRs, C4 context and container diagrams in Mermaid, data flow, data model sketch with a read budget for many learners, offline, backup and export, cost guards, observability with alerts, privacy, decisions index (one line and link per ADR), work plan with the estimate of 23 to 28 days. Each stage section has goal, scope, exit criteria, dependencies and its deferred items.
- [ ] **Step 2: Check.** Every ADR file is linked once. No rationale paragraphs outside ADRs. Mermaid rendering is checked in Task 14 after the push.
- [ ] **Step 3: Show and commit.** Message `docs: rewrite architecture overview around ADRs and stages`.

### Task 14: GitHub setup (native, main session, between commits 11 and 12)

**Interfaces:**
- Consumes: stage anchors from Task 13.
- Produces: 12 milestones titled `Stage <N>: <name>`, from `Stage 0: Setup` to `Stage 11: Publish the repository`, labels, issues. Each mutating call shows the owner prompt.

- [ ] **Step 1: Push the branch.** Owner approves the push. Check that the Mermaid diagrams of `docs/architecture.md` render on the branch page.
- [ ] **Step 2: Repo settings.** `gh api -X PATCH repos/pstysz/repentitor -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK -F delete_branch_on_merge=true`.
- [ ] **Step 3: Labels.** Delete the defaults other than `bug`, `enhancement`, `documentation`, URL-encoding names with spaces (`good%20first%20issue`, `help%20wanted`). Create `chore`.
- [ ] **Step 4: Milestones.** One per row of the "Stages" table, in order, so 12 in total with `Stage 11: Publish the repository` last. Description: one sentence plus the anchor link on `main`, valid after merge.
- [ ] **Step 5: Issues.** Five in `Stage 11: Publish the repository`, two in `Stage 9: Cutover`, neutral titles, label `chore`.
- [ ] **Step 6: Check.** `gh api repos/pstysz/repentitor/milestones --jq '.[].title'`. Expected: the 12 titles in table order. `gh api repos/pstysz/repentitor/labels --jq '.[].name' | sort` prints `bug`, `chore`, `documentation`, `enhancement`.

### Task 15: Migration doc and close-out (commit 12)

**Files:**
- Modify: `docs/migration.md`, `docs/status.md`, `docs/superpowers/specs/2026-11-03-harness-design.md` (status line only)

- [ ] **Step 1: Rewrite `docs/migration.md`:** trial migration from `private/seed/`, content API step removed, the legacy data becomes the operator's account, the import accepts the live legacy export by `schemaVersion` and shape and not by its format id, two-week dual run, success criterion, rollback, link to ADR 0011.
- [ ] **Step 2: `docs/status.md`:** "Now" points at the "Core logic" milestone, log entry links the milestones.
- [ ] **Step 3: Spec status** becomes "implemented on `chore/harness-setup`, effective on merge". Its commit-order list names the plan file in commit 1, as it landed.
- [ ] **Step 4: Show and commit.** Message `docs: update migration plan and close harness setup`.

### Task 16: Verification, PR and merge (native, main session)

- [ ] **Step 1: Run every item of the spec's "Verification" section** that Tasks 4 to 6 did not already cover: `GH_TOKEN` in a subagent's Bash, hooks mode 100755 after a fresh clone, a subagent's `git commit` shows the owner prompt. Owner action: run `/code-review` on a scratch change that breaks one `AGENTS.md` rule and one `.claude/rules/` rule, and report whether both are cited.
- [ ] **Step 2: Whole-branch review** with `superpowers:requesting-code-review` in a fresh context. It triages the deferred minors in the ledger.
- [ ] **Step 3: Owner approves the push. Open the PR** with `gh pr create --body-file` from the template. Title `chore: add development harness and revise architecture`. The title passes `npx commitlint` and the body passes `gitleaks stdin` first.
- [ ] **Step 4: PR seats.** `/code-review`. Post one comment with the dry-run evidence of Tasks 4 to 6 and 16 and the review record. Fixes go through approved commits.
- [ ] **Step 5: Owner approves the squash merge.** Then the session leaves the worktree directory. From the main checkout: `git -C <main checkout> pull`, `git -C <main checkout> worktree remove <worktree>`, `git -C <main checkout> branch -D chore/harness-setup`, and remove the two `.git/info/exclude` lines. The owner deletes the review reports whose trigger is "the harness PR is merged" with `! rm`, per `private/README.md`, because the deny rule blocks the agent.
- [ ] **Step 6: Post-merge checks in the main checkout.** Owner runs `/plugin marketplace list`. Expected: `repentitor` and `impeccable@repentitor`.
- [ ] **Step 7: Folder rename (owner, outside any session).** Rename `<main checkout>` to `repentitor`. Rename the Claude project memory directory to match the new path. A new session in the renamed checkout updates the absolute paths in the Claude memory files and in `private/README.md`.
