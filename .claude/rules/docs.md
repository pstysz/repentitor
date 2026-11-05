---
paths:
  - "docs/**"
---

- Rationale and numbers live in one place: the ADR, or for a decision without an ADR, `docs/architecture.md` or `docs/migration.md`.
- Until the first application code merges in stage "Core logic", an ADR may be revised in place, removed or renumbered. After that, never edit an accepted ADR's body.
- A superseding ADR may change only the old ADR's status line.
- An ADR records a decision, its invariants and its bounds. Mechanism detail goes into the stage spec, where tests can prove it.
- A spec or ADR section that is a table or a list of facts may exceed the 150-word section cap.
