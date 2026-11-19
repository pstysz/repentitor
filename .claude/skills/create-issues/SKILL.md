---
name: create-issues
description: Use when a stage needs its issues, such as `/create-issues 4`. Drafts one issue per section of the stage spec with native blockers and creates them after the owner approves.
argument-hint: <stage number>
---

# Create stage issues

The input is a stage number. The session runs in the main checkout or any worktree. Creating issues needs no worktree.

## Steps

1. Find the heading `## Stage <N>: <name>` in `docs/roadmap.md`. The heading text after `## ` is the milestone title. The stage section links its stage spec.
2. Check that a milestone with that exact title exists: `gh api "repos/{owner}/{repo}/milestones?state=all&per_page=100" --jq '.[].title'`. A missing heading, spec link or milestone goes to the owner as it is. Never guess.
3. Read the spec, the stage section, `docs/glossary.md`, `.github/ISSUE_TEMPLATE/task.md` and `gh label list`. Read the milestone issues: `gh issue list --milestone "<m>" --state all --json number,title,body`. A section that an existing issue already covers gets no draft. The table reports that issue.
4. Draft one issue per section of the spec's "Order of work". A section that the spec splits further gets one issue per part.
5. The title is imperative, in sentence case and in English. It names the outcome.
6. Each draft takes its content from its spec section only. It never invents scope.
   - `context`: why the work is needed, with a link to the spec section.
   - `scope`: bullets that point to the spec lines.
   - `outOfScope`: what the neighbouring sections own.
   - `owns`: the paths or resources the section names.
   - `doneWhen`: checks. It holds "`npm run check` passes." when code changes, and the operator steps of the section when it has them.
   - `labels`: one repo label from the area of `owns`: `app`, `functions`, `rules`, `tools`, `core`, `docs`, `ci`, `harness` or `chore`.
7. Blockers follow "Order of work".
   - Each item of a step depends on every item of the previous step.
   - "X, then Y" inside a step makes Y depend on X.
   - Items of an unordered group each depend on the previous step and not on each other.
   - A later step depends on the whole group unless the spec names fewer, such as "after X and Y".
   - A dependency that a section states is added too: another section, or an open issue of another stage that the section names or links.
   - A cross-stage dependency is an integer issue number.
8. Add one cleanup issue per one-time artifact and one per spec line that asks for a cleanup issue. It goes in the milestone that triggers the removal, per `AGENTS.md`. It depends on the issue that produces the trigger. A cleanup issue of another milestone goes in that milestone's drafts file.
9. Write the drafts to `.superpowers/issues/<milestone-slug>.json`, such as `stage-4-app-mvp.json`. The folder is gitignored.

   ```json
   {
     "milestone": "Stage 4: App MVP",
     "issues": [
       {
         "key": "app-shell",
         "title": "Add the app shell",
         "labels": ["app"],
         "dependsOn": ["design", 193],
         "context": "Why, with the spec section link.",
         "scope": ["item"],
         "outOfScope": ["item"],
         "owns": ["`app/src/`"],
         "doneWhen": ["`npm run check` passes."]
       }
     ]
   }
   ```

   `dependsOn` holds draft keys or existing issue numbers. The script renders "Depends on" from it, so a draft holds no "Depends on" text.
10. Run `node tools/create-issues.mjs <file> --dry-run`. Fix every problem it prints. Repeat until it prints none.
11. Show the owner a table: key, title, labels, blocked by. Then list the open points: an order the spec leaves ambiguous, a spec status other than approved, the cross-stage dependencies and each draft that needed a judgment call. The approval question follows `ask-owner`. Never create an issue before approval.
12. After approval, run `node tools/create-issues.mjs <file>`. A second run skips each issue whose title already exists, so an interrupted run is repeated as it is.
13. Verify one created issue with `gh issue view <N> --json blockedBy`. Report each issue as "title (#N)".

## Rules

- Issue bodies hold no secrets or private links, per Rules in `AGENTS.md`.
- Issues are in English and hold no AI attribution.
- The drafts file is never committed.
