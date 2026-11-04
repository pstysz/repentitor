---
paths:
  - "firestore.rules"
  - "functions/**"
  - "tools/**"
---

- Store content under `students/{studentId}`.
- Store progress under `users/{uid}`.
- Deny client writes to content.
- Cover every rules change with emulator tests.
