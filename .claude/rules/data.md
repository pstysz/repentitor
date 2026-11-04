---
paths:
  - "firestore.rules"
  - "functions/**"
  - "tools/**"
---

- Content under `students/{studentId}` is written by functions only, except reports.
- Reports under `students/{studentId}/reports` are created by the learner and updated by functions.
- Profile, settings and progress under `users/{uid}` are written by their owner.
- The `studentId` field of `users/{uid}` is written by functions only.
- `usage`, `platform` and `auditLog` are written by functions only.
- Admin actions go only through functions that check the `admin` claim.
- Cover every rules change with emulator tests.
