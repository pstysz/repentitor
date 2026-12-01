---
name: merge-pr
description: Use when the owner approves the merge of a pull request. Merges it, removes the worktree and the local branch, and offers the next issues.
---

# Merge a pull request

The approval is any explicit owner approval, such as `Merge when ready` in `task-end-report`.

## Reviewed head

A Dependabot PR has no review and skips this section. It goes through CI only.

1. `git fetch origin`. `git status --porcelain` prints nothing and no finding is open.
2. `git rev-parse HEAD`, `git rev-parse origin/<branch>` and the reviewed head of the [record](../open-pr/SKILL.md#record) print one SHA.
3. `gh pr view <N> --json title,body` prints the title of the record and the text of the description file of [open-pr](../open-pr/SKILL.md#steps) step 3. Trailing whitespace does not count. Otherwise the merge waits. The PR text is updated as in the [Commits](../open-pr/SKILL.md#commits) of `open-pr` and the merge question repeats. Without the file, this skill stops and is an owner question.
4. When step 1 or 2 fails, the merge waits. Local work gets a commit, the verify round of [Review](../open-pr/SKILL.md#review), the owner questions and a push. Then this section runs again.
5. A pushed commit that the worktree lacks, or a conflict with `main`, stops this skill and is an owner question.

## Merge

1. Run `gh pr checks <N> --watch --fail-fast` with a Bash timeout of 600000 ms. It waits for pending checks. Merge only when it exits 0 with every check green. Stop otherwise. Until 2026-12-01 the [local gate](#local-gate-until-2026-12-01) replaces this step.
2. `gh pr merge <N> --squash --match-head-commit <reviewed head>`. GitHub refuses the merge when the PR head is another commit. Never add `--delete-branch`. GitHub deletes the remote branch.
3. A Dependabot PR gets a short `--body` and no `--match-head-commit`. The PR body becomes the commit body and commitlint caps it.
4. Never push to a merged branch.

## Local gate until 2026-12-01

GitHub Actions starts no job until the monthly minutes reset on 2026-12-01. The owner decided that a merge passes on these local runs of the CI jobs until then. #323 removes this section.

1. In the worktree, after `git fetch origin`, each command exits 0:
   - `npm run check`
   - `gitleaks git --redact --no-banner --ignore-gitleaks-allow --config .gitleaks.toml .`
   - `JENV_VERSION=25.0 npm run test:emulator`, with `dangerouslyDisableSandbox: true`
   - `npm run build -w app`
   - `node tools/check-pr-commits.mjs origin/main..HEAD`
   - `git -c core.quotePath=false diff --name-only --no-renames origin/main...HEAD | .github/scripts/check-pr-paths.sh`
   - `gh pr view <N> --json title --jq .title | npx --no-install commitlint --config commitlint.config.cjs`
   - `gh pr view <N> --json title,body --jq '.title + "\n\n" + .body' | gitleaks stdin --redact --no-banner --ignore-gitleaks-allow --config .gitleaks.toml`
2. A PR comment lists each command with its result and the head SHA it ran on.
3. Any failure stops the merge.

## Cleanup

1. Call `ExitWorktree` with `keep`. `remove` refuses after a squash merge.
2. Wait until `gh pr view <N> --json state` shows `MERGED`.
3. From the main checkout run `git worktree remove <path>`.
4. `git branch -D <branch>`.
5. `git pull --ff-only`.
6. Run `npm ci` when `git diff --name-only ORIG_HEAD HEAD -- package-lock.json` prints a path.
7. `node tools/flow.mjs release <N>`, with N the issue number of the branch. A branch without an issue number skips this step.

Steps 3 to 6 run with `dangerouslyDisableSandbox: true`. The sandbox keeps the worktree list, the git config and the npm cache read-only. A pull that changes harness files fails with `unable to unlink old`.

## Next work

1. Run `node tools/next-issues.mjs`. Its first line gives the free slots of `flow.config.json`. With 0 free slots, offer nothing: name the held slots of `node tools/flow.mjs status` to the owner, say that the offer comes after the next merge, and skip to step 11. Never offer an issue or a stage step it does not print. Never offer an issue under its `waiting:` line. Offer an issue under its `backlog:` line only when no issue and no stage step above that line is left after steps 3 and 5.
2. Each line under `stages:` is a stage step that can run per [Releases](../../../docs/roadmap.md#releases): `spec`, `issues` or `close`, then the milestone of the stage. The script already leaves out the Exit checks issue of a stage while a milestone of its dependencies is open.
3. Find the other sessions of this repository. Each local session has a socket `/tmp/cc-socks/<pid>.sock`. Skip the PID `$PPID` of the Bash shell, which is this session. Read the folder of each other PID with `lsof -a -d cwd -p <pid> -Fn` and `dangerouslyDisableSandbox: true`, because the sandbox hides other processes. A session belongs to this repository when its folder is the main checkout of step 8 or lies under it. Ask each such session at `uds:/tmp/cc-socks/<pid>.sock` which issue or stage step it works on and which comes next. Drop those issues and stage steps. Without `/tmp/cc-socks`, run `ListAgents`. Ask only the other sessions that work on this repository.
4. Send each question with `notify_when_idle: true`. The wait for a session ends at its answer or at its idle or expiry notice. A session without an answer is named to the owner.
5. Before the question, judge which issues left can start beside the work in progress. This is a judgment from the code, not a match of paths.
   - Work in progress is every other branch in `git worktree list` whose PR is not merged, with or without an issue. Read its `git diff origin/main...<branch>`, and from the main checkout its `git -C <worktree> diff HEAD`. Add what its issue Scope still names. An open issue assigned to the owner without a worktree counts by its Scope.
   - For each issue left, read its body, its comments and the code its Scope creates or extends. Include the importers it must edit when it moves or deletes a symbol.
   - Two pieces of work conflict when both edit the same function or code block, the same document section, or the same config, manifest, lockfile, workflow or data file. Edits in different functions or sections of one file are no conflict.
   - Write one evidence line per issue: the file and the function or section that makes it free or conflicting.
   - Drop an issue that conflicts with work in progress.
6. Offer up to 3 sets in one question that follows `ask-owner`. A set holds up to 3 issues with no conflict between them, and never more items than the free slots of step 1. The largest set comes first. The block of a set names each issue with its title, its stage, what it changes and its evidence line, in place of After, Cost and Risk. It also names each issue that waits because it conflicts with an issue of the set or with work in progress, with its evidence line. Fewer issues left give fewer sets. A stage step of step 2 is an item of a set like an issue. It conflicts only with work that edits its spec or its roadmap section.
7. Start no work in this session. Each item of the chosen set gets a name and a start. For an issue the name is `<N>-<slug>` and the start is `/start-issue <N>`. The slug is 2 to 4 lower-case words of the title, with only `a-z`, `0-9` and `-`. For a `spec` step the name is `stage-<N>-spec` and the start is a prompt to write or finish the spec of stage N. For an `issues` step the name is `stage-<N>-issues` and the start is `/create-issues <N>`. For a `close` step the name is `stage-<N>-close` and the start is `/close-stage <N>`.
8. When `command -v herdr-app` succeeds and `HC_TERMINAL_ID` is set, open one Herdr tab per name with `dangerouslyDisableSandbox: true`, because the sandbox blocks the Herdr socket. The tab goes into the space of this session, not the space the owner looks at. The space is the `herdr.space` label of `hc get "$HC_TERMINAL_ID" --json`, also run with `dangerouslyDisableSandbox: true`. The command is `herdr-app do tab.new --space <space> --name <name> --folder <main checkout> --focus false --argv '["claude","-n","<name>","<start>"]'`. The main checkout is the parent folder of `git rev-parse --path-format=absolute --git-common-dir`. Name the opened tabs to the owner.
9. Otherwise, and after an `{"error": ...}` output or a classifier block, hand over one command for each name without an opened tab: `cd <main checkout> && claude -n <name> "<start>"`. The owner runs each in a new terminal. A blocked call is never retried in another form.
10. The session then closes its own Herdr tab, so the owner sees that it waits for nothing. This runs only when step 7 gave at least one name, every name got a tab, `HC_TERMINAL_ID` is set, and no background task, subagent or unanswered session is left. The reply names the opened tabs first. The last call of the turn is `herdr-app do terminal.kill --terminal "${HC_TERMINAL_ID:?}"` with `dangerouslyDisableSandbox: true`. The tabs it opened keep running.
11. A session that does not close ends its reply with one line. It names what is still pending: a running task, an unanswered session, an open question to the owner or the commands of step 9. With nothing pending, it says that its tab can be closed.
