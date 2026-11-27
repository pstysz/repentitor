---
name: create-issues
description: Use when a stage needs its issues, such as `/create-issues 4`. Drafts one issue per section of the stage spec with native blockers and creates them after the owner approves.
argument-hint: <stage number>
---

# Create stage issues

The input is a stage number. The session runs in the main checkout or any worktree. Creating issues needs no worktree.

## Steps

1. Run `git fetch origin`. Read the roadmap, the spec, the glossary and the template from `origin/main` with `git show origin/main:<path>`. The script runs from the working tree.
2. Find the heading `## Stage <N>: <name>` in `docs/roadmap.md`. The heading text after `## ` is the milestone title. The stage section links its stage spec.
3. Check that a milestone with that exact title exists: `gh api "repos/{owner}/{repo}/milestones?state=all&per_page=100" --jq '.[].title'`. A missing heading, spec link or milestone goes to the owner as it is. Never guess.
4. Read the spec, the stage section, `docs/glossary.md`, `.github/ISSUE_TEMPLATE/task.md` and `gh label list`. Read the milestone issues: `gh issue list --milestone "<m>" --state all --json number,title,body`. Read the waiting issues of every milestone: `gh issue list --label waiting --state open --json number,title,body,milestone`. A section that an existing issue already covers gets no draft.
5. Draft one issue per section of the spec's "Order of work". A section that the spec splits further gets one issue per part.
6. The title is imperative, in sentence case and in English. It names the outcome.
7. Each draft takes its content from its spec section only. It never invents scope.
   - `context`: why the work is needed. It names the section as "the <Section> section of `docs/specs/<file>.md`", never as a URL.
   - `scope`: bullets that point to the spec lines.
   - `outOfScope`: what the neighbouring sections own.
   - `owns`: the files and resources the section changes. A folder the section names is listed as the files the section creates or extends in it. A file the section does not name gets the path the draft proposes, and that path is a judgment call of step 15. A folder stands alone only when the section creates it.
   - `doneWhen`: checks. It holds "`npm run check` passes." when code changes, and the operator steps of the section when it has them.
   - `labels`: one repo label per area the issue changes. An issue that changes no repository area gets `chore`. A draft that waits on work with no issue yet also gets `waiting`, per step 9.
   - Work that a section assigns to another section, such as "The X PR also adds Y", goes into the X draft.
   - A row of the spec's "Open checks" table goes to the issue of the section its Check column names. A row that names no section goes to the first section that uses the fact. That placement is a judgment call.
   - The "Exit checks" issue gets one `doneWhen` line per row of its table.
   - A placeholder such as `<APP_DOMAIN>` stays inside backticks.
8. `dependsOn` holds only the edges that "Order of work" states, plus issue numbers the spec names literally.
   - An item depends on its direct predecessor only. In "X, then Y", Y depends on X only.
   - The first item of a step, and each item of an unordered group, depends on the last item of the previous step.
   - The step after a group depends on every item of the group, unless the spec names fewer, such as "after X and Y".
   - An item without repository files, with operator steps only, gets an issue but is no link in the chain. The next item depends on the item before it. An item that needs the operator-only item is an open point.
   - An edge that other edges already imply is left out.
9. Every other dependency is an open point with a proposed edge, never a draft edge. This covers a cross-stage dependency from a link to another stage's spec, a section that needs a later section, a sibling a section needs without the order saying so, a two-way dependency with an open issue of another stage, and a blocker for an existing issue outside the drafts, such as an issue the spec says gets a comment. A dependency on another stage whose issues are all closed needs no edge. A dependency on work that has no issue yet gets no edge. Its draft gets the `waiting` label, and its `context` names that work.
10. A section that needs a later section to finish is a spec defect. It is an open point that proposes a fix in a separate docs PR. The drafts never reorder the spec.
11. A one-time artifact is something the spec says is removed or replaced later. It gets a cleanup issue. Something another stage takes over unchanged is not one-time. One cleanup issue also goes to each spec line that asks for one. It goes in the milestone that triggers the removal, per `AGENTS.md`, and depends on the issue that produces the trigger. A cleanup issue of another milestone goes in that milestone's drafts file.
12. Write the drafts to `.superpowers/issues/<milestone-slug>.json`, such as `stage-4-app-mvp.json`. The folder is gitignored. `dependsOn` holds draft keys or existing issue numbers. The script renders "Depends on" from it, so a draft holds no "Depends on" text.

    ```json
    {
      "milestone": "Stage 4: App MVP",
      "issues": [
        { "key": "app-shell", "title": "Add the app shell", "labels": ["app"], "dependsOn": ["design"],
          "context": "Why, naming the spec section.", "scope": ["item"], "outOfScope": ["item"],
          "owns": ["`app/src/main.tsx`"], "doneWhen": ["`npm run check` passes."] }
      ]
    }
    ```

13. Run `node tools/create-issues.mjs <file> --dry-run`. Fix every problem it prints. Repeat until it prints none.
14. The dry run writes the rendered bodies to `<file without .json>.preview.md`. Read it and check each body against the Rules below.
15. Show the owner a table: key, title, labels, blocked by. Under it, list "Existing, not drafted": the milestone issues that cover no section. Then list the open points: each proposed edge, with an edge on an existing issue as "#N blocked by <key>", each open issue with the `waiting` label whose body names work of this stage as a proposed edge, each spec defect, an order the spec leaves ambiguous, each edge whose later item neither calls nor extends what the earlier item builds as a proposed removal, a spec status other than approved and each draft that needed a judgment call. Give the path of the preview file. The approval question follows `ask-owner`. Never create an issue before approval.
16. Add each approved edge to `dependsOn`, remove each edge approved for removal from it and repeat steps 13 and 14.
17. After approval, run `node tools/create-issues.mjs <file>`. A second run skips each issue whose title already exists and adds its missing blocker links, so an interrupted run is repeated as it is.
18. Add each approved link on an existing issue with `gh issue edit <N> --add-blocked-by <M>`. An edge on an issue with the `waiting` label also removes the label: `gh issue edit <N> --add-blocked-by <M> --remove-label waiting`.
19. Verify one created issue with `gh issue view <N> --json blockedBy`. Report each issue as "title (#N)".

## Rules

- Issue bodies hold no secrets or private links, per Rules in `AGENTS.md`.
- Issues are in English and hold no AI attribution.
- The drafts file and the preview file are never committed.
