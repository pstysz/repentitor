---
paths:
  - ".claude/**"
  - ".githooks/**"
---

- A repository setting works for any clone and any developer.
- A local hook gives feedback. CI is the gate.

## Controls

A boundary holds without the agent's cooperation. Feedback catches mistakes. CI gates a merge. The flow merges only on green checks. Measured behavior is undocumented. It is re-checked after Claude Code upgrades. Every row that names the sandbox holds against a call that leaves it only as far as the auto mode classifier blocks that call.

| Asset | Threat | Control | Place |
|---|---|---|---|
| Harness settings and hooks | A shell command rewrites them | Boundary: the Bash sandbox, built-in protected paths plus `denyWrite`. It fails closed. In auto mode, leaving it goes to the classifier | [settings.json](../settings.json) `sandbox`, #115, #140 |
| Harness settings and hooks | A command leaves the sandbox without review | Feedback: the auto mode classifier, under the conditions in [Tooling](../../AGENTS.md#tooling) | [settings.json](../settings.json) `permissions`, [AGENTS.md](../../AGENTS.md#tooling), #140 |
| Harness settings and hooks | A file tool edits them | Feedback: `ask` rules on `Edit` | [settings.json](../settings.json) `permissions`, #114 |
| Harness settings and hooks | A branch changes the harness that judges it | Measured behavior: a worktree session keeps the main checkout settings | [AGENTS.md](../../AGENTS.md#layout), #117 |
| Git hooks | A command rewrites the hooks or `core.hooksPath` | Boundary: the sandbox blocks shell writes to `.githooks`, the git config and the git hooks folder | [settings.json](../settings.json) `sandbox`, [sandbox protected paths](https://code.claude.com/docs/en/sandboxing#protected-paths) |
| Git hooks | A commit skips them | Feedback: the shell guard denies `--no-verify`, `commit -n` and a `core.hooksPath=` override and the `GIT_CONFIG_` variables that the guard names. CI: `npm run check`, the history secret scan, the commit email and path checks | [guard-bash.mjs](../hooks/guard-bash.mjs), [ci.yml](../../.github/workflows/ci.yml), #116 |
| GitHub repository | A `gh api` call deletes data or changes settings | Feedback: the shell guard asks. Deny globs block `gh repo delete` and visibility changes | [guard-bash.mjs](../hooks/guard-bash.mjs), [settings.json](../settings.json) `permissions`, #170 |
| `main` | A direct or force push | Feedback: pre-push hook, `deny` globs. Boundary after publication: ruleset | [pre-push](../../.githooks/pre-push), [settings.json](../settings.json) `permissions`, #2 |
| `main` | A commit on `main` | Feedback: pre-commit hook | [pre-commit](../../.githooks/pre-commit) |
| `main` | A merge without review or green checks | Feedback: `flow:land-branch` merges only with every check green and `--match-head-commit` on the reviewed head. Boundary after publication: required checks | [flow:land-branch](../skills/flow/skills/land-branch/SKILL.md), #380, #2 |
| Workflows | The commit of an action differs from the version that its comment names | Feedback: the check before the merge of a Dependabot PR | [check-action-pins.mjs](../../tools/check-action-pins.mjs), [AGENTS.md](../../AGENTS.md#flow-steps) |
| `main` | An implementer or reviewer agent writes history | Feedback: the shell guard | [guard-bash.mjs](../hooks/guard-bash.mjs) |
| Secrets | A secret enters a commit, a push or PR text | Feedback: gitleaks in pre-commit, commit-msg and pre-push. CI: history and PR text scans. Boundary after publication: push protection | [pre-commit](../../.githooks/pre-commit), [commit-msg](../../.githooks/commit-msg), [pre-push](../../.githooks/pre-push), [ci.yml](../../.github/workflows/ci.yml), [pr.yml](../../.github/workflows/pr.yml), #3 |
| Secrets | The agent reads a `.env*` file | Boundary: `Read` deny rules, which the sandbox applies to shell reads. Feedback: `deny` globs on shell commands whose text holds ` .env` or `/.env`, also outside the sandbox. Commit and PR text that names `.env` goes through a file | [settings.json](../settings.json) `permissions`, #140 |
| Secrets | A command prints the GitHub token | Feedback: `deny` globs. `gh` reads the token from the system keyring and no hook exports it | [settings.json](../settings.json) `permissions` |
| `private/` | It is committed | Feedback: `.gitignore`, pre-commit hook. CI: commit path check | [.gitignore](../../.gitignore), [pre-commit](../../.githooks/pre-commit), [check-pr-commits.mjs](../../tools/check-pr-commits.mjs) |
| `private/` | A subagent reads it | Feedback: text rule | [AGENTS.md](../../AGENTS.md#main-session) |
| `private/` | A command deletes it | Feedback: `deny` glob on `rm`. Boundary in a worktree session: the sandbox blocks shell writes to the main checkout's working tree | [settings.json](../settings.json) `permissions` |
| Main checkout | A commit lands on another branch in it | Feedback: pre-commit hook, text rule | [pre-commit](../../.githooks/pre-commit), [AGENTS.md](../../AGENTS.md#main-session) |
| Main checkout | A worktree session writes to its working tree | Boundary: worktree isolation for file tools, the sandbox for shell writes. The shared git folder stays writable for worktree commits | [flow:start-issue](../skills/flow/skills/start-issue/SKILL.md), #117 |
| Flow state | A sandboxed command rewrites a record that code outside the sandbox acts on | Boundary: wait records and the loop outbox live in a state home that the sandbox cannot write. No slot record stores an owner answer. A send to a stored terminal runs only when that terminal runs its session. Feedback: the gate pass lives in the state home of the caller's env | [flow.mjs](../../tools/flow/flow.mjs), [pre-push](../../.githooks/pre-push), [task-flow.md](../../docs/specs/task-flow.md#tool-layout) |
| Local files | A judge call of the loop reads outside its input | Boundary: `--restricted` and a fixed tool list, in a new temp folder for each run | [judge.mjs](../../tools/flow/judge.mjs), [task-flow.md](../../docs/specs/task-flow.md#loop-process), #1267 |
