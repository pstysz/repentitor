# Product

This page holds the learners, the problem, the measures and the scope of each release.
The releases and their stages are defined in [Releases](roadmap.md#releases).

## Learners

- Release A: the operator only. The operator trains as a learner on the operator's own account, as [Roles](architecture.md#roles) sets out.
  Registration stays closed to anyone else.
- Release B: anyone at or above the [minimum age](parameters.md#project-limits) who takes English lessons with a tutor.
  The tutor keeps the notes in one Doc with `# Lesson N` and `# HOMEWORK N` headings, per [Lesson sources](architecture.md#lesson-sources).
  Explanations use the learner's native language, per [Content languages](architecture.md#content-languages).
  The UI is in `en` and `pl`, per the [App MVP stage](roadmap.md#stage-4-app-mvp).

## Problem

A tutor's notes pile up in a Doc lesson after lesson.
Reviewing them by hand is slow and uneven.
Generic vocabulary apps do not use the learner's own lesson content.
The [legacy app](legacy-app.md) turns the notes into practice for one learner.
It runs as a single-file claude.ai artifact.
Scheduled Claude jobs edit its data directly.
So it cannot serve other learners.

## Measures

| Id | Measure | Release | Measured by |
|---|---|---|---|
| M1 | The cutover verification reports zero differing entries. | A | The verify mode that issue #72 adds to [Cutover](migration.md#cutover). |
| M2 | For 30 days after the cutover, the operator trains only in the new app. The legacy jobs stay disabled. | A | The operator's day log in the new app and the disabled legacy jobs. |
| M3 | Every section added to the Doc in 4 weeks in a row reaches the app as a lesson after the next scheduled sync check. No operator action is needed. | A | The sync run logs of the [Automation stage](roadmap.md#stage-8-automation). The check interval is the sync check schedule of [Project limits](parameters.md#project-limits). |
| M4 | Half of new learners finish a first session on their sign-up day. | B | The onboarding funnel and the session counters of the telemetry of the [App MVP stage](roadmap.md#stage-4-app-mvp). |
| M5 | The monthly Google Cloud and model bill stays within the budgets of [Project limits](parameters.md#project-limits). From Release B on, the service never enters `hardStop`. | A and B | The budget alert of the [Setup stage](roadmap.md#stage-0-setup) and the Anthropic console. From Release B on, the budget handler of [ADR 0008](adr/0008-claude-api-cost-guards.md). |

## Scope

### Release A

In scope:
- The port of the legacy features, in the stages the [parity table](legacy-app.md#parity) names.
- The lesson pipeline from a Doc to lessons, in stages [2](roadmap.md#stage-2-pipeline-spike) and [14](roadmap.md#stage-14-lesson-pipeline).
- The Claude features within the cost guards, in stage [7](roadmap.md#stage-7-claude-integration).
- Sync without the operator, in stage [8](roadmap.md#stage-8-automation).
- Delivery and quality gates, in stages [5](roadmap.md#stage-5-delivery) and [13](roadmap.md#stage-13-quality-gates).
- The cutover of the operator's legacy data, in stage [10](roadmap.md#stage-10-cutover).

Out of scope:
- Other learners and open registration.
- The admin panel.
- The privacy policy and the terms.
- The exclusions of [Every release](#every-release).

### Release B

In scope:
- Open registration with the protections of [ADR 0006](adr/0006-auth-open-signup-and-admin.md) and [ADR 0008](adr/0008-claude-api-cost-guards.md).
- The admin panel, in stage [9](roadmap.md#stage-9-platform).
- The public launch, in stage [11](roadmap.md#stage-11-public-launch).

Out of scope:
- The exclusions of [Every release](#every-release).

### Every release

Out of scope:
- The [Non-goals](architecture.md#non-goals).
- Sources other than a Doc. Only the Google Docs adapter ships first, per [Lesson sources](architecture.md#lesson-sources).
- More than one source per account.
