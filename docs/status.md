# Status

## Now
- Current stage: "Stage 0: Setup", with the architecture revision of issue #13.
- Milestone: https://github.com/pstysz/repentitor/milestone/1
- Google Cloud: Firebase project on Blaze, `(default)` Firestore database in `europe-west4`, Standard edition, free tier confirmed.
- Next step: run the Setup checks in issue #14, then start the "Core logic" stage.
- Waits on the owner: the Setup checks in issue #14. ADR 0010 stays `Proposed` until they finish.
- Setup checks: see [Stage 0: Setup](architecture.md#stage-0-setup).

## Log
- 2026-11-04: the harness PR adds agent rules, templates, ADRs, a sanitized legacy app and a synthetic seed.
  Stages are tracked as GitHub milestones: https://github.com/pstysz/repentitor/milestones
- 2026-11-05: the architecture revision keeps ADRs only for hard-to-reverse decisions and folds the rest into `docs/architecture.md`.
  It adds a pipeline spike, moves Delivery after App MVP and replaces the dual run with a one-day cutover.
