# 0018. Task flow runner, state and questions

## Status
Proposed

Date: 2026-11-30

## Context
The task flow of #373 runs issues from start to merge with up to `slotCap` Claude sessions at once. The owner wants each session to ask only for a problem it cannot solve, and to answer by a pick, also from a phone.

The 2026-11-27 design read worker state from Herdr terminal labels and closed a worker tab with `/exit`. #376 measured that `/exit` sent through `hc send` does not end Claude. The Herdr runtime `hc` and `herdr-app` are at version 0.1.x.

The flow is meant to be installed in other projects later. A Claude Code plugin carries skills, hooks and `bin/`, but no permission, sandbox or `autoMode` settings. Hooks run outside the sandbox. The sandbox blocks shell writes to `.claude/skills` and `.claude/hooks`.

Pick filled each free slot by one flat order of issues.

The [Task flow spec](../specs/task-flow.md#evidence) lists the measured facts with their dates.

## Options

### Runner

#### Option R1: Interactive tabs, Remote Control only in the orchestrator
- Cost: a terminal app per machine, and a runner adapter per terminal.
- Gain: the owner can read and type into every worker. A Remote Control question reaches the phone as a pick, measured on 2026-11-30. Workers run without Remote Control, so a worker turn end sends no push.
- Loss: a reboot ends the tabs. Resume is the flow's own work.

#### Option R2: Background sessions with `claude --bg`
- Cost: none beyond Claude Code.
- Gain: no terminal app. `claude agents --json` lists the sessions.
- Loss: no documented phone path for a question. Sessions stop on shutdown. Agent view is a research preview. [agent-view](https://code.claude.com/docs/en/agent-view.md)

#### Option R3: A Remote Control server with `--spawn worktree`
- Cost: one long-running server process.
- Gain: sessions in their own worktrees, reachable from the phone.
- Loss: no documented way for a script to start a session with a prompt or to list its sessions. [remote-control](https://code.claude.com/docs/en/remote-control.md)

### Session state

#### Option S1: `claude agents --json`
- Cost: a heartbeat hook and a session state adapter.
- Gain: one source for every interactive session, with a `waiting` status and `waitingFor`. It needs no terminal app.
- Loss: it has no stall state. A busy session with no progress looks healthy, so the flow adds a heartbeat.

#### Option S2: Terminal labels and status of Herdr
- Cost: none.
- Gain: already built into the 2026-11-27 design.
- Loss: it ties the state to one young terminal runtime. Status `done` blocked `hc send --if idle` in #376.

### Owner questions

#### Option Q1: A pick in the worker tab, recorded by a hook
- Cost: one PreToolUse hook, the `needs-owner` label and Remote Control in every worker.
- Gain: the owner answers by a pick on the phone. The question survives in the slot and as the `needs-owner` label.
- Loss: each worker turn end sends a phone push, measured on 2026-12-02. A waiting worker keeps its slot.

#### Option Q2: An issue comment that the owner answers
- Cost: a resume of the ended worker per answer.
- Gain: the worker can end and free its slot.
- Loss: the owner answers by free text, and the owner writes no approval comments.

#### Option Q3: The orchestrator relays every question
- Cost: a relay between two sessions. A hook denies AskUserQuestion in a worker. The worker stores its question and ends its turn, so no hook waits for an answer.
- Gain: one place for all questions. The owner still answers by a pick. Workers need no Remote Control.
- Loss: a relayed question blocks the channel session until the owner answers. The loop process keeps ticking. A question asked mid-turn sends no push, measured on 2026-12-03, so the orchestrator sends one push first.

### Tool layout

#### Option L1: CLI in a `flow` folder under `tools/`, skills and hooks in a `flow` folder under `.claude/skills/`, one plugin repository later
- Cost: two folders, two load checks in #396, and a test that keeps the hook and the CLI on one slot format.
- Gain: agents change the CLI with normal shell tools. Hook code stays where the sandbox blocks shell writes. A folder with `.claude-plugin/plugin.json` under `.claude/skills/` loads with no install. [loading](https://code.claude.com/docs/en/plugins/loading.md)
- Loss: extraction merges two folders instead of moving one.

#### Option L2: A plugin repository and a template now
- Cost: a second repository, a template and a bootstrap script now.
- Gain: other projects can use it at once.
- Loss: it freezes a flow that has not yet run one issue end to end.

#### Option L3: The whole tool in a `flow` folder under `.claude/skills/`
- Cost: one move of the flow scripts and two load checks in #396.
- Gain: one folder that loads with no install.
- Loss: the sandbox blocks shell writes there, so `git mv`, formatters and generators fail on the CLI code that changes most.

#### Option L4: The whole tool in a `flow` folder under `tools/`, loaded with `--plugin-dir`
- Cost: the runner adds `--plugin-dir` to every session.
- Gain: one folder with no write limits.
- Loss: a sandboxed command can rewrite a hook, and the hook then runs outside the sandbox. The sandbox protects `.claude/skills` against exactly this. [sandboxing](https://code.claude.com/docs/en/sandboxing.md#protected-paths)

### Pick order

#### Option P1: One flat order
- Cost: none beyond the order command.
- Gain: the order command decides every start.
- Loss: the issues of one parent can hold every slot. Other parents wait until its issues run out.

#### Option P2: One slot per group
- Cost: a parent read per issue and group state in the tick.
- Gain: up to `slotCap` parents progress at once.
- Loss: a slot stays free while fewer groups than slots have a ready issue.

#### Option P3: Groups with turns, a home slot each and borrowed slots
- Cost: a parent read per issue, group and turn state in the tick, and the `activeGroups` setting.
- Gain: up to `activeGroups` parents progress at once. No slot stays free while a turn group may take it. A turn group gets a slot within a bounded count of releases.
- Loss: a turn has no length cap, so a waiting group waits for whole groups to end. One exception exists: a turn group with no slot record whose ready issues are all skipped hands its turn to a waiting group with an unskipped issue. Without it, on 2026-12-14 one skipped turn group held a free slot empty for about 25 minutes while 33 groups printed `wait group` (#954). The cost is that the skipped group waits for a free turn again, in the order of the order command. Groups with an earlier first ready issue move ahead of it, so its wait has no fixed limit while such groups keep arriving. The order command no longer decides every start.

## Decision
Use R1, S1, Q3, L1 and P3.

R1 is the only runner with a measured phone answer. S1 removes the dependency on terminal labels and makes the runner replaceable. Q3 keeps the owner's answer a pick and keeps every open question visible on the issue. The orchestrator relays every worker question. Workers run without Remote Control, so only the orchestrator reaches the phone. L1 keeps hook code protected and the CLI easy to change, and extraction needs no rewrite. The owner chose L1 over L3 on 2026-11-30.

P3 spreads the slots over up to `activeGroups` parents and leaves no slot free that a turn group can use. `priority` and the queue still start before any group. The owner decided on groups on 2026-12-03. [Groups](../specs/task-flow.md#groups) holds the rules.

The [Task flow spec](../specs/task-flow.md) holds the mechanisms.

### Invariants
- A full cap starts nothing. A `waiting` worker counts toward the cap. A worker with a stored question counts toward it until `ownerWaitMinutes` pass.
- The question and the answer outlive the slot. A wait record keeps both.
- An answered worker takes a free slot before every other candidate.
- Worker state comes from Claude Code. Terminal state is advisory.
- A `waiting` worker never times out.
- An owner question is a pick. The owner writes no comment.
- Only the orchestrator closes a worker tab.
- No project constant appears in the code or skills of either flow folder.
- A hook lives under `.claude/`. It imports nothing from `tools/` and runs nothing from `tools/`.
- The flow never retries a call that the classifier blocked.
- At most `activeGroups` groups hold a turn. `activeGroups` never exceeds `slotCap`.
- No group borrows a slot while a turn group with a ready issue that Pick step 5 neither skips nor prints as `kept` holds no slot record.
- A group whose slot record stores an owner question borrows no slot.
- A queued or `priority` start comes before any group and counts for no group.
- A blocker in another group gives no group a turn or a slot.

### Bounds
- Until #380 merges, the owner picks every merge.
- A reboot ends every worker. The flow resumes them from slots, git and the PR.
- Who enforces the merge condition stays open until the priced question of #380.
- Slot bound: a turn group with a ready issue and no slot record starts an issue at the latest at the `activeGroups`-th release after that state begins. Turn groups without a slot record take slots longest wait first. At most `activeGroups` minus 1 of them wait longer than it, and a group that joins later ranks behind it. The count leaves out a release whose slot a queued or `priority` start takes.
- Turn bound: a waiting group gets a turn at the latest at the p-th turn end, where p is its place in the waiting order of the moment. A new group or a re-rank by the order command with an earlier first ready issue moves ahead of it and adds 1 to p. So the wait has no fixed limit while such groups keep arriving.
- Neither bound is a time. A turn has no length cap, and a `waiting` session never times out. The owner wait ends only at a tick. Neither bound covers `STOP`, a pause, a hold or a conflict skip of [Pick](../specs/task-flow.md#pick) step 5.
- Owner wait bound: a due slot record moves at the first tick after `ownerWaitMinutes`. The loop process ticks while the channel session asks the owner, so an open dialog does not hold the slot. Nothing is due under `STOP`, under an open block or with an unknown session state.

## Consequences
- Positive: the runner and the terminal can change without changing the flow.
- Positive: every open question shows as `needs-owner` on its issue.
- Negative: the flow keeps its own resume and watchdog code.
- Negative: R1 needs a terminal app. The `print` runner covers a project without one.

## Amendments

- 2026-12-03: The owner decided on 2026-12-02 and 2026-12-03 that the flow merges without the owner. Agent-side checks enforce the merge condition, per [Merge gate](../specs/task-flow.md#merge-gate). This settles both Bounds that wait for #380.
- 2026-12-03: The owner decided on groups on 2026-12-03, per #545. The ADR is still Proposed, so the Pick order options, P3, its invariants and its two bounds were added in place. The rules are in [Groups](../specs/task-flow.md#groups).
- 2026-12-17: #954 adds the handover of a skipped-only turn group to a waiting group. The ADR is still Proposed, so the Loss of P3 was revised in place.
- 2026-12-21: #1083 gives back the slot of a worker whose asked question waits longer than `ownerWaitMinutes`, per [Escalate](../specs/task-flow.md#escalate). The question and the answer stay in a wait record. The answered worker resumes its session first. The ADR is still Proposed, so the invariants and bounds were revised in place. #1085 moved the loop to a process. It ticks while the channel session asks the owner, so an open dialog does not hold the slot. A due slot record moves at the first tick after `ownerWaitMinutes`.
