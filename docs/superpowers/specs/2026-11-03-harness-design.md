# Development harness design

Historical design record. Current decisions live in `docs/architecture.md` and `docs/adr/`. ADR numbers here predate the 2026-11-05 renumbering.

Started 2026-11-03. Revision 5, 2026-11-04. Status: implemented on `chore/harness-setup`, effective on merge. Five
independent reviews shaped it. The product model design, `2026-11-04-product-model-design.md`,
revises Part C and the stages.

## Intent

The app is built by AI agents under human control. Before the first build stage, the repository
needs a harness. It makes the agreed workflow the default and the unsafe path hard. The repo
stays private until the end of the project but is held to public standards from now on.

The harness is configuration, not code. The installed `superpowers` plugin (v7.0.0) runs the
workflow. Claude Code settings, standard tools (gitleaks, commitlint) and three short git hooks
enforce the rules. Project-specific rules are short prose in `AGENTS.md` and `.claude/rules/`.

## Goals

- Every work unit follows one path: spec, plan, worktree, implementation with TDD, review, PR,
  merge.
- The owner approves the spec, the plan, every commit, every push and every merge.
- No private data reaches git or PR text: Google Doc IDs, private links, session links, API keys,
  personal email, third-party personal data, real lesson content.
- `gh` acts as the repo owner's account in this repo while other repos on the machine keep theirs.
- Every architectural decision is recorded with alternatives and trade-offs.
- Docs, commits and PR descriptions are English and public-grade.

## Non-goals

- CI workflows. They arrive in the "Core logic" and "Delivery" stages. See "Deferred to stages".
- Formatter and linter. They arrive with the tooling in the "Core logic" stage.
- Server-side branch protection. GitHub returns 403 for rulesets on a private repo on the Free plan.

## Anti-goals

- Custom code where an established tool or a setting does the job.
- Rules that live only in prose when a setting or a git hook could enforce them.
- AI attribution in commits or PRs. Commits carry no assistant credit.
- The same rule or fact written in two places.

## Stages

The work plan in `docs/architecture.md` uses these names. Every other document refers to a stage
by its name, never by a number alone. Each stage is one GitHub milestone `Stage <N>: <name>`.

| N | Name | Scope in one line |
|---|---|---|
| 0 | Setup | owner tasks: Firebase project on Blaze, Firestore location, budget alerts, Anthropic key and spend limit, Identity Platform, App Check, domain, Google Cloud budget topic, Docs API, runtime service account, learner-shared Doc read test, Workload Identity Federation |
| 1 | Core logic | `packages/core` (answer checking, SRS, mix, stats, Doc flatten, split, hash, zod lesson schema, `crossword` builder), repetition algorithm ADR, Vitest, basic CI |
| 2 | Data | Firestore model with per-lesson progress, rules for many learners and the `admin` claim with emulator tests, trial import from `private/seed/`, JSON export, onboarding creates `studentId` |
| 3 | App MVP | sign-up, onboarding, profile, `en` and `pl` UI, lessons, training, progress, PWA shell, offline cache, client error handler, Performance Monitoring, telemetry counters, design step first, seeded content with a sync stub |
| 4 | App complete | my words, hard items, progress charts, export, settings, report form, reminders with FCM in the learner's timezone |
| 5 | Claude integration | lesson pipeline as library and CLI with structured outputs and golden tests, profile-aware prompts, model split fallback, import cap, interactive model features (level 2 hints, "ask Claude", sentence grading, word suggestions), level suggestion, per-user and global cost guards, model call logs |
| 6 | Automation | scheduled sync per learner, reports trigger, sanitized GitHub issues, daily backup function, structured logs, email alerts |
| 7 | Platform | admin panel with Health and Telemetry, audit log, block user, account deletion, registration switch, per-user limit override, model per task class, full App Check, uptime check, maintenance mode, budget hard stop |
| 8 | Delivery | production deploy from CI, PR previews, Playwright smoke paths, release-please |
| 9 | Cutover | two-week dual run, final export and import as the operator's account, rollback plan, legacy jobs disabled |
| 10 | Public launch | domain, privacy policy, terms, open registration, cost monitoring |
| 11 | Publish the repository | the checklist that makes the repo public |

Cutover runs only after the "Automation" stage, so sync is automatic from day one.

## Decisions taken by the owner

| Topic | Decision |
|---|---|
| Harness shape | settings, one inline hook, three git hooks, gitleaks and commitlint configs, `AGENTS.md` and `.claude/rules/`. No custom scripts beyond the git hooks, no project skills, no custom agent |
| `gh` identity | the inline hook, see "`.claude/settings.json`" |
| Approvals | owner approves spec, plan, each commit, each push, each merge. Subagents never commit. Opening a PR needs no separate approval |
| Commit and review order | the main session commits each finished task after showing the diff. The task reviewer reads that commit. Review fixes are further approved commits. Squash merges them into one commit on `main` |
| Planning and tracking | layered. Architecture and the stage plan are decided up front in `docs/architecture.md`. Detailed tasks come from the superpowers spec and plan of each stage. Each stage is a milestone. A bug, idea or finding outside the running stage becomes an issue. `docs/status.md` is a handoff note |
| Releases | release-please, one version and one changelog for the whole repo, from the "Delivery" stage. Squash titles drive it. A breaking change uses `!` in the title, because the squash body is blank |
| Attribution | none, set in the Claude Code `attribution` setting and checked by `commit-msg` |
| Agent instructions | three layers: `AGENTS.md` (at most 60 lines) for every agent, `.claude/rules/*.md` with `paths` for areas, `docs/status.md` and `.claude/lessons.md` read by the main session at start. `CLAUDE.md` is `@AGENTS.md` only |
| Spec and plan paths | `docs/superpowers/specs/` and `docs/superpowers/plans/`. Overrides the global `tasks/todo.md` rule |
| Review seats | superpowers code-reviewer per task and per branch, `security-guidance` on every commit, `/code-review` on the PR, `/security-review` when the change touches rules, functions or auth, `/impeccable critique` on UI PRs |
| Merge | squash only. PR title becomes the commit on `main` |
| `main` protection | git hooks plus Claude Code deny rules until the repo is public |
| Commit format | Conventional Commits, English, checked by commitlint. Minimal `package.json` lands in this PR |
| Commit email | GitHub noreply `3833002+pstysz@users.noreply.github.com` |
| Secret and private-data scanning | gitleaks with project rules in `.gitleaks.toml` and private terms in `private/gitleaks.toml` |
| Lint and format | Biome, from the "Core logic" stage |
| UI design | Impeccable plugin, project-scoped and pinned. The "App MVP" stage starts with mockups and `DESIGN.md` |
| Private files | all in `private/` of the main checkout, excluded from git. `private/README.md` is their single index |
| History | rewritten now with `git-filter-repo`, while the repo has 0 PRs |
| Architecture revision | in the same PR as the harness, Part C |
| Product model | a public service with self sign-up, learner and admin roles, the operator's model key behind guards. See the product design |
| Name and license | RepENtitor, repo `pstysz/repentitor`, MIT license |
| UI languages | `en` and `pl` from a message catalog |
| Claude API cost guards | per-user, global and Google Cloud limits. See the product design, Cost guards |
| Legacy app source | fresh export of the live artifact, sanitized, replaces `app/index.html` |
| Firestore location | `europe-central2` (Warsaw), immutable. Functions in the same region |
| Lesson sources | behind a port, Google Docs adapter only for now |
| Google Doc access | the learner shares the doc with a dedicated runtime service account, read access. See the product design, Lesson sources |
| Docs split | `docs/architecture.md` describes the current shape and links to ADRs. ADRs hold rationale and numbers |
| Real lesson data | out of git, kept in `private/seed/` |

## End-to-end flow for one work unit

The same flow serves a stage and an issue. 🔒 marks an owner approval.

| # | Step | Mechanism |
|---|---|---|
| 0 | Pick the work: the next stage milestone or an issue in it, as `docs/status.md` points | main session |
| 1 | Brainstorm, write the spec. 🔒 spec | `superpowers:brainstorming` |
| 2 | Write the plan. 🔒 plan | `superpowers:writing-plans` |
| 3 | Worktree, then rename its branch to `<type>/<issue>-<slug>` or `stage-<N>-<slug>` | `superpowers:using-git-worktrees`, `git branch -m` |
| 4 | Per task: implementer subagent with TDD, no commit | `superpowers:subagent-driven-development`, `test-driven-development` |
| 5 | Main session shows the diff and a Conventional message. 🔒 commit | `permissions.ask` |
| 6 | Git hooks run: gitleaks, commitlint, `npm run --if-present check` | `.githooks/` |
| 7 | Task reviewer in a fresh context reads that commit. Fixes repeat steps 4 to 6 | `superpowers:requesting-code-review` |
| 8 | Whole-branch review in a fresh context, full verification | `requesting-code-review`, `verification-before-completion` |
| 9 | `docs/status.md` updated. 🔒 push. PR opened with `gh pr create --body-file` from the template, title in Conventional format, `Closes #N` for an issue | `finishing-a-development-branch`, PR option only |
| 10 | CI on the PR: check, PR title, gitleaks, emulator tests, preview deploy | GitHub Actions, from the "Core logic" and "Delivery" stages |
| 11 | PR seats run. Their findings and the dry-run evidence go into one PR comment. Fixes go through steps 5 to 7 | plugins, `superpowers:receiving-code-review` |
| 12 | 🔒 squash merge. Then `git worktree remove` and local branch deletion, because the PR option of `finishing-a-development-branch` keeps the worktree | `permissions.ask`, main session |
| 13 | release-please updates the release PR. Merging it tags the version, writes the changelog and deploys production | GitHub Actions, from the "Delivery" stage |

## Part 0: private files (main checkout, before Part A)

`private/` and `.claude/worktrees/` are in `.git/info/exclude` already, until `.gitignore` lands.
A Claude session inside a worktree cannot write to the main checkout with the edit tools. Edits
to `private/` happen from a main-checkout session or by copying a file from the session
scratchpad.

`private/README.md` lists every private and local item with its purpose and removal trigger. It
is the only place for those triggers. Items this spec relies on:
- `legacy/index.html` and `drafts/`: exist already.
- `gitleaks.toml`: `[extend]` the repo's `.gitleaks.toml` and add one rule with the private terms:
  tutor name, platform, the learner's profession, schedule, timezone, hobbies and city, and
  forbidden wording. The owner's own name is not a term.
- `replacements.txt`: the same terms with neutral replacements, in `git-filter-repo
  --replace-text` format.
- `seed/`: real lessons, from Part A step 1.
- `brew install gitleaks` on the owner's machine.

## Part A: history cleanup (runs first, directly on `main`)

Rewriting history after the first PR breaks the diff view of every closed PR (GitHub docs,
"Removing sensitive data"). The repo has 0 PRs, so this is the last free moment.

1. Copy the real `seed/*.json` to `private/seed/`. Stage "Data" imports it into the Firestore
   emulator. The final import in stage "Cutover" comes from an export of the legacy database.
2. Write a bundle of the current `main` to `private/backup/`. No backup tag, because a tag could
   be pushed by mistake.
3. Run `git-filter-repo` on a fresh clone:
   - drop `seed/L*.json` and `seed/H*.json` from all commits,
   - apply `private/replacements.txt` to every blob. It holds the tutor name, the platform, the
     learner's profession, English level, lesson schedule, timezone, hobbies, city and the doc
     title. The old student id becomes `{studentId}`. The owner's name is not replaced
     anywhere, because LICENSE, commit authors and docs carry it,
   - rewrite author and committer email to the noreply address.
   `seed/student.json` stays in history in its sanitized form, and is replaced by a synthetic one
   in Part B.
4. Verify: `gitleaks git` with `private/gitleaks.toml` over the rewritten history is clean. File
   tree matches `main` minus the dropped files.
5. The owner runs `git push --force-with-lease origin main` by hand, with the `!` prefix in the
   session. This is the only force push of the project.
6. Set repo-local `user.email` to the noreply address. Reset the main checkout and the harness
   worktree onto the new `main`. The worktree has no commits yet, so the reset loses nothing.
   Rename its branch from `worktree-harness-setup` to `chore/harness-setup`.

The legacy scheduled jobs keep running their own copies of the prompts. After Part A, `sync/*.md`
in the repo is a sanitized reference and differs from production. `docs/legacy-app.md` says so.
Old objects stay reachable by SHA on GitHub until garbage collection. An issue in the "Publish
the repository" milestone covers the purge.

## Part B: harness (branch `chore/harness-setup`, one PR)

### `.claude/settings.json`

- `permissions.ask`, `Bash` patterns:
  - git config: `git -c *`, `git * -c *`, `git config *`, `git * config *`. Git config keys are
    case-insensitive, so these forms could bypass the `core.hooksPath` deny rule.
  - `git commit *`, `git * commit *`, `git push *`, `git * push *`, `git clean *`,
    `git * clean *`, `gh pr merge *`, `gh * pr merge *`.
  - `firebase deploy *`, `firebase functions:secrets:set *`.
  - mutating `gh api` calls: for each flag F of `-X`, `--method`, `-f`, `-F`, `--field`,
    `--raw-field` and `--input`, the four forms `gh api F*`, `gh api * F*`, `gh * api F*` and
    `gh * api * F*`.
- `permissions.ask`, `Edit` patterns: `/.githooks/**`, `/.gitleaks.toml`, `/.gitleaksignore`,
  `/commitlint.config.*`, `/package.json`, `/.claude/settings.json`,
  `/.claude/settings.local.json`, `/.claude/rules/**`, `/.claude/marketplace/**`, `/AGENTS.md`,
  `/CLAUDE.md`. `Edit` rules also cover writes. In auto mode, writes to `.claude/` go to the
  classifier, not to the owner, so these rules are needed. A `prepare` script edit runs on the
  next `npm install`.
- `permissions.deny`, `Bash` patterns:
  - `* --no-verify*`, `* core.hooksPath*`, `git commit -n*`, `git * commit -n*`,
    `git commit * -n*`, `git * commit * -n*`.
  - force push: `git push --force*`, `git push * --force*`, `git * push --force*`,
    `git * push * --force*`, the same four forms with `-f`, `git push * +*`, `git * push * +*`.
  - `gh repo edit --visibility*`, `gh repo edit * --visibility*`, `gh * repo edit * --visibility*`,
    `gh repo delete*`, `gh * repo delete*`.
  - `git clean -*x*`, `git clean -*X*`, `git * clean -*x*`, `git * clean -*X*`.
  - `git * --output*`, `git * --ext-diff*`, `git * --textconv*`.
  - `rm *private/*`, `rm *private`, because `private/` is gitignored and holds the only copy of
    some files.
- Deny rules apply in every permission mode and inside compound commands. Hooks and deny rules
  are defense in depth. The owner prompt on every commit and push is the primary control until
  CI and rulesets arrive.
- `permissions.disableBypassPermissionsMode`: `"disable"`.
- `attribution`: `{ "commit": "", "pr": "", "sessionUrl": false }`. Needs Claude Code 2.1.281 or
  newer.
- `permissions.allow`: read-only git and `gh pr view|list|diff|checks` only. Named `npm run <script>`
  entries arrive with the scripts. A bare `npm run` allow would let an agent-added script run.
  `firebase emulators:*` is not allowed, because an emulator start runs functions code an agent
  can edit. Emulator starts go through normal permission handling.
- `extraKnownMarketplaces` with a local `directory` marketplace in `.claude/marketplace`, whose
  Impeccable entry pins the commit SHA behind the tag `skill-v4.8.0`, because a tag can be
  moved upstream. `enabledPlugins` for it. Updates are a reviewed change of
  the SHA. The relative path resolves against the main checkout, not a worktree. A worktree reads
  the marketplace file from `main`, so it loads only after merge.
- `hooks`: one inline command on SessionStart and CwdChanged. It reads the owner from the
  `origin` URL and appends `export GH_TOKEN=...` from `gh auth token -u <owner>` to
  `CLAUDE_ENV_FILE`. It does nothing when that account is not logged in. CwdChanged is needed
  because Claude Code clears `CLAUDE_ENV_FILE` on a directory change. It lives in the committed
  file, because `settings.local.json` does not exist inside worktrees. The hook takes effect in
  the next session or after a `cd` out and back.

### Git hooks: `.githooks/`

`package.json` sets `core.hooksPath` to `.githooks` in its `prepare` script, so `npm install`
installs the hooks. The path resolves per worktree. A check uses `git rev-parse --git-path hooks`,
because the deny rule blocks any command containing `core.hooksPath`.

| Hook | What it does |
|---|---|
| `pre-commit` | refuses a commit on `main`. Refuses staged `private/`, `.env*` or service account files. Runs `gitleaks git --staged --pre-commit` with `private/gitleaks.toml` of the main checkout (found via `git rev-parse --git-common-dir`), or `.gitleaks.toml` when the private file is absent. Fails closed when gitleaks is missing. Ignores inline `gitleaks:allow` and refuses a `.gitleaksignore`. Runs `npm run --if-present check` |
| `commit-msg` | runs commitlint. Refuses attribution lines. Runs `gitleaks stdin` on the message with the same config |
| `pre-push` | refuses any push to `main` |

### Tool configs

- `.gitleaks.toml`: `[extend] useDefault = true` plus rules for Google Doc and Drive URLs and IDs,
  `claude.ai` URLs with a path (artifacts, chats, sessions) but not the bare product name, and
  email addresses with an allowlist for GitHub noreply. The extend chain stays within gitleaks'
  depth limit of 2, and `extend.path` resolves against the working directory.
- `package.json`: devDependencies `@commitlint/cli` and `@commitlint/config-conventional`, the
  `prepare` script. The "Core logic" stage extends it into the monorepo root.
- `commitlint.config.js`: conventional config, header at most 72 characters, a small local rule
  for a body of at most 5 lines.

### Agent instructions in three layers

`AGENTS.md`, at most 60 lines, for every agent: what the project is, the stack, the layout, and
hard rules: privacy, English, no attribution, ADR per decision, verification before done, docs and
comments describe the system factually with no promotional or author-referential language.

The stack list, the only list of technologies in the repo. Runtime: TypeScript, React with Vite
and `vite-plugin-pwa`, Firebase (Firestore, Auth with Identity Platform, App Check, Hosting, Cloud Functions, FCM,
Performance Monitoring), Cloud Logging, Error Reporting, Cloud Monitoring, Secret Manager, the Claude API
through `@anthropic-ai/sdk`, `@googleapis/docs`, zod. Tooling: npm workspaces, TypeScript strict
with a shared `tsconfig.base.json`, Biome, knip, Vitest with `@vitest/coverage-v8`, Testing
Library with `user-event` and `jsdom`, `@firebase/rules-unit-testing`, Playwright, Firebase
emulators, GitHub Actions, gitleaks, commitlint, Dependabot, release-please. Agent tooling:
superpowers, code-review, security-guidance, Impeccable. Each library is installed in the stage
that first uses it. Not added: state library, date library, Turborepo, chart library, MSW.
UI text lives in a message catalog from the first view, with `en` and `pl` catalogs, so adding
a language is a new catalog file and no component changes.
Generated explanations for the learner follow the `nativeLanguage` field of the learner profile.
`docs/architecture.md` names technologies only on the container diagram.

A short section of `AGENTS.md` for the main session:
- At session start, read `docs/status.md` and `.claude/lessons.md`.
- The main session commits each task after showing the diff. Subagents never commit. When
  dispatching an implementer, drop the "Commit your work" step of the superpowers template and ask
  for a list of changed files instead. Implementation work never goes to a fork subagent, because
  a fork inherits the whole conversation.
- `finishing-a-development-branch` always takes the PR option. After the merge, remove the
  worktree and the local branch.
- Branch `<type>/<issue>-<slug>` or `stage-<N>-<slug>`. An issue's PR body has `Closes #N`.
- A breaking change has `!` in the PR title, because release-please reads only squash titles.
- `docs/status.md` is updated at the end of every session and in every PR.
- Before `gh pr create`, the title passes commitlint and the body passes `gitleaks stdin`.
- The PR body follows the template. Dry-run evidence and the review record go into one PR comment.
- Every one-time artifact in the repo gets a cleanup issue in the milestone whose end triggers
  its removal, when the artifact is created.
- A bug, idea or review finding outside the running stage's spec becomes an issue. It does not
  change the running stage.

`.claude/rules/`, each file with a `paths` frontmatter, loaded only for matching files:
- `core.md` for `packages/core/**`: no Firebase imports, pure functions, tests first.
- `data.md` for `firestore.rules`, `functions/**`, `tools/**`: account settings under
  `users/{uid}`, learning data under `students/{uid}` (owner writes profile, progress and legacy
  collections, functions write sources and lessons), the `admin` claim, report creation by the
  learner, emulator tests for rules.
- `docs.md` for `docs/**`: rationale and numbers live only in their ADR. An ADR's body is never
  edited after acceptance. A superseding ADR may change only the old ADR's status line.
- `ui.md` for `app/**`: created in the "App MVP" stage with `DESIGN.md`.

Known limitation: worktrees sit below the main checkout, so a worktree session loads the main
checkout's `CLAUDE.md` and `AGENTS.md` as well as the branch copies. This matters only while a
branch changes those files. The reviewer of such a PR reads the branch copy.

### Docs and repo files

- `.gitignore`: the existing entries plus `.claude/worktrees/`, `.claude/settings.local.json`,
  `CLAUDE.local.md`, `private/`, `node_modules/`.
- `AGENTS.md`: the project rules moved from `CLAUDE.md`, plus the content above. It is also the
  reader-facing description of the development process. There is no separate process document.
- `CLAUDE.md`: `@AGENTS.md`. Nothing else.
- `docs/adr/0000-template.md` and `docs/adr/0001-record-architecture-decisions.md`.
- `.github/pull_request_template.md`: Why, What changed, Decisions with an ADR checkbox,
  Verification summary, `Closes #`. Fifteen lines at most.
- `.github/ISSUE_TEMPLATE/feature.md` and `bug.md`: short forms with acceptance criteria. The
  "Automation" stage reuses `bug.md` for reports that need a code fix.
- `.claude/lessons.md`: exists in the worktree with two lessons.
- `docs/status.md`: a handoff note, not a tracker. "Now": current stage with its milestone link,
  current plan file, next step, what waits on the owner. "Log": the last ten entries, two lines
  each, older ones dropped because git and PRs keep the history.
- `docs/architecture.md` work plan: one section per stage of the "Stages" table, with goal, scope,
  exit criteria and dependencies, plus a short "Publish the repository" section.
- `docs/migration.md`: the trial migration reads `private/seed/`, not `seed/`.
- `docs/legacy-app.md`: `sync/*.md` is a sanitized reference, production runs its own copies.
- `README.md`: what the app is, status, links to docs. Minimal until the "App MVP" stage.
- `seed/`: one synthetic lesson and one synthetic homework in schemaVersion 1, plus a neutral
  `student.json`. They serve as test fixtures.

### GitHub setup (through `gh api`, between commits 11 and 12)

- Repo settings: squash merge only, `squash_merge_commit_title` `PR_TITLE`,
  `squash_merge_commit_message` `BLANK`, branch deletion on merge.
- Milestones: one per row of the "Stages" table, in order. Title `Stage <N>: <name>`.
  Description: the stage goal in one sentence and a link to its section in
  `docs/architecture.md`. Scope and exit criteria live only in that section.
- Labels: keep GitHub's defaults `bug`, `enhancement` and `documentation`, add `chore`, delete the
  other defaults.
- Issues, with neutral titles and no private paths:
  - in "Publish the repository": GitHub support purge of pre-cleanup objects, rulesets and
    required checks, secret scanning and push protection, key rotation, `CONTRIBUTING.md` pointing
    at `AGENTS.md`,
  - in "Cutover": remove `app/index.html` and `sync/*.md` after the dual run, disable the legacy
    scheduled jobs and the legacy artifact per the rollback plan.
- The `docs/status.md` log entry of commit 12 links the milestones.

## Part C: architecture revision (same PR)

Source: a private review report on `docs/architecture.md`, and the product model design. Firebase stays. The document is a decision log without NFRs, data model,
offline, backup, rollback, observability, privacy or diagrams, and its estimate is too low.

- Split of content, one source of truth per fact:
  - `docs/architecture.md` describes the current shape: context, NFRs, C4 context and container
    diagrams in Mermaid, data flow, data model sketch with a read budget, offline behaviour
    (Firestore persistent local cache, multi-tab), backup and JSON export, observability, privacy,
    work plan. Each decision appears as one line with a link to its ADR, never with its rationale
    or its numbers.
  - ADRs hold context, options, choice, consequences and every number (limits, regions, budgets).
  - This spec is a point-in-time design. After merge its status becomes "implemented" and the
    ADRs are the source of truth.
- ADRs in `docs/adr/`, one per decision, numbered from 0002:
  - 0002 Firestore location.
  - 0003 Firebase Hosting and Functions on Blaze.
  - 0004 React and Vite PWA, with a views rewrite and a 1:1 port of `packages/core` only.
  - 0005 Lesson pipeline as code plus Claude API, superseding old decision 4. It lists the open
    checks and the model split fallback. It refers to the import cap in ADR 0012.
  - 0006 Lesson sources behind a port, splitting strategies, one source per learner.
  - 0007 Open sign-up with email and Google, verified email, the `admin` claim, a blocking
    function for the registration switch.
  - 0008 Progress data model with one document per lesson.
  - 0009 Repo, tests and CI: npm workspaces, unequal test layers, Workload Identity Federation.
  - 0010 Delivery: squash merge, release-please, gitleaks and commitlint, Dependabot.
  - 0011 Migration with a two-week dual run, a success criterion and a rollback.
  - 0012 Claude API cost guards, the import cap and the Google Cloud cost cap.
  - 0013 The agent-driven workflow, its approval gates, guards and review seats.
  - 0014 Learner profile with a suggested CEFR level.
  - 0015 Google Doc access by sharing with the runtime service account. Rejected: user OAuth.
  - 0016 Error reports and GitHub issues from them.
  - 0017 UI languages and explanations in the native language.
  - 0018 Observability: logs, errors, alerts, own telemetry counters.
  - 0019 Privacy and data rights.
- Work plan in the order of the "Stages" table, estimate 23 to 28 days.
- `docs/migration.md`: content API step removed, the legacy data becomes the operator's account,
  dual run, rollback, success criterion.
- `docs/legacy-app.md`: points at the refreshed `app/index.html`. iOS push works only for an app
  added to the Home Screen, noted as a learner runbook item.
- `app/index.html`: replaced by the sanitized v6 export from `private/legacy/index.html`.

## Deferred to stages

These items go into the matching stage section of `docs/architecture.md` in Part C.

| Stage | Item |
|---|---|
| Core logic | `npm run check` (Biome, typecheck, unit tests), run identically by `pre-commit` and CI. CI checks the PR title with commitlint and the PR body with gitleaks. gitleaks in CI over full history. Dependabot, grouped weekly. Biome a11y and React hooks rules, plus its floating-promise rule if the current version has one, otherwise the gap goes into the ADR. knip, zod, coverage. `.editorconfig`, `engines`, `.nvmrc`. Revisit a dedicated architecture review seat after this stage's PR |
| Data | CI job on the Firestore emulator with Java and the emulator cache. JSON export script |
| App MVP | Design step before any view code: mockups for owner review, then `DESIGN.md` with palette, type scale, spacing and named anti-patterns, and `.claude/rules/ui.md`. Decisions after the mockups: styling approach, a small router or a hash router, an accessible primitives library, the message catalog library. `ui.md` adds the rule that no UI string is hard-coded in a component. `/impeccable audit` once at the end of the stage. README screenshots and CI badge |
| Claude integration | Prompts as versioned files, a zod schema per Claude output, golden tests on recorded responses |
| Automation | Structured logs and an alert on function errors. Reports that need a code fix become issues from `bug.md` |
| Platform | Admin panel with Health and Telemetry tabs, audit log, account deletion, registration switch. App Check enforced for Firestore and every function. Uptime check. Maintenance mode and budget hard stop, tested on a scratch project first |
| Delivery | release-please in manifest mode with one root package and one changelog. Its PRs need a GitHub App token, because PRs created with `GITHUB_TOKEN` do not trigger CI. axe checks in Playwright e2e. Lighthouse CI with a PWA assertion. `SECURITY.md` |
| Public launch | Domain, privacy policy and terms reviewed by the operator, open registration, cost monitoring |

## Commit order inside the PR

One PR, twelve commits, each reviewed on its own:
1. This spec, the implementation plan `docs/superpowers/plans/2026-11-04-harness-setup.md` and `.claude/lessons.md`, so the design is on the branch first.
2. `.gitignore`, `package.json`, commitlint config, `.gitleaks.toml`, `.githooks/`.
3. `.claude/settings.json`.
4. `AGENTS.md`, `CLAUDE.md`, `.claude/rules/`.
5. PR and issue templates, ADR template and ADR 0001.
6. `docs/status.md`, `README.md`, synthetic `seed/`, sanitized `app/index.html`,
   `docs/legacy-app.md`.
7. The project rename to RepENtitor.
8. This spec follows the product model design, which lands in the same commit.
9. Agent rules and docs follow the product model.
10. ADRs for the architecture decisions.
11. Rewritten `docs/architecture.md`.
12. `docs/migration.md`, `docs/status.md` pointing at the "Core logic" milestone, this spec marked
    implemented.

Before commit 2: gitleaks installed. After commit 2: `npm install`, which installs the hooks.
After commit 3: restart the session so the `gh` hook takes effect. Between commits 11 and 12: the
GitHub setup.

## Verification

One dry run per mechanism. The evidence goes into one PR comment:
- In a worktree session, `gh api user` returns the owner. After a `cd` out and back it still does.
- `GH_TOKEN` is visible in a subagent's Bash.
- A fresh clone plus `npm install` sets the hooks path, checked with `git rev-parse --git-path
  hooks`. Hook files keep mode 100755 after the clone.
- A commit on `main` is refused, tested in a scratch clone with the hooks installed.
  `git commit --no-verify` is denied. `git push --dry-run origin HEAD:main` is refused by
  `pre-push`.
- An edit of `AGENTS.md` or `.claude/settings.json` shows the owner prompt in auto mode.
- A staged fake API key, a fake Doc URL and a private term are each refused by gitleaks, through
  the `private/gitleaks.toml` extend chain.
- commitlint refuses a bad subject and a 6-line body. `commit-msg` refuses an attribution line.
- A subagent's `git commit` triggers the owner prompt.
- `/code-review` cites a rule from `AGENTS.md` and one from `.claude/rules/`. If it reads neither,
  the owner decides where those rules go, because `CLAUDE.md` holds only the import.
- A session editing `packages/core/` shows `core.md` loaded in `/memory`, and a session editing
  `docs/` does not.
- `AGENTS.md` is at most 60 lines.
- History checks from Part A step 4 pass.
- `gh api repos/pstysz/repentitor/milestones` lists one milestone per row of the "Stages" table, each
  description linking to an existing section of `docs/architecture.md`. The publish and cleanup
  issues exist in their milestones. Labels match the list.
- `gh api repos/pstysz/repentitor` shows squash merge only, PR title as squash title, blank squash
  body, branch deletion on merge.

## Left to the builder

Exact regexes, the inline hook command, the commitlint body rule, the synthetic lesson content,
neutral replacement words in Part A.

## Cleanup of one-time artifacts

Repo artifacts get cleanup issues, see "GitHub setup". Private and local artifacts are listed only
in `private/README.md`.
