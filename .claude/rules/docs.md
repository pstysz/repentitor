---
paths:
  - "docs/**"
---

- Rationale and numbers live in one place: the ADR, or for a decision without an ADR, `docs/architecture.md` or `docs/migration.md`.
- Until the first application code merges in stage "Core logic", an ADR may be revised in place, removed or renumbered. After that, never edit an accepted ADR's body.
- A superseding ADR may change only the old ADR's status line.
