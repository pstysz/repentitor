# Status

Update this file at the end of every stage (in the same PR). Newest notes on top.

## Stages
- [ ] 0. Setup (Paweł): GitHub repo ✅, Firebase project on Blaze with budget alert, Claude API key with spend limit, Node 20+, firebase-tools, JDK 11+
- [ ] 1. Monorepo skeleton, `packages/core` port + Vitest, basic CI
- [ ] 2. Firestore model, rules + emulator tests, seed import
- [ ] 3. React app: sign-in, views port, PWA
- [ ] 4. Cloud Functions: Claude proxy with limits, content API, reminders + FCM
- [ ] 5. CI/CD: PR previews, production deploy, e2e
- [ ] 6. Migration and cutover (export from the old DB is done in Cowork/claude.ai)

## Notes
- 2026-11-03: repo pushed (legacy app, seed L01–L10/H01–H08, sync prompts, docs). Legacy app and its scheduled Claude jobs still run in production. Next: finish stage 0, then plan stage 1.
