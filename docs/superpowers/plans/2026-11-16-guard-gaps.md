# Guard Gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the guard gaps found after #43 and scan every commit that leaves the machine (#46).

**Architecture:** `guard-bash.mjs` learns command substitution, the bare `.claude` directory and a hint for text-only denies. A settings test proves the hook is wired. `pre-merge-commit` runs `pre-commit`. `pre-push` runs gitleaks on the outgoing commits and their messages.

**Tech Stack:** Node 24 ESM hook scripts, POSIX sh git hooks, gitleaks 8.30.1, Vitest.

**Spec:** `docs/superpowers/specs/stage-1-core-logic.md` (Pull requests row 7, section Hooks). Issue #46.

## Global Constraints

- Code, comments, tests and commits in English. No comments except for a hack.
- Subagents never commit and never read `private/`. They report the changed files.
- A test file never holds a literal that a guard blocks. Build such strings at runtime, as `test/hooks/guard-bash.test.ts:9-13` does.
- Hook tests run hooks as subprocesses.
- `npm run check` passes after every task.

## Owner decisions

- `package.json` keeps the Edit ask rule only. Bash commands that name it pass. `test/hooks/guard-bash.test.ts:56` pins it.
- Commits made without `pre-commit` are checked at the boundary: `pre-merge-commit` and `pre-push`. The guard gets no new prompts for `merge`, `cherry-pick` or `commit-tree`.

## Facts

- `documented: .claude/hooks/guard-bash.mjs:12` the tokenizer treats unquoted `(`, `)` and a backtick as separators. `git commit -m $(cat msg.txt) -n` puts `-n` into its own segment.
- `documented: .claude/hooks/guard-bash.mjs:74` the ask regex needs `.claude/settings`, `.claude/hooks` or `.claude/marketplace`.
- `documented: .claude/hooks/guard-bash.mjs:71-72` the hooks-path and `--no-veri` denies match any text, so a PR body that mentions the flag is denied.
- `documented: .claude/settings.json:61-64` four `git commit -n` deny globs duplicate rule 3 of the guard.
- `documented: .claude/settings.json:133-142` the guard runs on matcher `Bash|Monitor|mcp__plugin_context-mode_context-mode__.*` with `node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard-bash.mjs" || exit 2`.
- `documented: test/hooks/helpers.ts:84-87` the test repo copies every file of `.githooks/` and chmods it, so a hook that is not executable in the repo still runs in tests.
- `measured:` git 2.43 test repo with a logging hook per name. `commit` runs pre-commit and commit-msg. `merge` runs pre-merge-commit and commit-msg, not pre-commit. `cherry-pick` and `rebase` run none.
- `measured:` a worktree merge with `pre-merge-commit` set to `exec "$(dirname "$0")/pre-commit"`. It ran on the branch `feat`, `git diff --cached` listed the merged file, `gitleaks git --staged` found the synthetic token and the merge stopped.
- `measured: gitleaks git --log-opts="HEAD --not --remotes=origin"` exits 1 on a leak, 0 on a clean range and 0 on an empty range.
- `measured:` `gitleaks git` exits 0 on a commit whose only leak is in the message. `git log --format=%B | gitleaks stdin` exits 1 on it.
- `measured:` pre-push stdin for a new branch has remote sha `0000…` (40 zeros). A delete has local sha `0000…`.
- `documented: .githooks/pre-commit:37-39` the private config lives at `$(git rev-parse --path-format=absolute --git-common-dir)/../private/gitleaks.toml` and wins over `.gitleaks.toml`.
- `measured: git status` in `.claude/worktrees/39-typecheck-tools` changes only `tools/`, `tsconfig*.json` and `vitest.config.ts`. No overlap with this plan.

## Review Focus

- `x$(git commit -an)` must stay denied. The substitution must not glue its inner command onto the word before it. Task 1 tests it.
- `cd .claude/worktrees/<name>` and `git worktree add … .claude/worktrees/<name>` must pass. Every session runs them. Task 2 tests it.
- A push that deletes a branch must pass. Task 4 tests it.
- The first push of a new branch must scan only commits that no remote has. Task 4 tests it with a clean branch.
- A commit flagged only by the private config must be blocked. The public config does not know the rule. Task 4 tests it.

---

### Task 1: Command substitution in the guard

**Files:**
- Modify: `.claude/hooks/guard-bash.mjs:12-35,79-89`
- Test: `test/hooks/guard-bash.test.ts`

**Interfaces:**
- Produces: `tokenize(command)` returns `{ segments: string[][], substitutions: string[] }`. `decide` recurses into each substitution and into each token with whitespace.

Rules:
- An unquoted `$(` starts a substitution. It ends at the matching `)`. The depth count skips single-quoted, double-quoted and backslash-escaped text. An unclosed one runs to the end.
- An unquoted backtick starts a substitution that ends at the next unescaped backtick, or at the end.
- The substitution adds the literal `$()` to the current word. Its inner text goes to `substitutions`.
- A double-quoted token keeps its text as today. Its nested `decide` then meets the substitution again and extracts the inner text.

- [ ] **Step 1: Write the failing tests**

Add to `denied`: `git commit -m $(cat msg.txt) -n`, ``git commit -m `cat msg.txt` -n``, `x$(git commit -an)`, `(cd r && git commit -an)`, `git commit -m $(printf '%s' ')') -n`.
Add to `allowed`: `git commit -m $(cat msg.txt)`, `git commit -F $(mktemp)`, `echo $(( 1 + 2 ))`, and the unquoted heredoc message ``git commit -m $(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)``.

- [ ] **Step 2: Run and see the first two new deny cases fail**

Run: `npx vitest run test/hooks/guard-bash.test.ts`
Expected: FAIL on `git commit -m $(cat msg.txt) -n` and its backtick twin.

- [ ] **Step 3: Implement the rules above in `tokenize` and `decide`**

- [ ] **Step 4: Run the file and see all cases pass, the 26 old deny cases included**

Run: `npx vitest run test/hooks/guard-bash.test.ts`
Expected: PASS.

### Task 2: The bare `.claude` directory and the deny hint

**Files:**
- Modify: `.claude/hooks/guard-bash.mjs:1-6,70-77`
- Test: `test/hooks/guard-bash.test.ts`

Rules:
- Ask when a token, after `path.posix.normalize`, matches `(^|/)\.claude/?$` or `(^|/)\.claude/[^/]*[*?[]`, or names a protected path after normalizing. The existing view regex stays.
- The hooks-path deny and the `--no-veri` deny reasons end with: `If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.`
- The header comment at lines 4-5 names the `.claude` directory itself.

- [ ] **Step 1: Write the failing tests**

Add to `asked`: `rm -rf .claude`, `mv .claude /tmp/x`, `git rm -r .claude`, `cd .claude && rm -r hooks`, `rm -rf ./.claude/`, `rm -rf /tmp/r/.claude`, `rm -rf .claude/*`, `cat .claude/worktrees/x/../../hooks/guard-bash.mjs`.
Add to `allowed`: `cd .claude/worktrees/x`, `cat .claude/lessons.md`, `ls .claude/skills`, `cat ~/.claude/projects/x/memory/MEMORY.md`, `git worktree add -b fix/1-x .claude/worktrees/1-x origin/main`.
New test `it('hints at a message file when a deny matches text')`: the reason for `gh pr create --body "drop ${noVerify}"` contains `--body-file`.

- [ ] **Step 2: Run and see the new ask cases and the hint test fail**

Run: `npx vitest run test/hooks/guard-bash.test.ts`
Expected: FAIL on the first four ask cases and on the hint test.

- [ ] **Step 3: Implement the rules above**

- [ ] **Step 4: Run the file and see it pass**

Run: `npx vitest run test/hooks/guard-bash.test.ts`
Expected: PASS.

### Task 3: Wiring test and the duplicate deny globs

**Files:**
- Modify: `test/hooks/settings-rules.test.ts`
- Modify: `.claude/settings.json:61-64` (remove)

Tests, in this order:
- `guardMatchers(settings): RegExp[]` returns `new RegExp(`^(?:${matcher})$`)` for each `PreToolUse` entry with a hook command that contains `.claude/hooks/guard-bash.mjs`.
- `it('runs the guard on every shell tool')`: a matcher of the real settings matches `Bash`, `Monitor`, `mcp__plugin_context-mode_context-mode__ctx_execute`, `mcp__plugin_context-mode_context-mode__ctx_execute_file` and `mcp__plugin_context-mode_context-mode__ctx_batch_execute`.
- `it('misses a shell tool when the matcher has a typo')`: a copy of the settings with matcher `Bsh|Monitor` does not match `Bash`. This shows the first test can fail.
- `it('runs the settings command of the guard')`: run that command with `sh -c`, env `CLAUDE_PROJECT_DIR` set to the repo root and stdin `{"tool_name":"Bash","tool_input":{"command":"git commit -an -m x"}}`. Expected: exit 0 and `permissionDecision` `deny`.
- `it('leaves git commit -n to the guard')`: deny rules that contain `commit` equal `[]`.

- [ ] **Step 1: Write the first four tests and see them pass on the current settings**
- [ ] **Step 2: Write the last test and see it fail on the four globs**

Run: `npx vitest run test/hooks/settings-rules.test.ts`
Expected: FAIL listing `Bash(git commit -n*)` and the three other globs.

- [ ] **Step 3: Remove `.claude/settings.json:61-64`**
- [ ] **Step 4: Run the file and see it pass**

Expected: PASS.

### Task 4: Boundary hooks

**Files:**
- Create: `.githooks/pre-merge-commit`, mode 755
- Modify: `.githooks/pre-push`
- Modify: `test/hooks/helpers.ts`
- Test: `test/hooks/pre-push.test.ts`, `test/hooks/pre-merge-commit.test.ts`

Rules:
- `pre-merge-commit` is two lines: the shebang and `exec "$(dirname "$0")/pre-commit"`.
- `pre-push` keeps the main block. For each line with a local sha that is not all zeros, the range is `<local> --not --remotes=<$1>` for a new branch and `<remote>..<local>` otherwise.
- It picks the config as `pre-commit` does. It fails when gitleaks is missing.
- It runs `gitleaks git --log-opts=<range> --redact --no-banner --ignore-gitleaks-allow --config <cfg>`. It pipes `git log --format=%B <range>` into `gitleaks stdin` with the same flags.
- Failure messages: `pre-push: gitleaks found a secret in the pushed commits` and `pre-push: gitleaks found a secret or an AI attribution in a pushed commit message`.
- `makeRepo` writes `<mainDir>/private/gitleaks.toml`: `[extend]` with the absolute path of `<mainDir>/.gitleaks.toml`, plus rule `synthetic` with regex `SYNTH[0-9]{6}`.
- `TestRepo` gains `leak: string`, built at runtime as `SYNTH` plus six digits.

- [ ] **Step 1: Write the failing tests**

`pre-push.test.ts`. The two existing tests switch to `itGitleaks`. New tests:
- `blocks a push of a cherry-picked commit the private config flags`. Build commit `L` with a file holding `repo.leak` by `write-tree`, `commit-tree` and `update-ref refs/heads/leak` in `mainDir`. Then `cherry-pick leak` in the worktree and push. Expected: non-zero exit, stderr contains `pushed commits`.
- `blocks a push whose commit message the private config flags`. Use `commit-tree -m <message with repo.leak>` on the worktree tree and `reset --hard` to it. Expected: stderr contains `commit message`.
- `allows the first push of a clean branch`. A staged clean file, a normal commit, a push. Expected: exit 0.
- `allows a branch delete`. Push `feat/x`, then push `:refs/heads/feat/x`. Expected: exit 0.

`pre-merge-commit.test.ts`:
- `blocks a merge that brings in a flagged file`. Branch `other` in `mainDir` built by `commit-tree` as above. Then `merge --no-ff --no-edit other` in the worktree. Expected: non-zero exit, stderr contains `gitleaks found a secret`.
- `allows a clean merge`. Expected: exit 0.
- `ships every git hook as executable`. Each file in the repo's `.githooks/` has mode bits `0o111` set on disk.

- [ ] **Step 2: Run and see the new tests fail**

Run: `npx vitest run test/hooks/pre-push.test.ts test/hooks/pre-merge-commit.test.ts`
Expected: FAIL on the two blocks of pre-push, the merge block and the executable check.

- [ ] **Step 3: Implement the rules above**
- [ ] **Step 4: Run all hook tests and see them pass**

Run: `npx vitest run test/hooks`
Expected: PASS, no skipped test when gitleaks is on PATH.

### Task 5: Docs, skill and issue (main session)

**Files:**
- Modify: `docs/superpowers/specs/stage-1-core-logic.md:19,140`
- Modify: `.claude/skills/commit-changes/SKILL.md`

- [ ] **Step 1:** Spec row `| 7 | Guard gaps after #43 | #46 |`. Hooks line names `pre-merge-commit`. New line: `pre-push` scans the outgoing commits and their messages with gitleaks.
- [ ] **Step 2:** The skill gets a section `## Issues` with one line: when the worktree of an issue is created, its board Status goes to In Progress with `gh project item-edit`.
- [ ] **Step 3:** Comment on #46 with the two owner decisions.
- [ ] **Step 4:** `npm run check` passes. `git ls-files -s .githooks` shows `100755` for every hook.
- [ ] **Step 5:** Remove this plan in the finishing commit.

## Review
