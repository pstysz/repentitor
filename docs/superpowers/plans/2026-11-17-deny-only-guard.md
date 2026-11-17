# Deny-only Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The shell guard only denies. Live harness files are protected by root-anchored `Edit` deny rules. Issue #56.

**Architecture:** `guard-bash.mjs` keeps three denies and loses every ask. `.claude/settings.json` drops globs that duplicate the guard or match reads. A glob model in `settings-rules.test.ts` pins every remaining rule with a command table.

**Tech Stack:** Node 24 ESM hook script, Vitest, Claude Code 2.1.326 permission rules.

## Global Constraints

- Code, comments, tests and commits in English. No comments except for a hack.
- Subagents never commit and never read `private/`. They report the changed files.
- A test file never holds a literal that a guard blocks. Build such strings at runtime, as `test/hooks/guard-bash.test.ts:9-13` does.
- Touch only `.claude/settings.json`, `.claude/hooks/guard-bash.mjs`, `test/hooks/guard-bash.test.ts`, `test/hooks/settings-rules.test.ts`.
- `npm run check` passes after every task.

## Facts

- `measured:` scratch project, Claude Code 2.1.326, `claude -p`, rule `Edit(/.claude/hooks/**)` as deny. `sed -i`, `echo | tee`, `>`, `cp` onto, `mv` and `rm` of the live file are denied with "has been denied". The Edit tool is denied. `cat` of the live file runs.
- `measured:` same project. Writes to `.claude/worktrees/w/.claude/hooks/x.mjs` run: `sed -i`, `tee`, `>` and the Edit tool. With the session cwd moved into the worktree by an earlier call, a relative `>` and `sed -i` write the copy.
- `measured:` `cd .claude/worktrees/w && echo b > .claude/hooks/x.mjs` in one call is denied. Claude Code resolves the redirect against the session cwd, not the `cd`. Residual friction, not a gap.
- `measured:` control without the rule: all eight writes run. The same rule as ask lets `echo b > <live>` run when `Bash(echo *)` is allowed. Today's `Edit` asks do not stop Bash writes.
- `measured:` native Bash matching, context-mode off. `Bash(ls -x *)` denies `ls -x`. `Bash(git *push* main *)` does not match `git push origin main`. A lone trailing ` *` is a word-boundary prefix rule. With any other `*` the pattern is a glob where `*` matches any text.
- `measured:` deny set of Task 2 for pushes: `origin main`, `origin main --tags`, `HEAD:main`, `HEAD:main --tags`, `refs/heads/main` and `+main` denied. `fix/56-main-x` and `maintenance` run.
- `measured:` deny set of Task 2 for `rm`: `private/x`, `./private/x`, `../../private` and `private` denied. `rm -rf /private/tmp/<scratch>/junk` runs.
- `documented: .claude/hooks/guard-bash.mjs:470-472` hooks-path and `--no-veri` denies match any text of the command.
- `documented: test/hooks/settings-rules.test.ts:23-27` asserts every `Edit` rule starts with `Edit(/**/`. Root-anchored rules break it.
- `assumed:` a bare `git push` on `main` with upstream `main` matches no glob. The `pre-push` hook blocks it (not load-bearing: D4 accepts the local hook as the control).

## Decisions taken from the issue

- Alias, expansion and `xargs` asks of the guard become passes. The issue lists only three denies.
- `Edit(/**/.githooks/**)`, `Edit(/**/.gitleaks.toml)` and `Edit(/**/.git/**)` stay as ask.
- `printf … >> .git/config` with the hooks path key stays denied: it names the key and is no read.

---

### Task 1: Deny-only guard

**Files:**
- Modify: `.claude/hooks/guard-bash.mjs`
- Test: `test/hooks/guard-bash.test.ts`

Rules:
- Deny `--no-veri` anywhere in the text, as today.
- Deny `git commit` with `n` in a short flag cluster, as today.
- Deny a token that contains `hookspath` (any case) unless its segment is a read. A read segment is either:
  - `git [global options] config` with no write marker and either a read marker or one positional argument. Write markers: `set`, `unset`, `edit`, `rename-section`, `remove-section`, `--unset`, `--unset-all`, `--add`, `--replace-all`, `--rename-section`, `--remove-section`, `--edit`, `-e`. Read markers: `get`, `list`, `--get`, `--get-all`, `--get-regexp`, `--get-urlmatch`, `--list`, `-l`. Options with a value: `-f`, `--file`, `--blob`, `--type`. No key token before `config`.
  - `grep`, `rg` or `git grep` with no output redirection other than to `/dev/null` or a file descriptor.
- A token with whitespace is checked only through its nested scan. `bash -c "git config --get <key>"` passes.
- Deny a command nested deeper than the scan depth, as today.
- The hook never prints `ask`. Remove the harness path, alias and expansion logic and the `cwd` tracking it needed.
- The header comment states the three denies and the static-scan limit.

- [ ] **Step 1:** Move the `asked` cases to `allowed`, except those that write the hooks path key. Those move to `denied`.
- [ ] **Step 2:** Add cases. Denied: `git config <key> x`, `git config set <key> x`, `git config --unset <key>`, `git config --add <key> x`, `git -c <key>=x config --get <key>`, `GIT_CONFIG_PARAMETERS="'<key>=x'" git commit -m x`, `git --config-env <key>=V status`, `gh pr create --body "set <key>"`. Allowed: `git config --get <key>`, `git config <key>`, `git config get <key>`, `git config --global --get <key>`, `git config --file .git/config <key>`, `grep -rni <key> .git/config`, `git grep <key>`, `bash -c "git config --get <key>"`.
- [ ] **Step 3:** Add a test that no input from the three tables yields `ask`.
- [ ] **Step 4:** Run `npx vitest run test/hooks/guard-bash.test.ts`. Expect failures.
- [ ] **Step 5:** Implement the rules. Run the test file. Expect green.
- [ ] **Step 6:** Run `npm run check`.

### Task 2: Settings rules and their table

**Files:**
- Modify: `.claude/settings.json`
- Test: `test/hooks/settings-rules.test.ts`

Rules:
- `allow` adds `Bash(git push *)` and `Bash(git * push *)`.
- `ask` drops both push rules, `Bash(git -c *)`, `Bash(git * -c *)`, `Bash(git fetch *+*)`, `Bash(git *--config-env*)`, `Edit(/**/package.json)`, `Edit(/**/commitlint.config.*)` and the four `.claude` `Edit` asks.
- `ask` replaces every `gh api` rule with `Bash(gh api *-X*)`, `Bash(gh api *--method*)`, `Bash(gh api *-f*)`, `Bash(gh api *-F*)`, `Bash(gh api *--input*)`. `*-f*` also covers `--field` and `--raw-field`.
- `deny` drops `Bash(* --no-verify*)`, both hooks path globs, `Bash(git * --output*)`, `Bash(git * --ext-diff*)`, `Bash(git * --textconv*)`, `Bash(* --upl*)`, `Bash(* --rece*)`, `Bash(* --exe*)`.
- `deny` adds `Edit(/.claude/settings.json)`, `Edit(/.claude/settings.local.json)`, `Edit(/.claude/hooks/**)`, `Edit(/.claude/marketplace/**)`.
- `deny` adds `Bash(git *push* main)`, `Bash(git *push* main *)`, `Bash(git *push*:main)`, `Bash(git *push*:main *)`, `Bash(git *push*/main)`, `Bash(git *push*/main *)`.
- `deny` replaces `Bash(rm *private/*)` with `Bash(rm private*)`, `Bash(rm * private*)`, `Bash(rm *./private*)`, `Bash(rm *repentitor/private*)`. `Bash(rm *private)` stays.

- [ ] **Step 1:** Write a `Bash(...)` matcher in the test per the native matching fact. Write an `Edit(...)` matcher: `/` anchors at the project root, `**/` is any depth, `/**` at the end is any path below, `*` is any text without `/`.
- [ ] **Step 2:** Write one table row per rule in `ask` and `deny`: commands or paths that match and ones that must not. Assert every rule has a row and every row has a rule.
- [ ] **Step 3:** Must-not-match rows include `git config --get <key>`, `git push -u origin fix/56-main-x`, `git push origin maintenance`, `rm -rf /private/tmp/x`, `gh api repos/o/r/pulls`, `.claude/worktrees/x/.claude/settings.json` and `.claude/worktrees/x/.claude/hooks/a.mjs`.
- [ ] **Step 4:** Replace the `Edit(/**/` prefix test with: every `Edit` rule is root-anchored or any-depth.
- [ ] **Step 5:** Change `settings.json`. Run `npx vitest run test/hooks/settings-rules.test.ts`. Expect green.
- [ ] **Step 6:** Run `npm run check`.

### Task 3: Review and PR

- [ ] Rebase on `origin/main`. Run `npm run check`.
- [ ] Run the `code-review` and `ponytail-review` skills. Fix findings.
- [ ] Remove this plan in its own commit.
- [ ] Open the PR. Post the measured facts above and the check output as one PR comment.
- [ ] After the merge, the owner discards the stopgap in the main checkout.

## Review

- `measured:` with `git fetch *` and `git push *` allowed and no other rule, `git fetch --upload-pack='touch m' <path>`, `git push --receive-pack='touch m' <path> HEAD:x` and `git -c core.sshCommand='touch m' fetch ssh://h/r` each create `m` without a prompt.
- Owner decision 2026-11-17: the `--upl*`, `--rece*` and `--exe*` denies and the `git -c`, `git * -c` and `--config-env` asks stay. This deviates from the issue's removal list.
- Added from the branch review: denies for `push --all`, `push --mirror` and quoted `private` paths. The guard denies a removal or rename of the `core` section and scans a quoted substitution without whitespace.
- Owner decision 2026-11-17: `.githooks`, `.gitleaks.toml`, `package.json` and `commitlint.config.*` stay as the issue says. CI on every PR is the backstop.
- Accepted: a `git commit -m` text with "push" and "main" matches a push deny. A message file avoids it.
