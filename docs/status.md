# Status

## Now
- Current stage: "Stage 0: Setup" is done, including the Google Cloud email budget alert.
- Milestone: https://github.com/pstysz/repentitor/milestone/2 ("Stage 1: Core logic")
- Google Cloud: Firebase project on Blaze, `(default)` Firestore database in `europe-west4`, Standard edition, free tier confirmed.
- Next step: the "Core logic" stage, after the issue #18 PR merges.
- ADR 0010 stays `Proposed` until the cookie inventory in stage "App MVP".
- Setup outcomes: see [Stage 0: Setup](architecture.md#stage-0-setup).

## Log
- 2026-11-04: the harness PR adds agent rules, templates, ADRs, a sanitized legacy app and a synthetic seed.
  Stages are tracked as GitHub milestones: https://github.com/pstysz/repentitor/milestones
- 2026-11-05: the architecture revision keeps ADRs only for hard-to-reverse decisions and folds the rest into `docs/architecture.md`.
  It adds a pipeline spike, moves Delivery after App MVP and replaces the dual run with a one-day cutover.
- 2026-11-05: the Setup checks for Doc access, sharing and the free tier passed.
  Stage 0 keeps only the budget alert. The other Setup items moved to the stages that first use them.
- 2026-11-05: the Google Cloud email budget alert exists. Stage 0 is done.
- 2026-11-05: the harness PR adds git and agent hooks, the `commit-changes` skill and the [glossary](glossary.md).
  `AGENTS.md` drops the rules that the skill, the hooks and the path-scoped rules hold.
  Project permissions prompt only for outward, destructive and guardrail actions. The "Core logic" scope gains the repository tooling practices.
- 2026-11-05: the `commit-msg` hook scans the whole message file. A scissors line no longer hides text.
  In a fresh worktree the hook runs commitlint from the main checkout.
  `.gitleaks.toml` holds every banned string. Its attribution rules match only tool-emitted trailers and credit lines.
  `pre-push` blocks only pushes to `main`. The `commit-changes` skill checks the `docs/status.md` change before a PR.
- 2026-11-05: ADR 0007 keeps the decision, invariants and bounds. Its mechanisms moved to the [draft Data spec](superpowers/specs/2026-11-05-data-stage-draft.md).
