# 0010. Delivery and release

## Status
Accepted

Date: 2026-11-04

## Context
One owner merges all changes through pull requests.
The repository is public, so secrets and history quality matter.

## Options

### Option 1: Merge commits
- Cost: none.
- Gain: full branch history is kept.
- Loss: noisy history on `main`.

### Option 2: Squash merge with Conventional Commit titles
- Cost: discipline on titles, checked by commitlint.
- Gain: one clean commit per change and a base for release notes.
- Loss: branch history is lost on `main`.

### Option 3: Per-package versions
- Cost: tooling and release coordination.
- Gain: independent versioning.
- Loss: there are no separate packages to version.

## Decision
Squash merge with Conventional Commit titles.
Release with release-please and a single version.
Run gitleaks and commitlint locally and in CI.
Group Dependabot updates weekly.

## Consequences
- Positive: a clean history and automatic release notes.
- Positive: secret leaks are caught before and after push.
- Negative: a contributor must write a valid title.
- Negative: one version covers every part of the repo.
