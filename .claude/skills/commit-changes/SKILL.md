---
name: commit-changes
description: Use when work on an issue starts, before writing a commit message, committing, opening or editing a pull request, briefing a reviewer subagent, writing a plan or adding an entry to `.claude/lessons.md`. Holds the commit format, the PR title and body rules, the review step, the reviewer brief and report contract, the fact tags of a plan and the lesson format.
---

# Commits, pull requests, reviews and plans

## Issues

- When the worktree of an issue is created, its Status on the project board goes to In Progress with `gh project item-edit`.

## Commits

- The message follows Conventional Commits: `<type>[(<scope>)][!]: <description>`. commitlint checks it.
- The subject is imperative and lower case. commitlint checks the lengths.
- The subject says what changes. The body says why.
- The commitlint body cap applies to branch commits. The squash commit on `main` takes the PR description as its body.
- Subagents never commit. An implementer brief drops the "Commit your work" step and asks for the changed files.
- The main session commits after showing the diff.
- Check `git diff --cached` before every commit.

## Pull requests

- PRs squash-merge. The PR title becomes the commit subject on `main`, and release-please reads only that subject.
- The title follows the commit format. A breaking change has `!` before the colon.
- The PR description becomes the commit body on `main`.
- The description follows `.github/pull_request_template.md`, has `Closes #N` and has at most 15 lines.
- The description passes `gitleaks stdin` before the PR opens.
- Before `gh pr create`, run the `code-review` skill and fix its findings.
- A PR that changes `firestore.rules`, `functions/` or sign-in also runs `/security-review`. A PR that changes the UI also runs `/impeccable critique`.
- A PR that changes code also runs the `ponytail-review` skill.
- Verification evidence and the review record go into one PR comment, not into the description.

## Reviewer briefs

- A brief gives the issue number, the commit range and the pages to read first.
- A brief never says what was decided or why. The reviewer reads the change without that framing.
- The reviewer reads `AGENTS.md` and the matching `.claude/rules/` files first. A broken rule is a finding.
- The reviewer reads each changed file whole, not only the hunk.
- Findings cover correctness and rule breaks only. Style, naming and preference are not findings.
- Each finding is one line: `file:line`, what goes wrong and the evidence.
- The report starts with `none` when there is no finding.
- A branch review of a stage gives one verdict per acceptance criterion of the spec.
- A verdict is `met` with `file:line` or a test, `not met`, or `not verifiable`.
- The last line starts with `Unverified:` and names what could not be checked, or reads `Unverified: nothing`.

## Plans

Stage plans tag every fact they rest on, one line each.

- `documented:` path and line, then the fact.
- `measured:` the command and what it printed, then the fact.
- `assumed:` the fact and what rests on it.

A load-bearing `assumed:` fact does not stay in a finished plan.
Measure it, ask it as a question, or end it with `(not load-bearing: <reason>)`.

## Lessons

- Each new entry in `.claude/lessons.md` names the PR number or the date that taught it, such as `(#19)` or `(2026-11-05)`.
