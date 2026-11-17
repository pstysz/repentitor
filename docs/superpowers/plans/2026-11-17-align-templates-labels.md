# Align templates, labels and coverage with practice

Issue #63. Owns `.github/**`, `vitest.config.ts` and the repository labels.

## Facts

- `documented:` `.github/ISSUE_TEMPLATE/feature.md:5` sets `labels: enhancement`.
- `documented:` `.github/pull_request_template.md:8` holds the ADR checkbox.
- `documented:` `.github/workflows/ci.yml:16` and `.github/workflows/pr.yml:16` both set `GITLEAKS_VERSION: 8.30.1`.
- `documented:` `.github/actions/install-gitleaks/action.yml:5` marks `version` as required with no default.
- `documented:` `.github/workflows/pr.yml:39` scans the body only.
- `documented:` `.github/workflows/audit.yml:9` grants `issues: write` at workflow level.
- `measured:` `npx vitest run --project core --coverage --coverage.include='packages/core/src/**'` printed statements 99.23%, branches 97.04%, functions 100%, lines 100%.
- `measured:` `gh label list` printed `core`, `harness`, `docs`, `ci` and no `app` or `functions`.
- `measured:` `gh issue list --state open` printed one open issue with `enhancement` (#33) and none with `javascript`.
- `measured:` no test or tool reads git history in the `check` job, so `fetch-depth: 0` there is unused.

## Tasks

- [x] `.github/dependabot.yml`: explicit `labels:` per ecosystem, so Dependabot adds no default labels.
- [x] Replace `feature.md` with `task.md`: Context, Scope, Out of scope, Depends on, Owns, Done when. No default label.
- [x] PR template: the line `ADR: none` replaces the checkbox.
- [x] `action.yml`: `version` gets `required: false` and `default: 8.30.1`. Workflows drop `GITLEAKS_VERSION` and `with: version`.
- [x] `pr.yml`: scan the title and the body in one `gitleaks stdin` call. Drop `pull-requests: read`.
- [x] `ci.yml`: drop `fetch-depth: 0` in `check`. `secrets` keeps it.
- [x] `audit.yml`: `contents: read` at workflow level, `issues: write` plus `contents: read` at job level.
- [x] Path check: `.github/scripts/check-pr-paths.sh` reads paths on stdin. It fails when harness paths (`.claude/`, `.githooks/`) meet product paths (`packages/`, `app/`, `functions/`). A PR-only job runs it on `git diff --name-only HEAD^1 HEAD` with `fetch-depth: 2`. Tests in `test/ci/`.
- [x] `vitest.config.ts`: coverage `include: ['packages/core/src/**']`, thresholds statements 99, branches 97, functions 100, lines 100.
- [x] Labels: create `app` and `functions`. Relabel #33 from `enhancement` to `ci`.
- [ ] After the merge: delete `enhancement` and `javascript`.
- [ ] Remove this plan before the PR opens.

## Review
