---
paths:
  - "docs/**"
---

- Rationale and numbers live in one place: the ADR, or for a decision without an ADR, `docs/architecture.md` or `docs/migration.md`.
- ADR revision and supersession follow the Decision of ADR 0001.
- An ADR records a decision, its invariants and its bounds. Mechanism detail goes into the stage spec, where tests can prove it.
- A spec or ADR section that is a table or a list of facts may exceed the 150-word section cap.
- A changed decision reaches every file that states it, finished specs and ADRs too.
- Cost and load figures use the expected scale in [ADR 0008](../../docs/adr/0008-claude-api-cost-guards.md#capacity). A 1,000-learner figure is only a labelled sensitivity check.
