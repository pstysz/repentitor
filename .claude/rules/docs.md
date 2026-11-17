---
paths:
  - "docs/**"
---

- Rationale lives in one place: the ADR, or for a decision without an ADR, `docs/architecture.md` or `docs/migration.md`.
- A current value lives in [parameters.md](../../docs/parameters.md). A number in an ADR is a dated snapshot.
- ADR revision and supersession follow the Decision of ADR 0001.
- An ADR records a decision, its invariants and its bounds. Mechanism detail goes into the stage spec, where tests can prove it.
- A stage spec lives where the [Stage rules](../../docs/roadmap.md#stage-rules) say, not in the default `superpowers` folder of a skill.
- A spec or ADR section that is a table or a list of facts may exceed the 150-word section cap.
- A changed decision reaches every file that states it, finished specs too.
- Cost and load figures use the learner counts of [Cost at scale](../../docs/parameters.md#cost-at-scale). A 1,000-learner figure is only a labelled sensitivity check.
