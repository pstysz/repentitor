---
paths:
  - "firestore.rules"
  - "functions/**"
  - "tools/**"
---

- `users/{uid}` holds account settings only, written by its owner.
- Learning data lives under `students/{uid}`. The profile, progress, `words`, `hard`, `days` and `meta` are written by the owner.
- `sources` and `lessons` under `students/{uid}` are written by functions only.
- Reports under `students/{uid}/reports` are created by the learner and updated by functions.
- Content and user data share one key, the account uid. Rules compare the path id with `request.auth.uid`.
- `usage`, `platform` and `auditLog` are written by functions only.
- Admin actions go only through functions that check the `admin` claim.
- Cover every rules change with emulator tests.
