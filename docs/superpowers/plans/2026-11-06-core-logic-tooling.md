# Core logic tooling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run check` runs Biome, typecheck, unit tests, knip and the docs link check, identically in `pre-commit` and CI.

**Architecture:** One npm workspace, `packages/core`, with shared root config. Repository scripts live in `tools/`. Hook tests run the real `.githooks` scripts in throwaway git repositories. CI calls the same `npm run check`.

**Tech Stack:** Node 24, npm workspaces, TypeScript 7, Biome 2, Vitest 5, knip 6, commitlint 21, gitleaks 8, GitHub Actions.

**Spec:** `docs/superpowers/specs/stage-1-core-logic.md`, sections Pull requests, Checks, CI, Dependency updates, Lint and types, Hooks, Branch review. Issues #34 and #31.

## Global Constraints

Versions, checked on 2026-11-06 with `npm view <pkg> dist-tags.latest engines peerDependencies` and the GitHub releases API:

| Item | Pin |
|---|---|
| Node | `.nvmrc` `24`, `engines.node` `^24.15.0` |
| `typescript` | `7.0.2` |
| `@biomejs/biome` | `2.6.6` |
| `vitest`, `@vitest/coverage-v8` | `5.1.0` |
| `knip` | `6.44.1` |
| `@commitlint/cli`, `@commitlint/config-conventional` | `21.2.4` |
| `@types/node` | `^24` |
| `actions/checkout` | `v7.0.1` at `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | `v7.1.0` at `949feb2413d6458794dcd2491c4babbbce0c15c1` |
| `actions/github-script` | `v9.0.0` at `3a2844b7e9c422d3c10d287c895573f7108da1b3` |
| gitleaks in CI | `8.30.1` release binary |
| ponytail plugin | `v5.3.3` at `7801d061243d7b753bad0e0b3c057cd250b11755` |

- Exact versions in `package.json`, no caret, except `@types/node`. Dependabot moves them.
- Add only technologies listed in `docs/architecture.md#stack`. Task 7 adds the new entries.
- Docs, comments and commit messages: English, one idea per sentence, at most 20 words, no em-dashes, no semicolons.
- Subagents never commit. They report the changed files.
- `Edit` of `package.json`, `.githooks/**`, `.claude/settings.json`, `.claude/hooks/**`, `.claude/marketplace/**` and `commitlint.config.*` asks the owner. Batch those edits per task.

Facts this plan rests on:
- `documented:` `docs/superpowers/specs/stage-1-core-logic.md` Checks, CI, Dependency updates, Lint and types, Hooks.
- `documented:` `docs/architecture.md` Repository and delivery: Dependabot groups updates monthly, one group per ecosystem.
- `documented:` `.githooks/pre-commit` runs `npm run --if-present check` only when code, config or test paths are staged. Paths under `test/` count.
- `documented:` `.githooks/commit-msg` takes commitlint from the main checkout's `node_modules`.
- `measured:` `npm view knip dependencies` lists `oxc-parser` and no `typescript`, so knip works with TypeScript 7.
- `measured:` `typescript@7.0.2` ships `bin/tsc` only, no `tsserver`. `tsc --lsp -stdio` starts a language server.
- `measured:` `biome explain noFloatingPromises` reports `lint/nursery/noFloatingPromises` in 2.6.6.
- `measured:` vitest 5.1.0 peers `vite ^6.4 || ^7 || ^8` and `@types/node ^22 || >=24`.
- `measured:` ponytail v5.3.3 registers `SessionStart`, `SubagentStart` and `UserPromptSubmit` hooks. `SubagentStart` injects its rules into every subagent.
- `measured:` ponytail v5.3.3 reads `PONYTAIL_DEFAULT_MODE` (`off`, `lite`, `full`, `ultra`) and exports `getPonytailInstructions(mode)` from `hooks/ponytail-instructions.js`.
- `documented:` https://code.claude.com/docs/en/hooks: tool hooks in a subagent receive `agent_id` and `agent_type`. PreToolUse may return `additionalContext`.
- `documented:` https://code.claude.com/docs/en/plugins-reference: a plugin declares LSP servers in `lspServers` of `plugin.json` or in `.lsp.json`.
  `command` and `extensionToLanguage` are required. `command` supports `${CLAUDE_PROJECT_DIR}`. Unknown keys fail validation.
- `documented:` https://code.claude.com/docs/en/settings-reference#enabledplugins: `enabledPlugins` takes `plugin@marketplace`. A plugin source pins `sha`, which wins over `ref`.
- `assumed:` a marketplace plugin that ships only an LSP server is valid. The docs are silent. Task 7 Step 6 proves it in a session (not load-bearing: the fallback is typecheck in `npm run check`).

## Review Focus

1. A docs-only commit still skips `npm run check`. Task 3 pins it with a hook test.
2. A worktree without `node_modules` still commits. Task 3 runs `commit-msg` from a worktree layout.
3. A link to a heading with punctuation, such as `(version 6, 2026-11-02)`, resolves. Task 2 pins it.
4. The format hook gets a path outside the repository or a deleted file. It exits 0 and changes nothing. Task 4 pins it.
5. A Dependabot PR passes the PR title check. Task 5 pins the prefixes in a commitlint test.

---

### Task 1: Workspace, config and `npm run check`

**Files:**
- Modify: `package.json`, `package-lock.json`, `.gitignore`
- Rename: `commitlint.config.js` to `commitlint.config.cjs`
- Create: `.nvmrc`, `.editorconfig`, `tsconfig.base.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `knip.json`
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/index.ts`, `packages/core/src/index.test.ts`

**Interfaces:**
- Produces: root scripts `lint`, `typecheck`, `test`, `knip`, `docs:links`, `check`. `check` runs them in that order and stops at the first failure.
- Produces: Vitest projects `core` (`packages/core/**/*.test.ts`) and `repo` (`test/**/*.test.ts`, `tools/**/*.test.mjs`).

- [ ] **Step 1: Root `package.json`**
  `"type": "module"`, `"workspaces": ["packages/*"]`, `engines`, the exact devDependencies above. Keep `prepare`.
  `docs:links` is a placeholder `node tools/check-docs-links.mjs` that Task 2 creates. Until then `check` omits it.
  `test` runs `vitest run --coverage` with the v8 provider and no threshold. `typecheck` runs `tsc -b`.
- [ ] **Step 2: Config files**
  `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `module` and `moduleResolution` `nodenext`, `target` `es2024`, `noEmit`.
  `biome.json`: recommended rules, the a11y and React hooks rules, `nursery.noFloatingPromises` as error.
  `noRestrictedImports` in `packages/core/**` bans `firebase`, `firebase/*`, `firebase-admin`, `firebase-functions` and `node:*`.
  `knip.json`: `includeEntryExports: true`, workspace `packages/core` with entry `src/index.ts`.
  `.editorconfig`: UTF-8, LF, final newline, 2 spaces.
- [ ] **Step 3: Failing smoke test**
  `packages/core/src/index.test.ts`: `expect(coreVersion).toBe(1)`.
  Run `npx vitest run --project core`. Expected: FAIL, `coreVersion` not exported.
- [ ] **Step 4: `export const coreVersion = 1` in `packages/core/src/index.ts`**
- [ ] **Step 5: Restricted import check**
  Add a temporary `import "node:fs"` to `index.ts`. Run `npm run lint`. Expected: FAIL naming `noRestrictedImports`. Remove the line.
- [ ] **Step 6: Run `npm run check`.** Expected: every step exits 0.
- [ ] **Step 7: Commitlint 21 smoke**
  Run `echo "feat: x" | npx commitlint` and `echo "bad" | npx commitlint`. Expected: exit 0, then exit 1.

### Task 2: Docs link check

**Files:**
- Create: `tools/check-docs-links.mjs`, `tools/check-docs-links.test.mjs`
- Modify: `package.json` (add `docs:links` to `check`)

**Interfaces:**
- Produces: `checkLinks(rootDir: string): Promise<string[]>`, one message per broken link. The CLI prints them and exits 1 when any exist.

- [ ] **Step 1: Failing tests on fixtures in a temp directory**
  - `reports a missing relative file`: `[x](missing.md)` gives one message with file and line.
  - `reports a missing anchor`: `[x](a.md#nope)` gives one message.
  - `resolves a GitHub anchor with punctuation`: heading `## Features (version 6, 2026-11-02)` matches `#features-version-6-2026-11-02`.
  - `reports a missing backticked repository path`: `` `packages/nope.ts` `` gives one message.
  - `ignores backticked globs, placeholders and URLs`: `` `**/*.md` ``, `` `<APP_DOMAIN>` ``, `` `students/{uid}` `` and `https://` links give none.
- [ ] **Step 2: Run `npx vitest run tools`.** Expected: FAIL.
- [ ] **Step 3: Implement `checkLinks`**
  Scan `*.md` in the repository, minus `node_modules`, `private/` and `.claude/worktrees/`.
  A backticked token counts as a path when it contains `/`, has no `*`, `{`, `<` or space, and its first segment exists at the root.
- [ ] **Step 4: Run the tests, then `npm run docs:links` on the repository.** Expected: PASS and exit 0. Fix real broken links found.

### Task 3: Hook tests

**Files:**
- Create: `test/hooks/helpers.ts`, `test/hooks/commit-msg.test.ts`, `test/hooks/pre-commit.test.ts`, `test/hooks/pre-push.test.ts`

**Interfaces:**
- Produces: `makeRepo(): Promise<{dir: string, git(...args: string[]): Promise<{code: number, stderr: string}>}>`. It creates a temp repository with the hooks copied in, a noreply identity and a branch `feat/x`.

- [ ] **Step 1: Write the tests**
  - `commit-msg`: accepts `feat: add x`. Rejects `bad`. Rejects a message with a `Co-Authored-By: Claude` trailer.
  - `pre-commit`: blocks a commit on `main`. Blocks a staged `private/a.txt`, a staged `.env` and `app/index.html`. Blocks a non-noreply author email.
  - `pre-commit`: a docs-only commit prints `npm run check skipped`.
  - `pre-push`: blocks `refs/heads/main`. Allows `refs/heads/feat/x`.
  - Each test that needs gitleaks skips with a clear message when gitleaks is missing.
- [ ] **Step 2: Run `npx vitest run --project repo test/hooks`.** Expected: PASS. A failing test is a hook defect. Report it, do not change the hook.

### Task 4: PostToolUse format hook

**Files:**
- Create: `.claude/hooks/format-edited.mjs`, `test/hooks/format-edited.test.ts`
- Modify: `.claude/settings.json`

**Interfaces:**
- Consumes: the PostToolUse JSON on stdin, `tool_input.file_path`.
- Produces: runs `npx biome check --write <file>` from the file's checkout root. Always exits 0.

- [ ] **Step 1: Failing tests, the hook run as a subprocess with JSON on stdin**
  - `formats an edited .ts file`: badly indented input comes out formatted.
  - `ignores a file outside the repository`, `ignores a deleted file`, `ignores a .md file`: exit 0, file unchanged.
- [ ] **Step 2: Implement the hook.** Handle `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, `.json`, `.jsonc`.
- [ ] **Step 3: Register it in `.claude/settings.json`** under `PostToolUse` with matcher `Edit|Write|MultiEdit`.
- [ ] **Step 4: Run the tests.** Expected: PASS.

### Task 5: CI

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/pr.yml`, `test/ci/commitlint-prefixes.test.ts`

- [ ] **Step 1: `ci.yml`** on `pull_request` and `push` to `main`.
  `permissions: contents: read`, `concurrency` per ref with `cancel-in-progress: true`, `timeout-minutes: 15`.
  Steps: checkout with `fetch-depth: 0`, setup-node from `.nvmrc` with npm cache, `npm ci`, gitleaks 8.30.1 binary, `npm run check`.
  A second job runs `gitleaks git --redact` over the full history.
- [ ] **Step 2: `pr.yml`** on `pull_request` types `opened`, `edited`, `synchronize`.
  It checks the PR title with commitlint and pipes the PR body to `gitleaks stdin`.
  Title and body reach the shell through `env`, never through `${{ }}` inside `run`.
- [ ] **Step 3: Test `commitlint-prefixes.test.ts`.** `build(deps): bump x` and `ci(deps): bump y` pass commitlint.
- [ ] **Step 4: Validate.** Run `npx vitest run test/ci`. Expected: PASS. CI itself runs on the PR.

### Task 6: Dependabot and `npm audit`

**Files:**
- Create: `.github/dependabot.yml`, `.github/workflows/audit.yml`

- [ ] **Step 1: `dependabot.yml`.** Ecosystems `npm` and `github-actions`, `interval: monthly`, one group per ecosystem.
  Commit prefixes `build` for npm and `ci` for actions, `include: scope`.
- [ ] **Step 2: `audit.yml`.** Weekly `schedule` and `workflow_dispatch`. `permissions: contents: read, issues: write`.
  `npm audit --audit-level=high`. On failure, github-script opens an issue titled `npm audit failed`, or comments on the open one.
- [ ] **Step 3: Validate.** The owner runs the workflow once by `workflow_dispatch` after merge.

### Task 7: Agent tooling and docs

**Files:**
- Modify: `.claude/marketplace/.claude-plugin/marketplace.json`, `.claude/settings.json`
- Create: `.claude/marketplace/plugins/typescript-native-lsp/.claude-plugin/plugin.json`
- Create: `.claude/hooks/ponytail-context.mjs`, `test/hooks/ponytail-context.test.ts`
- Modify: `biome.json`
- Modify: `.claude/skills/commit-changes/SKILL.md`
- Modify: `docs/architecture.md` Stack, `docs/superpowers/specs/stage-1-core-logic.md` Lint and types

- [ ] **Step 1: ponytail.** Add it to the local marketplace with `source: github`, `repo: DietrichGebert/ponytail`, the tag and SHA above. Enable `ponytail@repentitor`.
  Set `env.PONYTAIL_DEFAULT_MODE` to `off` in `.claude/settings.json`, so no session or subagent gets it by default.
- [ ] **Step 1a: Failing tests for `.claude/hooks/ponytail-context.mjs`**, in `test/hooks/ponytail-context.test.ts`, the hook run as a subprocess with PreToolUse JSON on stdin.
  - `injects on the first code edit`: `Edit` of `packages/core/src/x.ts` prints `hookSpecificOutput.additionalContext` holding the ponytail rules.
  - `injects once per agent`: a second code edit with the same `session_id` and `agent_id` prints nothing.
  - `injects again for another agent`: a new `agent_id` in the same session gets the rules. A missing `agent_id` counts as the main session.
  - `ignores non-code paths`: `docs/x.md` prints nothing.
  - `never blocks`: every case exits 0 and never sets `permissionDecision`.
  - `falls back without the plugin`: with no ponytail install found, the context asks to invoke the `ponytail` skill before editing.
- [ ] **Step 1b: Implement the hook.** Code paths: `packages/`, `app/` except `app/index.html`, `functions/`, `tools/`, `test/`, and root `*.ts`, `*.mjs`, `*.cjs` files.
  The rules come from `getPonytailInstructions('full')` in `hooks/ponytail-instructions.js` of the installed plugin.
  The install path comes from `installed_plugins.json` in the Claude config dir, entry `ponytail@repentitor`.
  The once-per-agent marker lives in the OS temp dir, keyed by `session_id` and `agent_id`.
  Register it under `PreToolUse` with matcher `Edit|Write|MultiEdit`.
- [ ] **Step 1c: Gates.** Biome `complexity.noExcessiveCognitiveComplexity` as error at its default maximum.
  The `commit-changes` skill adds `ponytail-review` to the review step of a PR that changes code.
- [ ] **Step 2: TypeScript language server plugin.** `plugin.json` with this `lspServers` entry, then list it in the marketplace with a relative path source and enable it.
  ```json
  { "typescript": { "command": "${CLAUDE_PROJECT_DIR}/node_modules/.bin/tsc", "args": ["--lsp", "-stdio"],
    "extensionToLanguage": { ".ts": "typescript", ".tsx": "typescriptreact", ".mts": "typescript", ".cts": "typescript" } } }
  ```
- [ ] **Step 3: Validate.** Run `claude plugin validate .claude/marketplace` if the installed CLI has it. Expected: no errors.
- [ ] **Step 4: Branch review contract.** Add the verdict per acceptance criterion to the reviewer report section of the skill: `met` with `file:line` or a test, `not met`, `not verifiable`.
- [ ] **Step 5: Docs.** Stack: TypeScript 7 under Build, ponytail and the TypeScript language server under Agent tooling.
  Replace the spec line on `tsserver` with the `tsc --lsp` server.
- [ ] **Step 6: Verify after merge.** Claude Code reads `.claude/` from the main checkout, so this runs on `main`.
  In a new session, an agent edit of a `.ts` file shows LSP diagnostics and, on the first edit, the ponytail rules.
  A docs-only subagent shows no ponytail rules.

### Task 8: Finish

- [ ] Run `npm run check`. Expected: exit 0. Paste the summary into the PR comment.
- [ ] Remove this plan file, per `docs/roadmap.md` line 11.
- [ ] Branch review with a verdict per acceptance criterion, then `code-review`, then the PR closing #34 and #31.
