# Lessons

Corrections from the owner, one pattern per entry. Read at session start.

- Point the owner at a file with its full absolute path, including inside questions. A worktree
  file is not visible in the main checkout.
- Answer in the language the question was asked in.
- Present a problem or a decision for a reader who knows neither the architecture nor the code.
  Start with the context: the part of the system it touches and what it connects to. Then what
  depends on it and what each option changes. Only then the technical detail. A narrow technical
  slice without its surroundings does not let anyone decide.
- The owner may have an open action, such as a command to run, a file to read or a decision.
  While it is open, end every reply with it in full and copy-pasteable. Never point back with
  "see above".
- Before proposing who creates, owns or edits data, confirm the product model with the owner.
  Ask who the users are, who runs the instance and who pays. A spec default is not the owner's
  intent.
- A change of product model reaches every artifact, finished ones too: spec, plan, `AGENTS.md`,
  rules, ADRs and docs. Never limit it to the tasks still ahead.
- The product is named RepENtitor. A name, term or fact carried over from legacy material is not
  confirmed by the owner. Check it before it goes into a new document.
- A design for a running service covers operations before the owner asks. That means logs,
  telemetry, alerts, health views and who gets told when something breaks.
- Everything outside chat replies is English: code, comments, docs, tests, fixtures, commits and PR
  text. Only UI locale catalogs hold other languages, plus the legacy `app/index.html` until Cutover.
- A GitHub PR keeps every branch commit forever, even after a squash merge. Scrub private data
  from the branch history before the PR opens, not only from the final tree.
- A missing file is not a done removal. Before acting on a removal, check the item's trigger in
  its index and look for the file.
- Match security effort to the sensitivity of the data. Ask before adding friction or mechanism
  for a threat the owner may not consider worth it.
- Confirm who the users are and where they live before a choice that depends on it. A region and
  a latency budget are such choices.
- When vendor documents conflict, check the live account before acting. The Firestore free tier
  goes to the first database in a project, which only the `freeTier` field showed.
- An ADR records a decision, its invariants and its bounds. Mechanism detail goes into the stage
  spec, where tests can prove it.
