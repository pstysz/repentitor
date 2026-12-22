---
name: commit-changes
description: Use before writing a commit message, committing, or writing a PR title or description. Holds the commit format and the PR title and description rules.
---

# Commits and pull request text

## Commits

- The message follows Conventional Commits: `<type>[(<scope>)][!]: <description>`. commitlint checks it.
- The scope `flow` takes the types `chore`, `docs`, `ci`, `test` or `refactor`. It never takes `feat`, `fix`, `perf` or `revert`, because they bump the release version. commitlint rejects them.
- The subject is imperative and lower case. commitlint checks the lengths.
- The subject says what changes. The body says why.
- The commitlint body cap applies to branch commits. The squash commit on `main` takes the PR description as its body.
- The main session commits branch work without asking.
- Check `git diff --cached` before every commit.

## Pull requests

- PRs squash-merge. The PR title becomes the commit subject on `main`. release-please reads the whole commit message, which is the subject, the body and its footers.
- The title follows the commit format. A breaking change has `!` before the colon.
- The PR description becomes the commit body on `main`.
- The description follows `.github/pull_request_template.md` and has at most 15 lines. A branch with an issue ends it with `Closes #N`, or with `Refs #N` when the issue stays open after the merge.
