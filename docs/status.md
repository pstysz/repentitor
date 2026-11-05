# Status

## Now
- Current stage: "Stage 0: Setup" until the Google Cloud budget alert exists, then "Core logic".
- Milestone: https://github.com/pstysz/repentitor/milestone/1
- Google Cloud: Firebase project on Blaze, `(default)` Firestore database in `europe-west4`, Standard edition, free tier confirmed.
- Next step: the owner creates the email budget alert, the last Stage 0 step. Then the "Core logic" stage starts.
- ADR 0010 stays `Proposed` until the cookie inventory in stage "App MVP".
- Setup outcomes: see [Stage 0: Setup](architecture.md#stage-0-setup).

## Log
- 2026-11-04: the harness PR adds agent rules, templates, ADRs, a sanitized legacy app and a synthetic seed.
  Stages are tracked as GitHub milestones: https://github.com/pstysz/repentitor/milestones
- 2026-11-05: the architecture revision keeps ADRs only for hard-to-reverse decisions and folds the rest into `docs/architecture.md`.
  It adds a pipeline spike, moves Delivery after App MVP and replaces the dual run with a one-day cutover.
- 2026-11-05: the Setup checks for Doc access, sharing and the free tier passed.
  Stage 0 keeps only the budget alert. The other Setup items moved to the stages that first use them.
