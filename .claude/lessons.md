# Lessons

Corrections from the owner, one pattern per entry.

- Point the owner at a file with its full absolute path. A worktree file is not visible in the main checkout.
- Answer in the language the question was asked in.
- Present a problem or a decision with its context first. Name the part of the system it touches and what depends on it.
- While the owner has an open action, end every reply with it in full and copy-pasteable.
- A changed decision reaches every artifact, finished ones too: spec, plan, `AGENTS.md`, rules, ADRs and docs.
- A GitHub PR keeps every branch commit forever. Scrub private data from the branch history before the PR opens.
- A missing file is not a done removal. Check the item's trigger in its index first.
- Match security effort to the sensitivity of the data. Ask before adding friction for a minor threat.
- When vendor documents conflict, check the live account before acting.
- A review finding that touches a decision the owner took is a question for the owner, never a fix (2026-11-06).
- A question about options is not an instruction. Answer it with options, and never turn it into a constraint (2026-11-06).
- Update the branch from `origin/main` before the branch review and before opening the PR (2026-11-06).
- Name a PR by its issue number, never by its row in a spec table (2026-11-06).
- A required skill the session did not load still runs. Read its `SKILL.md` from the plugin cache and follow it (2026-11-16).
- Report figures at the expected scale of the owner, at most 100 learners. A 1,000-learner figure is only a labelled sensitivity check (2026-11-16).
- Name work by its GitHub issue and PR numbers only, never by internal step or task numbers (2026-11-16).
- A question to the owner is written for a reader who knows neither the code nor the architecture. It has an introduction to the change, the problem, what it affects, the size of each option, and the cost and gain of each option. It uses no rule syntax, flags or abbreviations, and no language mix (2026-11-17).
- A repository setting must work for any clone and any developer. A local hook is feedback, never the gate. The gate is CI (#89).
