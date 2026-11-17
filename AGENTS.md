# RepENtitor

## Project
What the project is and its status: [README.md](README.md).

## Docs
Read a file when the task touches its subject.
- GitHub milestones and issues: current progress. The session start prints the current stage and its open issues.
- `docs/architecture.md`: target architecture and decisions. It is the source of truth.
- `docs/roadmap.md`: the stages with their scope and exit criteria.
- `docs/legacy-app.md`: features and data model of the current app. It is the port target.
- `docs/migration.md`: cutover plan.
- `docs/glossary.md`: project terms and the synonyms to avoid. Read it before writing any doc.
- `docs/architecture.md#stack`: the only list of technologies. Read it before adding a dependency.

## Layout
- `packages/core`: pure logic and types (answer checking, SRS, stats)
- `app`: PWA
- `functions` (planned): Cloud Functions (Claude API proxy, reminders, admin actions)
- `firestore.rules`, `firestore.indexes.json`, `firebase.json` (planned)
- `seed/`: synthetic lesson JSON (schemaVersion 1) and a profile fixture. `tools/`: admin scripts. `sync/`: prompts of the Claude jobs.
- `app/index.html`: legacy artifact and reference only. Do not extend it. Its UI language is in [legacy-app.md](docs/legacy-app.md#notes). Its removal is in [Stage 10: Cutover](docs/roadmap.md#stage-10-cutover).
- `.claude/rules/`: path-scoped rules. They load only when matching files are touched. A rule links to the doc that holds the fact and never copies it.
- `.claude/`: Claude Code reads settings, rules and plugins from the main checkout. A branch change there applies after the merge.

## Rules
- Never commit secrets or private links. This covers Google Doc IDs (`<GOOGLE_DOC_ID>`), artifact URLs (`<ARTIFACT_URL>`), the app domain (`<APP_DOMAIN>`), API keys, service accounts and `.env*`.
- Write code, comments, docs, tests, fixtures, commits and PRs in English. Only UI locale catalogs hold other languages.
- Docs and comments describe the system factually. Use no promotional or author-referential language.
- Docs, commits and PRs: short sentences with one idea each, no em-dashes, no semicolons. A prose section of a doc has at most 150 words.
- Never add AI attribution anywhere: commits, PRs, issues, docs, code or comments.
- Work in stages from `docs/roadmap.md`. Each PR has its own branch and closes at least one issue. Plan first, then code.
- Every change passes lint, typecheck and tests. Show the evidence before calling work done.

## Main session
- Commits, PRs, reviewer briefs, plans and lessons follow the `commit-changes` skill in `.claude/skills/`.
- Never give implementation work to a fork subagent.
- Only the main session reads or writes the gitignored `private/` folder.
- Branches: `<type>/<issue>-<slug>`. Work happens in a worktree, because the main checkout stays on `main`. `finishing-a-development-branch` takes the PR option, then removes the worktree and the local branch.
- A one-time artifact gets a cleanup issue in the milestone that triggers its removal.
- A finding outside the stage's spec does not change the stage. It becomes an issue only when it is actionable and no document covers it.
