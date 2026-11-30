# 0018. Task flow runner, state and questions

## Status
Proposed

Date: 2026-11-30

## Context
The task flow of #373 runs issues from start to merge with up to `slotCap` Claude sessions at once. The owner wants each session to ask only for a problem it cannot solve, and to answer by a pick, also from a phone.

The 2026-11-27 design read worker state from Herdr terminal labels and closed a worker tab with `/exit`. #376 measured that `/exit` sent through `hc send` does not end Claude. The Herdr runtime `hc` and `herdr-app` are at version 0.1.x.

The flow is meant to be installed in other projects later. A Claude Code plugin carries skills, hooks and `bin/`, but no permission, sandbox or `autoMode` settings.

The [Task flow spec](../specs/task-flow.md#evidence) lists the measured facts with their dates.

## Options

### Runner

#### Option R1: Interactive tabs with Remote Control
- Cost: a terminal app per machine, and a runner adapter per terminal.
- Gain: the owner can read and type into every worker. A question reaches the phone as a pick, measured on 2026-11-30.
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
- Cost: one PreToolUse hook and the `needs-owner` label.
- Gain: the owner answers by a pick on the phone. The question survives in the slot and as the `needs-owner` label.
- Loss: a waiting worker keeps its slot.

#### Option Q2: An issue comment that the owner answers
- Cost: a resume of the ended worker per answer.
- Gain: the worker can end and free its slot.
- Loss: the owner answers by free text, and the owner writes no approval comments.

#### Option Q3: The orchestrator relays every question
- Cost: a relay between two sessions.
- Gain: one place for all questions.
- Loss: a hook would have to wait for an answer from another session. Hooks have timeouts.

### Tool layout

#### Option L1: One folder in plugin layout now, a plugin repository later
- Cost: one move of the flow scripts and two load checks in #396.
- Gain: a folder with `.claude-plugin/plugin.json` under `.claude/skills/` loads with no install. Extraction later moves a folder. [loading](https://code.claude.com/docs/en/plugins/loading.md)
- Loss: two load facts need a measurement before code rests on them.

#### Option L2: A plugin repository and a template now
- Cost: a second repository, a template and a bootstrap script now.
- Gain: other projects can use it at once.
- Loss: it freezes a flow that has not yet run one issue end to end.

#### Option L3: Keep scripts in `tools/`
- Cost: none.
- Gain: no move.
- Loss: project and generic code stay mixed, and extraction becomes a rewrite.

## Decision
Use R1, S1, Q1 and L1.

R1 is the only runner with a measured phone answer. S1 removes the dependency on terminal labels and makes the runner replaceable. Q1 keeps the owner's answer a pick and keeps every open question visible on the issue. L1 keeps extraction a move, not a rewrite.

The [Task flow spec](../specs/task-flow.md) holds the mechanisms.

### Invariants
- A full cap starts nothing. A waiting worker counts toward the cap.
- Worker state comes from Claude Code. Terminal state is advisory.
- A `waiting` worker never times out.
- An owner question is a pick. The owner writes no comment.
- Only the orchestrator closes a worker tab.
- No project constant appears in the flow folder's code or skills.
- The flow never retries a call that the classifier blocked.

### Bounds
- Until #380 merges, the owner picks every merge.
- A reboot ends every worker. The flow resumes them from slots, git and the PR.
- Who enforces the merge condition stays open until the priced question of #380.

## Consequences
- Positive: the runner and the terminal can change without changing the flow.
- Positive: every open question shows as `needs-owner` on its issue.
- Negative: the flow keeps its own resume and watchdog code.
- Negative: R1 needs a terminal app. The `print` runner covers a project without one.
