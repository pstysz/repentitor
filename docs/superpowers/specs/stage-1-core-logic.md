# Stage spec: Core logic

Status: Draft. It holds the mechanisms of stage "Core logic" in [roadmap.md](../../roadmap.md#stage-1-core-logic).
The stage completes this file and sets its status to Approved before any code.

The roadmap holds the deliverables and the exit criteria of the stage.
This file holds the tool settings and the checks behind them.

## Legacy mapping fixture

- The mapping test uses a synthetic legacy review-state fixture in `seed/`.
- The fixture has the shape of the legacy data in [legacy-app.md](../../legacy-app.md).

## Checks

- `npm run check` runs Biome, typecheck and unit tests, identically in `pre-commit` and CI.
- `npm run check` includes a docs link check. It resolves every relative link and every backticked repository path.

## CI

- CI checks the PR title with commitlint and the PR body with gitleaks. gitleaks scans full history in CI.
- CI workflows set `permissions: contents: read`, a `concurrency` group that cancels older runs, and `timeout-minutes`.

## Dependency updates

- The Dependabot schedule and grouping are in [Repository and delivery](../../architecture.md#repository-and-delivery).
- Dependabot uses the commit prefixes `build:` for npm and `ci:` for GitHub Actions.
- A weekly `npm audit` workflow opens an issue on failure, or updates the open one.

## Lint and types

- Biome turns on its a11y and React hooks rules, and its floating-promise rule if the installed version has one.
- A Biome `noRestrictedImports` rule keeps Firebase and Node imports out of `packages/core`.
- `tsconfig.base.json` adds `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` and `noImplicitReturns`.
- knip runs with `includeEntryExports`.
- The repository adds coverage, `.editorconfig`, `engines` and `.nvmrc`.
- The TypeScript version is pinned to one that ships `tsserver`, so the TypeScript language server plugin works.
- dependency-cruiser is a later option, once a third workspace lands.

## Hooks

- Vitest tests run the `commit-msg`, `pre-commit` and `pre-push` hooks as subprocesses.
- A PostToolUse hook runs `biome check --write` on each file an agent edits.

## Branch review

- The branch review gives a verdict per acceptance criterion: `met` with `file:line` or a test, `not met` or `not verifiable`.
- It extends the reviewer report contract of the `commit-changes` skill.
- A defect found after the first review gets a test, a lint rule or a hook in the same PR.
