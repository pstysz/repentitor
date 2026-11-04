# 0009. Repo, tests and CI

## Status
Accepted

Date: 2026-11-04

## Context
The repository holds a PWA, functions and a pure logic package.
CI must deploy to Firebase without storing long-lived secrets.

## Options

### Option 1: npm workspaces
- Cost: none beyond npm.
- Gain: the default tool, with no extra install.
- Loss: fewer disk and speed optimizations than pnpm.

### Option 2: pnpm
- Cost: one more tool to install.
- Gain: faster installs and stricter dependencies.
- Loss: the gain is small here.

### Option 3: ESLint plus Prettier
- Cost: two tools and more configuration.
- Gain: mature plugins, including type-aware floating-promise checks.
- Loss: slower runs and more dependencies than Biome.

### Option 4: Equal test layers
- Cost: slow suites.
- Gain: broad coverage.
- Loss: brittle end-to-end tests.

### Option 5: Unequal test layers
- Cost: discipline about where logic lives.
- Gain: fast, stable feedback.
- Loss: thin coverage of the UI.

### Option 6: A service account JSON key for CI
- Cost: key storage and rotation.
- Gain: simple setup.
- Loss: a long-lived secret.

### Option 7: Workload Identity Federation for CI
- Cost: a one-time setup.
- Gain: short-lived credentials, no key.
- Loss: more setup steps.

## Decision
Use npm workspaces.
Put most tests in `packages/core`.
Add one rules test file on the emulator, a few component tests and two or three Playwright smoke paths.
Use Workload Identity Federation and no JSON key.
Biome lints and formats.
Its floating-promise rule is used if the installed version has one.
If it has none, a new ADR records the gap and its mitigation.

## Consequences
- Positive: fast tests and no long-lived CI secret.
- Negative: UI coverage is thin by design.
- Negative: a floating-promise gap may remain until Biome adds a rule.
