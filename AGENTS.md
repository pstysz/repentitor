# RepENtitor

## Project
What the project is and its status: [README.md](README.md).

## Docs
Read a file when the task touches its subject.
- GitHub milestones and issues: current progress. The session start prints every open stage with open issues, and those issues.
- `docs/architecture.md`: target architecture and decisions. It is the source of truth.
- `docs/roadmap.md`: the stages with their scope and exit criteria.
- `docs/specs/`: the stage specs, named by subject. A new spec goes here, never in the default `superpowers` folder of a skill.
- `docs/legacy-app.md`: features and data model of the current app. It is a reference, not a copy target, per [Non-goals](docs/architecture.md#non-goals). The import of legacy progress is required.
- `docs/migration.md`: cutover plan.
- `docs/glossary.md`: project terms and the synonyms to avoid. Read it before writing any doc.
- `docs/architecture.md#stack`: the only list of product technologies. Read it before adding a dependency. Agent and local tools are in [Tooling](#tooling).

## Layout
- `packages/core`: pure logic and types (answer checking, SRS, stats)
- `packages/pipeline`: the lesson pipeline library (model client, cost, ledger, Batch, requests)
- `app`: PWA
- `functions`: Cloud Functions (Claude API proxy, reminders, admin actions)
- `firestore.rules`, `firebase.json`, `.firebaserc`
- `firestore.indexes.json`
- `seed/`: synthetic lesson JSON (schemaVersion 1) and a profile fixture. `tools/`: admin scripts.
- `.claude/rules/`: path-scoped rules. They load only when matching files are touched. A rule links to the doc that holds the fact and never copies it.
- `.claude/`: Claude Code reads settings, rules and plugins from the main checkout. A branch change there applies after the merge and a restart of each open session.

## Tooling
- Agent tooling: superpowers, code-review, Impeccable, ponytail.
- The Impeccable and ponytail plugins are pinned by commit SHA, because a tag can be moved upstream.
- Local tools: gitleaks 8.19 or newer, because the hooks use `--pre-commit` and `--ignore-gitleaks-allow`.
- gh 2.94.0 or newer, because blocker links use `gh issue create --blocked-by` and `gh issue edit --add-blocked-by`.
- Claude Code 2.1.341 or newer. The Bash sandbox fully protects worktree settings and hooks from 2.1.325. It hides saved cloud logins from its commands from 2.1.341.
- The Bash sandbox is on. `git worktree add` and `remove`, `git branch -D`, `npm ci` and a git command that rewrites harness files fail inside it. They run with `dangerouslyDisableSandbox: true`. In auto mode the classifier reviews each such call.
- In a worktree, a Bash call holds one command or a pipe. It has no loop, heredoc, brace group or `$` expansion such as `$(...)`, `$?` or `$TMPDIR`. Multi-step work goes in a script file written with Write and run with one plain command.
- Project settings hold no `allow` rule for Bash. Local settings must hold none either. Such a rule approves an unsandboxed call without the classifier.
- A "don't ask again" answer in a permission dialog adds a local `allow` rule. Remove it from `settings.local.json`.
- After a classifier block, stop and ask the owner. Never retry the action in another form.

## Rules
- Never commit secrets or private links. This covers Google Doc IDs (`<GOOGLE_DOC_ID>`), artifact URLs (`<ARTIFACT_URL>`), the app domain (`<APP_DOMAIN>`), API keys, service accounts and `.env*`.
- Write code, comments, docs, tests, fixtures, commits and PRs in English. Only UI locale catalogs, the legal texts in `app/legal/` and the recorded model responses in `seed/golden/` hold other languages.
- Docs and comments describe the system factually. Use no promotional or author-referential language.
- Docs, commits and PRs: short sentences with one idea each, no em-dashes, no semicolons. A prose section of a doc has at most 150 words.
- Never add AI attribution anywhere: commits, PRs, issues, docs, code or comments.
- Work in stages from `docs/roadmap.md`. Each PR has its own branch. Plan first, then code.
- A `feat` or `fix` PR closes an issue. A `docs`, `chore`, `ci` or `build` PR of up to about 20 lines needs no issue.
- A PR covers one spec section. A PR that grows past one section splits.
- A task plan lives where the [Stage rules](docs/roadmap.md#stage-rules) say. It is never committed.
- A harness change is never mixed with product work. A new protection mechanism has its own issue with an observed failure.
- Small process fixes from owner feedback share one PR without an issue. Its description names the observed problem of each fix.
- A hook or rule that guards only a preference, not security or data, is removed.
- Every change passes lint, typecheck and tests. Show the evidence before calling work done.

## Main session
- Skills hold the workflow steps: `create-issues` and `close-stage` in `.claude/skills/`, [flow:start-issue](.claude/skills/flow/skills/start-issue/SKILL.md) and [flow:land-branch](.claude/skills/flow/skills/land-branch/SKILL.md) in the flow plugin `.claude/skills/flow/`. Commit and PR text follows `commit-changes`.
- The owner gets a question only in the cases of [Owner questions](.claude/skills/flow/skills/start-issue/SKILL.md#owner-questions) of `flow:start-issue`. That section is the only list of cases of a worker. A flow planning session asks for the stage planning approval of [Flow steps](#flow-steps) through that path. Every question to the owner follows `ask-owner`.
- Merge gate: a PR merges without an owner approval once the conditions of `flow:land-branch` hold. The owner chose this on 2026-12-02 and 2026-12-03.
- The main session commits branch work in a worktree without asking.
- The judge of `flow:land-branch` gives the verdict on each review finding. The main session never rejects one.
- The [plan judge](.claude/skills/flow/skills/start-issue/SKILL.md#plan-judge) of `flow:start-issue` replaces the design and plan approval of an issue. It overrides a global plan check-in rule and the design and plan approval steps of plugin skills.
- A request to approve a stage spec or issue drafts is an `AskUserQuestion` call, never a chat question. This holds when a plugin skill asks for the approval in chat.
- Never give implementation work to a fork subagent.
- Only the main session reads or writes the gitignored `private/` folder.
- Every session starts in the main checkout and enters a worktree. The main checkout stays on `main`.
- A `create-issues` session changes no tracked file, so it needs no worktree.
- Branches: `<type>/<issue>-<slug>`, or `<type>/<slug>` for a PR without an issue.
- Every "Depends on" item of a new or edited issue also gets a native "blocked by" link. Add it with `gh issue create --blocked-by` or `gh issue edit --add-blocked-by`. Read blockers, the parent and sub-issues with `gh issue view N --json blockedBy,parent,subIssues`. The lists are under `.nodes`. Never use `gh api graphql` for them.
- A "Depends on" item with no issue yet gets the parked label of the flow config instead of a link. The label goes when the link is added.
- Each "Depends on" item that names an open issue has a native link. A native link without an item is valid. The start reads the native link. The tick adds a missing link, per [Upkeep](docs/specs/task-flow.md#upkeep).
- A one-time artifact gets a cleanup issue in the milestone that triggers its removal.
- A finding outside the stage's spec, such as a review or audit finding, becomes an issue only when it blocks an exit criterion of an open stage in `docs/roadmap.md`. That issue gets the milestone of that stage. Any other finding stays in the PR description, or in the close record for an audit, and gets no issue. Existing backlog issues come last in the order of [Pick](docs/specs/task-flow.md#pick) step 2. The priority label of the flow config or a queue place moves one earlier.
- A finding with a fix of up to about 20 lines in a file the branch already changes is fixed in that branch. It gets no issue.
- A whole-repository audit runs at a stage close, in `close-stage`, not during a stage.
- A review finding reaches the owner only in a case of [Owner questions](.claude/skills/flow/skills/start-issue/SKILL.md#owner-questions) of `flow:start-issue`. Otherwise the judge of [flow:land-branch](.claude/skills/flow/skills/land-branch/SKILL.md#judge) decides.
- Name work by its GitHub issue and PR numbers, never by a step, task or table row number.
- A required skill the session did not load still runs. Read its `SKILL.md` from the plugin cache and follow it.
- An owner correction goes to a rule, a skill or private memory. The repository has no lessons file.

## Flow steps
- Extra reviewers of the Review of `flow:land-branch`: `/security-review` in a `general-purpose` agent when `firestore.rules`, `functions/` or sign-in change. `/impeccable critique` in a `general-purpose` agent when files under `app/src/` that render UI change.
- The deploy targets of [Cleanup](.claude/skills/flow/skills/land-branch/SKILL.md#cleanup) step 5 of `flow:land-branch`:
  - The review site: job `review` of `preview.yml` deploys it on each merge to `main` that changes a path of the `push` filter of that file. It has no live version check.
  - Production: job `production` of `deploy.yml` deploys it when a release is created or on a manual run of `deploy.yml`. Its step "Check the live version" is the live version check. A merge without a release waits for the next release.
- A session that merges a release PR runs [Merge](.claude/skills/flow/skills/land-branch/SKILL.md#merge) steps 5 and 6 and the deploy target lines of Cleanup step 5 of `flow:land-branch` for that merge, with `-` as `<issue>`. It does so before it reports the release as done.
- The grant check: when the job `production` of `deploy.yml` concluded `success` for a merge of the session, the session runs the operator's check of [Production deploy](docs/specs/delivery.md#production-deploy) after Merge step 6 of `flow:land-branch` and before Cleanup. It runs with `dangerouslyDisableSandbox: true`. `<project id>` is the repository variable `GCP_PROJECT_ID`.
  - The job conclusion comes from the jobs read of Cleanup step 5, run after Merge step 6 on the `deploy` run of the last list of Merge step 5. The conclusion of the run does not show it.
  - A failed read prints `read failed` with the read command on stderr and `missing` for each grant or setting of that read. Those lines get no step and count as not read. The session runs a failed `gcloud` read itself to see the error. The read of the Auth setting is a `GET` request. Its line holds the status code when the request got an answer. The session never sends that request itself.
  - For any other `missing` line the session runs the operator step that the spec gives for that grant or setting, then the check again. The steps are in [Accounts](docs/specs/platform.md#accounts) for the custom role `runtimeAuthUsers` and its grant on the project, in [Service state](docs/specs/platform.md#service-state) for the custom role `runtimeSchedulerJobs` and its grant on the project, in [Account deletion](docs/specs/platform.md#account-deletion) for the queue and the service of `deletionPass` and for the Auth setting, in [Sync queue](docs/specs/automation.md#sync-queue) for the queue and the service of `syncSource` and for Service Account User, and in [Production deploy](docs/specs/delivery.md#production-deploy) for the service of `deletionSafetyNet`. A line still `missing` in the second run gets no further step.
  - The Production line adds the counts of the last run: `ok` lines, `missing` lines of the reads that passed, and failed reads.
  - A refused step or read follows [Owner questions](.claude/skills/flow/skills/start-issue/SKILL.md#owner-questions). No issue, PR or comment quotes a `missing` or `read failed` line.
- The PR text check: `gitleaks stdin --ignore-gitleaks-allow --config <cfg> < pr-body.md` passes. `<cfg>` is `<main>/private/gitleaks.toml` when it exists, else `.gitleaks.toml`.
- The check of a dependency update PR in the [Dependabot](.claude/skills/flow/skills/land-branch/SKILL.md#dependabot) section of `flow:land-branch`: `node tools/check-action-pins.mjs <repo> <PR>`. It passes when it exits 0. It then prints `checked <n> pins at <head>` with the head it read.
- A stage spec, the issue drafts of a stage and the mockups a stage spec names stay owner approvals. A flow planning session drafts them and asks only for the approval.
- The skills of the [Stage planning](.claude/skills/flow/skills/start-issue/SKILL.md#stage-planning) of `flow:start-issue`, by step:
  - `spec` drafts the stage spec of the [Stage rules](docs/roadmap.md#stage-rules). It lands with a line `Status: Approved by the owner on <date>.` that links the stage heading as `roadmap.md#stage-<N>-<name>`. It lands with an `## Order of work` section whose numbered list names each section that holds work by its heading, as in `docs/specs/app-mvp.md`. Without both, the order command prints the `spec` step again.
  - `issues` runs `create-issues <stage>` steps 1 to 16, then steps 17 to 20 after the approval. In step 16 the drafting agent asks nothing. It reports the table, the lists, the open points and the path of the preview file. The session sends them as the one approval question of step 3 of Stage planning.
  - The design step makes the mockups as the Design section or subsection of the stage spec says. It lands its Done when.
