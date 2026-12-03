---
name: open-pr
description: Use when a branch is ready for a pull request. Runs the review, then opens the PR.
---

# Open a pull request

## Steps

1. `git status --porcelain` prints nothing. Uncommitted work gets a commit first, as in [Commits](#commits).
2. `HEAD` is the reviewed head of the [record](#record) and no finding is open. Otherwise follow [Review](#review).
3. Write the description to the file `pr-body.md` in the worktree's gitignored `.superpowers` folder. It follows the `commit-changes` skill.
4. `gitleaks stdin --ignore-gitleaks-allow --config <cfg> < <file>` passes. `<cfg>` is the config the git hooks pick: `private/gitleaks.toml` of the main checkout when it exists, else `.gitleaks.toml`.
5. The gate of [Rounds](#rounds) step 6 passed on `HEAD`. The same holds before every later push. Then `git push origin <branch>`. Every later push of the branch takes the same form. The sandbox cannot write the upstream to the git config, so `-u` fails.
6. `gh pr create --head <branch> --title "<title>" --body-file <file>`. Then `node tools/flow/flow.mjs phase <N> pr-open`, with N the issue number of the branch. A branch without an issue number skips it.
7. Post verification evidence and the record as one PR comment.
8. Give the link `<PR URL>/files`. Then ask the owner with `task-end-report`, unless the owner already chose `Merge when ready`.

## Commits

- The main session commits branch work without asking. This covers the work, review fixes and fixes after a failed check. The text follows `commit-changes`.
- The owner approves two things: opening the PR and the merge.
- When a PR exists, a commit is pushed after its verify round, without asking. See [Review](#review).
- When a commit makes the PR title or description wrong, update the description file of step 3 and the title in the [record](#record). Step 4 of [Steps](#steps) passes on the file. After the push of that commit, run `gh pr edit <N> --title "<title>" --body-file <file>`. Then the report of `task-end-report` is printed again with the new texts before the merge question.

## Rebase

- It runs only before round 1. Skip it when the [record](#record) holds a round.
- Skip it when `git merge-base --is-ancestor origin/main HEAD` exits 0.
- Skip it when `git ls-remote --exit-code --heads origin <branch>` exits 0. A pushed branch is never rebased.
- Otherwise run `git rebase origin/main` with `dangerouslyDisableSandbox: true`.
- After a conflict, `git rebase --continue`, `--skip` and `--abort` also run with `dangerouslyDisableSandbox: true`.
- Never rebase inside the sandbox. See [Tooling](../../../AGENTS.md#tooling).

## Review set

The full round runs these when the diff touches a code path. Each starts in a fresh context. A code path is any path outside `.claude/`, `.githooks/`, `.github/`, `docs/` and the root `*.md` files. A round on a diff without one runs the `reviewer` agent alone.

- The `reviewer` agent, as itself.
- The `code-review` skill.
- The `ponytail-review` skill when code changes.
- `/security-review` when `firestore.rules`, `functions/` or sign-in change.
- `/impeccable critique` when the UI changes.

A skill or slash command runs in a new `general-purpose` agent that makes no edits. If that fails, the main session runs it and the record says so.

## Review

A round reads the diff between two commits. `git status --porcelain` prints nothing before each round. The [judge](#judge) gives each finding of a round a verdict. A round without findings needs no judge.

- A branch with no round in the [record](#record) runs the [rounds](#rounds).
- A commit after the rounds ended gets one verify round, from the reviewed head to `HEAD`. Its head becomes the reviewed head. A `fix` verdict of that round is an [owner question](#owner-questions) and is not applied.
- The verify round of the [Conflict](../merge-pr/SKILL.md#conflict) section of `merge-pr` is the exception. Its `fix` verdict is applied once, as that section says.
- A verify round is the `reviewer` agent alone, then the judge.

## Rounds

1. `git fetch origin`, then the [rebase](#rebase).
2. Round 1 is the full round. The [review set](#review-set) reads the diff from `git merge-base origin/main HEAD` to `HEAD`.
3. The main session applies every `fix` verdict and nothing else. `npm run check` passes. The fixes become one commit.
4. Rounds 2 and 3 are verify rounds. Each reads the diff from the previous round's head to `HEAD`.
5. The rounds end with the first round without a `fix` verdict, or with round 3. A `fix` verdict of round 3 is an [owner question](#owner-questions) and is not applied.
6. The last round's head is the reviewed head. The gate runs on it:
   - Run `node tools/flow/flow.mjs gate` in one Bash call with a timeout of 600000 ms and `dangerouslyDisableSandbox: true`. The call carries the environment that `test:emulator` needs on this machine.
   - It prints `gate pass <sha>`, or `gate pass <sha> reused` for a head that passed before. It refuses a dirty tree with `gate needs a clean tree: commit first`.
   - `gate fail <sha>` gets a fix commit, its verify round as in [Review](#review) and the gate again. The second failed fix of one check is an [owner question](#owner-questions).
   - A branch cut before #378 has no `gate` command. Its worktree lacks `tools/worktree-ports.mjs`. It runs `npm run check`, `npm run test:emulator` and `npm run build -w app` instead, once per head, in the same call form. This fallback is a one-time artifact.
7. After the gate passes, run `node tools/flow/flow.mjs phase <N> reviewed`, with N the issue number of the branch. A branch without an issue number skips it.

## Judge

The judge is a new `general-purpose` agent with `model: fable`. It makes no edits. It gets the round's diff file, each finding as its reviewer wrote it, the [record](#record) and the issue number. It reads the code to confirm each finding. The main session never changes a verdict.

- `fix`: a confirmed break of a written rule, an unmet `Done when` item or spec acceptance criterion, or a concrete failure with its trigger. The branch causes it. A confirmed finding outside the issue's scope is also a `fix` when it lies in a file the diff changes and its fix is up to about 20 lines.
- `owner`: the fix needs a choice of the owner kind, as in the [plan judge](../start-issue/SKILL.md#plan-judge). When a source listed there settles a choice that is not of the owner kind, the `fix` and `drop` lines decide the verdict. The reason of such a `fix` names the source and its location.
- `drop`: everything else, with a one-line reason. This covers an unconfirmed finding, a preference, a case without an observed or routine trigger, any other out-of-scope finding and a repeat of a dropped or closed finding.

In a verify round, an unresolved `fix` finding stays `fix`. Any other finding on lines the diff does not change is a `drop`.

## Owner questions

1. Open findings are the `owner` verdicts and the `fix` verdicts that were not applied. The judge merges related ones into one question.
2. They are asked once, after the rounds end and before the action question of `task-end-report`. Each call of `AskUserQuestion` holds up to 4.
3. Each question follows `ask-owner`. Its answers keep the code, fix, or stop.
4. Keep the code closes the finding. Stop changes nothing and ends `open-pr` and `merge-pr`.
5. All fix answers of one call become one commit. It gets one verify round, as in [Review](#review).
6. A case this skill does not cover stops it and is one owner question.

## Record

The file `review.md` in the worktree's gitignored `.superpowers` folder is the record. It holds the PR title, the reviewed head and each round with its two SHAs and its reviewers. Each finding has one line: source, verdict, reason and state. The judge's lines are copied as written. Owner answers go there too. A PR comment repeats the record at step 7 and at each later push. Without the file, the record in the last PR comment counts. Without both, no commit counts as reviewed.

## Reviewer brief

- Give the issue number, the two SHAs, the diff file and the pages to read first. `git diff --output=<file> <from> <to>` writes the diff to the scratchpad.
- A verify round also lists the `fix` findings it checks. The reviewer answers `resolved` or `not resolved` for each. It reports a new defect only on lines the diff changes.
- Never say what was decided or why. Never list dropped or closed findings. The judge removes repeats, so the reviewer reads the change without that framing.
