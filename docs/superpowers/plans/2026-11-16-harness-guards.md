# Harness Guards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the hook-bypass gaps (#8), simplify the service-account scan (#10) and remove two guard false positives (#12).

**Architecture:** One PreToolUse hook script decides on each Bash command and on the code of the three context-mode execute tools. It denies hook bypasses and asks before any command that names `.githooks` or `.gitleaks.toml`. The git hooks and the gitleaks config change in place.

**Tech Stack:** Node 24 ESM hook scripts, POSIX sh git hooks, gitleaks, Vitest.

**Spec:** `docs/superpowers/specs/stage-1-core-logic.md` (row 3 of Pull requests, section Hooks). Issues #8, #10, #12.

## Global Constraints

- Code, comments, tests and commits in English. No comments except for a hack.
- Subagents never commit. They report the changed files.
- Hook tests run hooks as subprocesses, as `test/hooks/format-edited.test.ts` does.
- A test file never holds a literal that a guard blocks. Build such strings at runtime.
- `npm run check` passes after every task.

## Facts

- `documented: .claude/settings.json:58-79` the deny globs cover `-n` only as a separate token and two casings of `core.hooksPath`.
- `documented: .claude/settings.json:49-50` `Edit` ask rules guard `.githooks/**` and `.gitleaks.toml`. Bash writes bypass them.
- `documented:` hooks docs, PreToolUse decision control: JSON `hookSpecificOutput.permissionDecision` `deny` or `ask`. Exit 2 blocks like `deny`. Deny and ask rules in settings still apply.
- `documented:` hooks docs, PreToolUse input: Bash passes `tool_input.command`.
- `documented:` context-mode 1.0.169 `hooks/core/routing.mjs:926,958,978`: `ctx_execute` passes `code`, `ctx_execute_file` passes `path` and `code`, `ctx_batch_execute` passes `commands[].command`. The plugin applies the settings Bash rules to shell code only.
- `measured:` `ctx_execute` with `echo "probe --upl"` was denied by `Bash(* --upl*)`. A `ctx_execute` shell write to the scratchpad persisted on disk.
- `documented: .claude/hooks/gh-token.sh` holds the token logic once. `SessionStart` and `CwdChanged` both call it. The first part of #10 is already met.
- `measured: grep -c GH_TOKEN ~/.claude/session-env/<session>/cwdchanged-hook-0.sh -> 1` after four `CwdChanged` events. Each event writes its own file, so the token line does not repeat.
- `measured: printf '' | xargs -0 -r echo ran -> no output` macOS xargs supports `-r`. GNU xargs supports it too.
- `measured: gitleaks stdin` with allowlist entry `^git@[A-Za-z0-9.-]+$`: an SSH remote line passes, an SSH remote plus a personal address on one line fails. The current config fails on the SSH remote.
- `measured: gitleaks stdin` with that entry passed an address with local part `git` at any host. The owner chose `^git@github\.com$`.
- `documented: private/gitleaks.toml` extends `.gitleaks.toml` by `[extend] path`, so the allowlist change reaches the local scan.
- `documented: .githooks/pre-commit:25` `(^|/)\.env` matches `.env.example`.

## Review Focus

- A commit message that contains `-n` as text, such as `-m "add -n flag"`, must pass. Task 1 tests it.
- A heredoc commit message `-m "$(cat <<'EOF' ... EOF)"` with `-n` inside must pass. Task 1 tests it.
- `git log -n 5` and `npm test -- -n` must pass, since `-n` means no-verify only for `commit`. Task 1 tests it.
- An empty commit must not scan the whole index. Task 2 tests it.
- `.env.local` and `.envrc` must still fail. Task 3 tests it.

---

### Task 1: Bash guard hook (#8)

**Files:**
- Create: `.claude/hooks/guard-bash.mjs`
- Modify: `.claude/settings.json` (`hooks.PreToolUse`)
- Test: `test/hooks/guard-bash.test.ts`

**Interfaces:**
- Produces: `export function decide(command: string): { decision: 'deny' | 'ask'; reason: string } | null` in `guard-bash.mjs`. The script runs its stdin handler only when executed directly.

Rules, first match wins, deny before ask:
1. Deny when `/core\.hookspath/i` matches anywhere.
2. Deny when `--no-veri` appears anywhere. Git accepts `--no-veri`, `--no-verif` and `--no-verify`.
3. Deny when a `git ... commit` invocation has a short-option cluster with `n`.
4. Ask when `/\.githooks|\.gitleaks\.toml/` matches anywhere.

Rule 3 algorithm:
- Tokenize the whole command. Single quotes, double quotes and backslash escapes keep content in one token. Unquoted `;`, `&&`, `||`, `|`, `&`, `(`, `)` and newline become separator tokens.
- In each segment find the first token that is `git` or ends with `/git`. Skip global options: `-C` and `-c` take the next token. `--git-dir`, `--work-tree` and `--namespace` take the next token unless written with `=`.
- If the next token is `commit`, scan the rest of the segment. Stop at `--`.
- For a token that starts with one `-`, walk its letters. `n` means deny. `m`, `F`, `C`, `c` and `t` take a value: stop, and if the letter is last, skip the next token. `S` and `u` take a sticky optional value: stop.

stdin handler:
- Parse stdin JSON. Collect the texts of `tool_input`: `command`, `code`, `path` and each `commands[].command`, whichever exist, in any language.
- Call `decide` on each text. The first deny wins, else the first ask.
- A decision prints `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":<decision>,"permissionDecisionReason":<reason>}}` and exits 0.
- No decision prints nothing and exits 0.
- Unparsable stdin writes a reason to stderr and exits 2.

- [ ] **Step 1: Write the failing tests**

`it.each` over `decide`:
- deny: `git commit -anm x`, `git commit -an -m x`, `git -C /tmp/r commit -an -m x`, `A=1 git commit -an -m x`, `cd r && git commit -anm x`, `git commit --amend -n`, `git commit --no-veri -m x`, `git push --no-verif`, `git config core.HooksPath /dev/null`, `git -c CORE.HOOKSPATH=x commit -m x`, `echo --no-verify > .githooks/pre-commit`.
- ask: `echo x > .githooks/pre-commit`, `sed -i '' s/a/b/ .gitleaks.toml`, `cat .githooks/pre-commit`.
- null: `git commit -m "add -n flag"`, `git commit -mn`, `git commit -am x`, `git log -n 5`, `npm test -- -n`, the heredoc message `git commit -m "$(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)"`.

Subprocess tests of the script:
- `prints a deny decision for a hooks-path change`: stdout JSON has `permissionDecision` `deny`.
- `prints an ask decision for a .githooks write`: `permissionDecision` `ask`.
- `prints nothing for git status`: stdout empty, exit 0.
- `exits 2 on unparsable input`: exit 2.
- `asks for ctx_execute javascript code that writes .githooks`: `tool_name` `mcp__plugin_context-mode_context-mode__ctx_execute`, `language` `javascript`, code with `writeFileSync('.githooks/pre-commit', '')`. Expect `ask`.
- `denies a ctx_batch_execute command with a hooks-path change`: one entry of `commands`. Expect `deny`.
- `asks for ctx_execute_file on .gitleaks.toml`: `path` `.gitleaks.toml`. Expect `ask`.

Build every string that holds `--no-verify` or the hooks-path key at runtime, so the test file passes the guards.

- [ ] **Step 2: Run `npx vitest run test/hooks/guard-bash.test.ts`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `decide` and the stdin handler.**
- [ ] **Step 4: Run the test again.** Expected: PASS.
- [ ] **Step 5: Wire the hook.** Add a `PreToolUse` entry with matcher `Bash|mcp__plugin_context-mode_context-mode__ctx_(execute|execute_file|batch_execute)` and command `node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard-bash.mjs"`, without `; exit 0`, so exit 2 blocks.
- [ ] **Step 6: Run `npm run check`.** Expected: PASS.

### Task 2: Service-account scan with one git grep (#10)

**Files:**
- Modify: `.githooks/pre-commit:29-30`
- Test: `test/hooks/pre-commit.test.ts`

- [ ] **Step 1: Write the tests against the current hook**
- `blocks a staged service account key`: stage `keys/sa.json` with `JSON.stringify({ type: 'service_account' })`. Expect exit not 0 and stderr `service account key in keys/sa.json`.
- `passes an empty commit`: `commit --allow-empty -m "chore: empty"` in the worktree. Expect exit 0.
- [ ] **Step 2: Run `npx vitest run test/hooks/pre-commit.test.ts`.** Expected: PASS on the current hook.
- [ ] **Step 3: Replace lines 29-30.** Pipe the staged ACMR names to `xargs -0 -r git --literal-pathspecs grep --cached -l -E '<same pattern>' --`, then `head -n 1`. `-r` skips the call when nothing is staged.
- [ ] **Step 4: Run the test again.** Expected: PASS.

### Task 3: Email and env-file false positives (#12)

**Files:**
- Modify: `.gitleaks.toml:54-58`, `.githooks/pre-commit:25`
- Test: `test/hooks/pre-commit.test.ts`

- [ ] **Step 1: Write the failing tests**
- `allows a staged .env.example`: expect exit 0.
- Extend the blocked-path table with `.env.local` and `.envrc`.
- `allows an SSH remote URL`: stage `docs/a.md` with an SSH remote URL, user `git`, host `github.com`, path `owner/repo.git`. Expect exit 0.
- `blocks a personal address next to an SSH remote`: same line plus a `gmail.com` address. Expect exit not 0.
- `blocks a Signed-off-by trailer with a personal address`: stage `docs/a.md` with a `Signed-off-by` trailer and a `gmail.com` address. Expect exit not 0.
- Build each personal address at runtime, such as `['jan', 'gmail.com'].join('@')`.
- [ ] **Step 2: Run `npx vitest run test/hooks/pre-commit.test.ts`.** Expected: the two allow tests FAIL.
- [ ] **Step 3: Add `'''^git@github\.com$'''` to the `personal-email` allowlist. Filter `(^|/)\.env\.example$` out of the env-file match.**
- [ ] **Step 4: Run the test again.** Expected: PASS.

### Task 5: Edit rules that cover worktrees (#8)

**Files:**
- Modify: `.claude/settings.json` (`permissions.ask` and `permissions.deny`, every `Edit(/...)` rule)
- Test: `test/hooks/settings-rules.test.ts`

Facts:
- `documented:` permissions docs: a rule path with one leading `/` is relative to the project root of the settings file. `.claude/` loads from the main checkout, so `Edit(/.githooks/**)` covers only `/Users/pstysz/git/repentitor/.githooks/**`.
- `measured:` an `Edit` of `.gitleaks.toml` in this worktree on 2026-11-16 returned no rejection. The owner chose to fix the rules in #8.
- `documented: .claude/settings.json` `Read(/**/.env*)` already uses the `/**/` form.

- [ ] **Step 1: Write the failing test** `every Edit path rule matches at any depth`: parse `.claude/settings.json`. For each `Edit(...)` entry in `ask` and `deny`, expect the path to start with `/**/`.
- [ ] **Step 2: Run `npx vitest run test/hooks/settings-rules.test.ts`.** Expected: FAIL, listing the `Edit(/...)` rules.
- [ ] **Step 3: Rewrite each `Edit(/x)` rule as `Edit(/**/x)`.** Keep the order and every other rule unchanged.
- [ ] **Step 4: Run the test again.** Expected: PASS.
- [ ] **After merge:** an `Edit` of a protected file in a worktree shows the owner prompt. Record the result in the PR comment.

### Task 4: Branch verification

- [ ] Run `npm run check`. Expected: PASS.
- [ ] Update from `origin/main`, run the branch review, then remove this plan in its own commit before the PR.

## Review
