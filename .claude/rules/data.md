---
paths:
  - "firestore.rules"
  - "functions/**"
  - "tools/**"
---

- Content under `students/{uid}` is written by functions only, except reports.
- Reports under `students/{uid}/reports` are created by the learner and updated by functions.
- Profile, settings and progress under `users/{uid}` are written by their owner.
- Content and user data share one key, the account uid. Rules compare the path id with `request.auth.uid`.
- `usage`, `platform` and `auditLog` are written by functions only.
- Admin actions go only through functions that check the `admin` claim.
- Cover every rules change with emulator tests.
