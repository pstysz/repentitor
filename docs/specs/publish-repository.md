# Stage spec: Publish the repository

Status: Approved by the owner on 2026-12-01. It holds the mechanisms of stage "Publish the repository" in [roadmap.md](../roadmap.md#stage-12-publish-the-repository).
The exit criteria are in the same section.

The work is repository settings and owner or operator steps. Only the [Text scan removal](#text-scan-removal) changes code.
The rows of [harness.md](../../.claude/rules/harness.md#controls) that name a "Boundary after publication" become boundaries through the [Ruleset](#ruleset) and [Secret scanning](#secret-scanning).
GitHub Free offers rulesets, secret scanning, code scanning and private vulnerability reporting only for a public repository. So these steps follow the switch.

## Done before this stage

| Item | Where |
|---|---|
| A scan of every issue, PR, comment, title, commit message and Actions log | #80 |
| Repository description, topics and Dependabot alerts | #81 |
| `SECURITY.md` points at private vulnerability reporting | #81 |
| `CONTRIBUTING.md` points at `AGENTS.md` | #5 |
| No GitHub Support purge. Commits from before the history rewrites stay reachable through old pull request refs | #1 |

## Key rotation

Each credential that existed during development is rotated once.
It runs before the switch, per the owner decision of 2026-12-07 on #174.
The GitHub token row runs in the [Last checks](#last-checks) sitting, right before the switch, per the scope comment of 2026-12-07 on #174.
The operator does each cloud step, and the owner each GitHub step. A key value never enters a chat, an issue or a file of the repository.
CI deploys with no key, per [Workload Identity Federation](delivery.md#workload-identity-federation).

| Credential | Step | Check |
|---|---|---|
| Model API keys | Create a new key in the Anthropic console. Add it as a new version of the model key secret of the [Claude integration stage spec](claude-integration.md). A function reads a new version only after a redeploy. No deployed function reads the key before #708, so delete every older key in the console and disable the older secret versions at once, per the owner decision of 2026-12-07 on #174 | The console lists one key. #708 checks that a model call in production succeeds |
| GitHub token that the `SessionStart` hook exports | The owner revokes the token that `gh auth token -u <owner>` prints, where `<owner>` is the owner of the `origin` remote. For an OAuth sign-in that is the GitHub CLI grant under Applications in the account settings. For a personal access token it is that token. Then the owner runs `gh auth login` | `gh auth status` succeeds. The account settings list no older grant or token |
| Private key of the release GitHub App | Generate a new key in the App settings. Run `gh secret set RELEASE_APP_PRIVATE_KEY < <pem file>`, with the file outside the repository, and delete the file. After the next `release-please` job is green, delete the old key in the App settings | The next `release-please` job is green. The App settings list one key |
| Service account keys | For each account of `gcloud iam service-accounts list`, run `gcloud iam service-accounts keys list --iam-account=<email> --managed-by=user`. Delete each key found | Every list is empty |
| `.env*` files | The operator lists the `.env*` files of the main checkout and of each worktree. Each key in them is rotated, or the file is deleted | The operator's comment on #4 |

The Firebase web config and the reCAPTCHA site key are not rotated.
The app bundle sends both to every browser, so neither is a secret.

## Last checks

The owner runs these right before the switch, in this order.

1. Check the project board by hand: title, description, README, draft items and field values. The text scan does not read the board.
2. Run `node tools/scan-github-text.mjs` and fix every finding.
   A fix by edit also deletes the old revision from the edit history. A workflow run with a finding is deleted.

The same sitting holds the GitHub token row of [Key rotation](#key-rotation). The `SessionStart` hook exports the token once per session, so each running session restarts after the revoke.

The scan reads no release notes. release-please builds them from commit messages, which the scan reads.

## Switch

The owner switches the visibility in the browser: Settings, General, "Danger Zone", "Change visibility".
The deny globs of [harness.md](../../.claude/rules/harness.md#controls) block a visibility change by an agent.

From then on, the Actions history and logs are public and anyone can fork the repository.
Old pull request refs stay reachable, per #1.
Until the [Ruleset](#ruleset) exists, the pre-push hook and the deny globs guard `main`, as before the switch.

The same sitting turns on the features below. `{owner}` and `{repo}` are the `gh` placeholders.

| Feature | Command | Check |
|---|---|---|
| CodeQL default setup | `gh api -X PATCH repos/{owner}/{repo}/code-scanning/default-setup -f state=configured` | `gh api repos/{owner}/{repo}/code-scanning/default-setup` shows `configured` and the languages `javascript-typescript` and `actions` |
| Private vulnerability reporting | `gh api -X PUT repos/{owner}/{repo}/private-vulnerability-reporting` | The same path with `GET` returns `"enabled": true` |
| Approval of every fork PR workflow run | `gh api -X PUT repos/{owner}/{repo}/actions/permissions/fork-pr-contributor-approval -f approval_policy=all_external_contributors` | The same path with `GET` returns `all_external_contributors` |
| Public project board | `gh project edit <number> --owner @me --visibility PUBLIC` | `gh project view <number> --owner @me --format json --jq .public` prints `true` |

- `all_external_contributors` holds every workflow run of a fork PR until the owner approves it. The GitHub default lets a contributor run workflows after one merged contribution.
- A fork PR gets no repository secret. Dependabot PRs and the owner's PRs run as before.

## Ruleset

One branch ruleset protects `main`. It is created after the [Switch](#switch).

| Field | Value |
|---|---|
| Name | `main` |
| Target | branch `~DEFAULT_BRANCH` |
| Enforcement | `active` |
| Bypass actors | none |
| `deletion` | on |
| `non_fast_forward` | on |
| `pull_request` | `required_approving_review_count` 0 |
| `required_status_checks` | the required checks below, `strict_required_status_checks_policy` false |

- The required checks are the jobs of `.github/workflows/` that run on each PR on the day of #2. Each is pinned to GitHub Actions, integration id 15368. The CodeQL check of the default setup is not one of them.
  On 2026-12-10 the only one is `check` of `CI`. `checks` of `Pull request` runs only on an edit of the title, the body or the base branch. `build` of `preview-build` runs only with the `preview` label.
- A required check whose workflow a path filter skips stays pending and blocks the merge.
  So `e2e` of workflow `Gates` keeps its [path filter](quality-gates.md#path-filter) and is not a required check, per #2.
- No bypass actor means the owner's token is bound too. The owner keeps the right to edit the ruleset.
- No required review. The review and the judge of [land-branch](../../.claude/skills/flow/skills/land-branch/SKILL.md#review) stay the review gate.
- Branches need not be up to date before a merge. The [task flow Merge gate](task-flow.md) merges a branch without a conflict without updating it.
- No merge method rule. The repository settings allow squash merges only.

The owner creates it with `gh api -X POST repos/{owner}/{repo}/rulesets --input <file>`. The file is built from the table and stays outside git.
`gh api repos/{owner}/{repo}/rules/branches/main` then lists the four rule types.

After the ruleset holds, the #2 comment asks for a test that removes the deny globs for a push to `main` and the `--no-verify` check of the shell guard.
That is harness work with no stage milestone. #2 opens its issue.
The same issue moves the "Boundary after publication" rows of [harness.md](../../.claude/rules/harness.md#controls) to boundaries, after #2 and #3.

## Secret scanning

#3 turns on secret scanning and push protection with one call:

```sh
gh api -X PATCH repos/{owner}/{repo} -f 'security_and_analysis[secret_scanning][status]=enabled' -f 'security_and_analysis[secret_scanning_push_protection][status]=enabled'
```

- `gh api repos/{owner}/{repo} --jq .security_and_analysis` then shows both as `enabled`.
- The call runs whatever the state after the switch. It is idempotent.
- Secret scanning reads the full git history of all branches, and issue, PR and comment text. When the first scan runs is an [open check](#open-checks).
- Each alert of the first scan is triaged. A live credential is rotated as in [Key rotation](#key-rotation), and its alert is closed as `revoked`. Any other alert is closed as `false_positive` or `used_in_tests` with a comment.
- Push protection adds a server check to the gitleaks hooks. Neither replaces the other.

## Text scan removal

After the [Switch](#switch), `tools/scan-github-text.mjs` has no use.
#166 deletes it and `tools/scan-github-text.test.mjs`.
The allowlist entries of `.gitleaks.toml` stay, because the hooks still use them.

## Order of work

1. #442: this spec.
2. #4: [Key rotation](#key-rotation).
3. #174: [Last checks](#last-checks) and [Switch](#switch), after #4.
4. #2 [Ruleset](#ruleset) and #3 [Secret scanning](#secret-scanning), after the switch. These two have no order between them.
5. #166: [Text scan removal](#text-scan-removal), after #174.

## Exit checks

| Criterion | Check |
|---|---|
| Every issue of the milestone is closed | `gh issue list --milestone "Stage 12: Publish the repository" --state open` prints nothing |
| The repository is public | `gh repo view --json visibility --jq .visibility` prints `PUBLIC` |

## Open checks

Each fact below is unconfirmed. The issue that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| A ruleset with no bypass actor binds the owner's token | #2: `gh api repos/{owner}/{repo}/rulesets --jq '.[].current_user_can_bypass'` prints `never` | An owner question |
| A Dependabot PR passes every required check | #2: the first Dependabot PR after the ruleset | An owner question before that PR merges |
| CodeQL default setup picks `javascript-typescript` and `actions` by itself | #174: the check of the [Switch](#switch) table | The `PATCH` names both languages |
| Secret scanning scans the existing history and text when #3 enables it, not only on a later rescan | #3: the secret scanning alerts page shows a finished scan on the day of the call | An owner question |

## Sources

Read on 2026-11-30 and 2026-12-01.

- https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets (rulesets on public Free repositories, rule names, bypass list)
- https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules (check names, a skipped workflow blocks the merge)
- https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks (path filters and required checks)
- https://docs.github.com/en/rest/repos/rules (ruleset REST endpoints, `current_user_can_bypass` with `always`, `pull_requests_only`, `never` and `exempt`)
- https://firebase.google.com/docs/functions/config-env (a function reads a new secret value only after a redeploy)
- https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning (scan scope, history and issue text)
- https://docs.github.com/en/rest/repos/repos (private vulnerability reporting, `security_and_analysis`)
- https://docs.github.com/en/rest/code-scanning/code-scanning (default setup)
- https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-your-project/managing-visibility-of-your-projects (public project)
- https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility (consequences of the switch)
- https://docs.github.com/en/rest/actions/permissions (fork PR approval policy)
