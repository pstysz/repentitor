# Spec: Task flow

Status: Approved by the owner on 2026-11-30. It holds the mechanisms of the task flow of [#373](https://github.com/pstysz/repentitor/issues/373).

[ADR 0018](../adr/0018-task-flow-runner-state-and-questions.md) holds the decisions, the invariants and the bounds.
The sub-issues of #373 hold the scope of each part.
This file holds the mechanisms and the tests that prove them.
The task flow is harness work and has no stage milestone, per [Stage rules](../roadmap.md#stage-rules).

## Intent

Agents pick issues, work them and close them alone.
They ask the owner only for a problem they cannot solve.
A stage planning session also asks for the approval of its draft.
The owner answers by a pick, also from a phone.

The tool is built as self-contained generic code, so other projects can install it later without a rewrite.

Terms used in this file:

| Term | Meaning |
|---|---|
| Orchestrator | the loop process and the channel session. Together they pick work, start workers, watch them and reach the owner |
| Loop process | the Node process of `flow loop`. It runs the tick and `watch` and acts on every line that needs no owner, per [Loop process](#loop-process) |
| Channel session | the one Claude session named `flow-orchestrator`, started with Remote Control. It relays the owner lines of the loop process |
| Worker | a Claude session that works one issue in its own worktree |
| Slot | one of `slotCap` places for a live worker, numbered from 1 to `slotCap` |
| Slot record | the record of one claimed issue under the flow state: issue, branch, slot number, group, `sessionId`, `phase`, `passed`, heartbeat, `turns`, stored question |
| Wait record | the slot record of a worker that gave its slot back while it waits on the owner, plus `releasedAt` and later the owner answer. It lives in `waits/<issue>.json` in the state home, per [Escalate](#escalate) |
| State home | the folder `flow/<real path of the git common dir>` under `XDG_STATE_HOME`, default `~/.local/state`. It holds the wait records, the outbox and the gate passes, per [Tool layout](#tool-layout) |
| Group | the direct parent issue of an issue, named by its title. An issue without a parent is a group of one |
| Turn | the right of a group to start its issues, per [Groups](#groups). It is neither the turn end of a session, nor the `turns` count, nor the place a held-back candidate keeps in step 5 |
| Home slot | the first slot of a group with a turn. Each further slot of the group is borrowed |
| `phase` | the last finished step of a worker, a slot record field. It is never a synonym of a stage |
| Wake | one run of the loop process after an event |

## Evidence

Measured on this machine with Claude Code 2.1.332:

| Date | Fact | Where recorded |
|---|---|---|
| 2026-11-27 | `hc send <terminal> /exit` arrives as a chat message and does not end Claude. `hc send --if idle` refused a terminal whose status was `done` | #376 |
| 2026-11-27 | `herdr-app do terminal.kill` of a worker terminal, `tab.new`, `gh pr create` and a skill-step `gh pr merge --match-head-commit` were accepted unattended by the auto mode classifier | #376 |
| 2026-11-30 | While its question waited, `claude agents --json` listed the session with `status` `waiting` and `waitingFor: "input needed"` | #373 |
| 2026-11-30 | `hc --version` printed `hc 0.1.22`. `herdr-app --version` printed `herdr-app 0.1.18` | this file |
| 2026-11-30 | A tab started with `claude --remote-control <name>` showed its AskUserQuestion on the owner's phone as a pick. The answer reached the tab. With phone notifications on, the push arrived at once | #373 |
| 2026-11-30 | `gh api repos/pstysz/repentitor/rulesets` returned 403: "Upgrade to GitHub Pro or make this repository public to enable this feature." Auto-merge is off | #380 |
| 2026-12-02 | A command run through the Monitor tool ran inside the sandbox and saw 0 sessions in `claude agents --json`. The same command as a background Bash with the sandbox off saw all 9 | #381 |
| 2026-12-02 | `claude auth status --json` printed `loginExpiresAt` as an ISO time | #381 |
| 2026-12-02 | The probe tab p512-quiet2 got a phone push at its turn end with `agentPushNotifEnabled`, `inputNeededNotifEnabled` and `preferredNotifChannel` off for the session. Only Remote Control was still on | #512 |
| 2026-12-02 | The orchestrator transcript ended each wake with a decision text, such as "#423 is merged, #450 started". The owner got these as "started task X" pushes | #512 |
| 2026-12-03 | Worker transcripts held no PushNotification call. A worker ended a turn each time it waited for a background agent | #512 |
| 2026-12-03 | A session started by the herdr runner with `--settings '{"remoteControlAtStartup":false}'` was not connected via Remote Control, with `remoteControlAtStartup: true` in the user settings. A SendMessage result to it lacked "also connected via Remote Control". The result for a worker started with `--remote-control` held it. The probe session woke from idle on a SendMessage and replied | #512 |
| 2026-12-03 | A SendMessage reaches a worker as a peer message without owner authority. It cannot carry an owner answer to a question about a production delete or weaker security. Typed terminal input through the runner `send` arrives as the user's own input | #512 |
| 2026-12-03 | An AskUserQuestion asked mid-turn by a session with Remote Control sent no phone push. A push came only at a turn end | #512 |
| 2026-12-03 | PushNotification pushed to the phone through Remote Control. It sent nothing with the reason "this terminal is active" while the session's terminal was active | #512 |
| 2026-12-03 | On a private socket of tmux 3.8, `tmux new-window -d -P -F '#{pane_id}'` printed the pane id `%1`. `send-keys -t %1 -l` and then `send-keys -t %1 Enter` delivered a quoted line. `kill-window -t %1` exited 0 and removed the window. `display-message -p -t %99 '#{pane_pid}'` for a missing pane printed an empty line and exited 0 | this file |
| 2026-12-06 | `gh issue view --json authorAssociation` exited 1 with `Unknown JSON field`. `gh api --paginate "repos/{owner}/{repo}/issues?state=open&per_page=100" --jq` printed one line per open issue with its `author_association`, such as `OWNER`. A comment of `gh issue view --json comments` carries `authorAssociation` | #626 |
| 2026-12-06 | With Claude Code 2.1.337, `claude -p --plugin-dir <worktree>/.claude/skills/flow --permission-mode auto --permission-prompts none --output-format stream-json --verbose "/flow"` ran once with the main checkout as cwd and once with a worktree. In both, the bare `/flow` loaded the plugin skill `flow` of the branch plugin that `--plugin-dir` loaded. The transcript recorded the command as `/flow:flow` with the branch skill folder as its base directory. The result printed the status lines and the request list. The stream held no Skill tool call | #598 |
| 2026-12-06 | With Claude Code 2.1.337, a background Bash (`run_in_background`) of a worker main session in a terminal ran `sleep 660` between two `date` lines. It printed `2026-12-06T12:03:59Z`, then `2026-12-06T12:14:59Z`, then `slept`, and exited 0 | #598 |
| 2026-12-07 | `gh repo view pstysz/repentitor --json visibility` printed `PRIVATE`. Six workflows run `npm ci` | #676 |
| 2026-12-07 | With Claude Code 2.1.337, `claude plugin list --json` printed `installPath`, `scope` and `enabled` per install. `installed_plugins.json` held records of one plugin installed with `--scope project` for the main checkout and for 7 worktree paths. A cached plugin kept the mode `-rwxr-xr-x` and the `#!/usr/bin/env node` line of its `bin/` file | #676 |
| 2026-12-07 | `autoMode` is set only in the user settings of this machine | #676 |
| 2026-12-07 | `gh issue list --search "created:><time> no:milestone"` accepted a time in the UTC `Z` form. `gh pr list --json files` listed 100 files of a PR whose commit changed 125. `git grep -F -w` of a name that only a Markdown file holds exited 0 for the tree and 1 with `:(exclude)*.md` | #685 |
| 2026-12-08 | `herdr-app do tab.new` replied with `space`, `tab` and `terminal`. `hc get <terminal> --json` held the label `herdr.tab` with the tab id. `herdr-app do tab.rename --id <tab> --name <name>` replied `{"ok": true}`, and `herdr-app ls` showed the new name | #760 |
| 2026-12-22 | `gh api "users/repentitor-reports[bot]"` printed login `repentitor-reports[bot]`, id `372216328` and type `Bot`. `gh api --paginate "repos/pstysz/repentitor/issues?state=open&per_page=100" --jq` printed `.user.id` and `.user.type` per open item. The `author_association` of a bot item differs per bot: `CONTRIBUTOR` for the release bot and `NONE` for dependabot | #1118 |

From documentation, checked on 2026-11-30:

- `claude agents --json` lists every live session with `cwd`, with `sessionId` and `name` when set, and with a `status` of `busy`, `waiting` or `idle`. [agent-view](https://code.claude.com/docs/en/agent-view.md)
- A background session started with `claude --bg` stops when the machine shuts down. Its questions are answered through `claude attach` or agent view. No phone path is documented. [agent-view](https://code.claude.com/docs/en/agent-view.md)
- A Remote Control session pushes permission prompts and questions to the phone. [remote-control](https://code.claude.com/docs/en/remote-control.md#mobile-push-notifications)
- A PreToolUse hook with the matcher `AskUserQuestion` runs before the dialog opens. [hooks](https://code.claude.com/docs/en/hooks.md#matcher-patterns)
- A plugin carries skills, agents, hooks and `bin/`. It carries no permissions, sandbox or `autoMode` settings. [components](https://code.claude.com/docs/en/plugins/components.md), [manifest](https://code.claude.com/docs/en/plugins/manifest-reference.md#standard-layout)
- Hooks run outside the sandbox. The sandbox blocks shell writes to `.claude/skills` and `.claude/hooks`. [sandboxing](https://code.claude.com/docs/en/sandboxing.md#protected-paths)
- A folder with `.claude-plugin/plugin.json` under `.claude/skills/` loads as a plugin with no install. [loading](https://code.claude.com/docs/en/plugins/loading.md#plugins-shared-through-a-repository)
- A plugin agent ignores its `hooks` and `permissionMode` fields. [sub-agents](https://code.claude.com/docs/en/sub-agents.md#supported-frontmatter-fields)
- `/loop` lives only inside its session and does not catch up on missed wakes. [scheduled-tasks](https://code.claude.com/docs/en/scheduled-tasks.md)
- Symphony restarts a worker after a stall timeout and caps its retry backoff. [SPEC.md](https://raw.githubusercontent.com/openai/symphony/main/SPEC.md)
- A hook input carries `agent_id` and `agent_type` when the hook fires inside a subagent. [hooks](https://code.claude.com/docs/en/hooks), Common input fields, checked on 2026-12-03.
- An explicit tool to flag a human cut test cheating for GPT-5 from 54% to 9% in ImpossibleBench. The effect for Claude Opus 4.1 was smaller. [arXiv 2510.20270](https://arxiv.org/abs/2510.20270)
- A plugin's `bin/` is on the PATH of the Bash tool while the plugin is enabled. [manifest-reference](https://code.claude.com/docs/en/plugins/manifest-reference.md#standard-layout), checked on 2026-12-07.
- `CLAUDE_PLUGIN_ROOT` is absent from the environment of a Bash tool command. Claude Code substitutes `${CLAUDE_PLUGIN_ROOT}` in skill and agent text when it loads the text. [manifest-reference](https://code.claude.com/docs/en/plugins/manifest-reference.md#environment-variables), checked on 2026-12-07.
- An installed marketplace plugin beats a skills-directory plugin of the same name, which then does not load. [loading](https://code.claude.com/docs/en/plugins/loading.md#name-conflicts), checked on 2026-12-07.
- A plugin that project settings enable loads only after an install on the machine. [loading](https://code.claude.com/docs/en/plugins/loading.md#enabled-in-project-settings-but-not-installed), checked on 2026-12-07.
- An update keeps the previous version folder for 14 days, so a running session keeps working. [loading](https://code.claude.com/docs/en/plugins/loading.md#cleanup-of-previous-versions), checked on 2026-12-07.
- Claude Code reads `autoMode` only from the user and managed settings. [settings](https://code.claude.com/docs/en/settings-reference.md#automode), checked on 2026-12-07.
- A Copier task runs after a copy or an update and needs `--trust`. `copier update` reads the answers file, which exists only when the template carries it. [Copier](https://copier.readthedocs.io/en/stable/configuring/), checked on 2026-12-07.
- `_copier_conf.vcs_ref_hash` holds the commit hash of the template. [Copier](https://copier.readthedocs.io/en/stable/creating/), checked on 2026-12-07.

## Order of work

Each issue ships in its own PR, in this order. [Cutover](#cutover) names the issues whose PR landed in the plugin repository.

1. [#395](https://github.com/pstysz/repentitor/issues/395): this spec and ADR 0018.
2. [#396](https://github.com/pstysz/repentitor/issues/396): Tool layout. It also waits for #323.
3. [#377](https://github.com/pstysz/repentitor/issues/377) Stop and resume, and [#379](https://github.com/pstysz/repentitor/issues/379) Cost guard. These two have no order between them.
4. [#397](https://github.com/pstysz/repentitor/issues/397): Escalate.
5. [#381](https://github.com/pstysz/repentitor/issues/381): Pick, Close and Watch.
6. [#378](https://github.com/pstysz/repentitor/issues/378): the gate part of Merge gate.
7. [#380](https://github.com/pstysz/repentitor/issues/380): Work and the merge part of Merge gate.
8. Extraction to a plugin repository, per [Cutover](#cutover): [#677](https://github.com/pstysz/repentitor/issues/677), [#726](https://github.com/pstysz/repentitor/issues/726), [#727](https://github.com/pstysz/repentitor/issues/727) and [#728](https://github.com/pstysz/repentitor/issues/728) landed. [#762](https://github.com/pstysz/repentitor/issues/762) removes the pin. [#763](https://github.com/pstysz/repentitor/issues/763) ported the plugin-only changes. Then [#383](https://github.com/pstysz/repentitor/issues/383) publishes the mirror.

## Pick

- The cap is `slotCap` of the effective config, per [Config](#config). Its default is 5 on 2026-11-30. The project file of this repository sets 3, as the owner chose on 2026-12-03.
- Every live worker counts, a `waiting` one too. A worker with a stored question counts until the tick moves its slot record to a wait record, per [Escalate](#escalate). A wait record holds no slot.
- With a full cap nothing starts.
- The orchestrator and the owner's own sessions are outside the cap.
- Subagents do not count.
- The orchestrator starts with an auto-compact window of `orchestratorWindow` tokens, default 150000, chosen by the owner on 2026-12-02.

The loop process wakes on events, per [Loop process](#loop-process). `flow watch` calls no model and runs with the sandbox off, as the owner chose on 2026-12-03, because the Monitor tool runs inside the sandbox and sees no other session, per [Evidence](#evidence). On these facts it prints one event line, then runs the tick, per [Watch](#watch):

- a slot is released
- a worker turns `waiting` while `STOP` exists, its finish is not yet pushed and no slot session is `busy`
- a worker stores a question that the orchestrator has not asked yet
- a heartbeat is older than `stallMinutes`
- a worker session disappears
- `STOP` is written or removed
- a pause is written, changed or removed. It prints `pause written`, `pause changed` or `pause removed`
- a hold is written, changed or removed. It prints `hold written`, `hold changed` or `hold removed`
- `QUEUE` is written, changed or removed. It prints `queue written`, `queue changed` or `queue removed`. An entry that the tick removes wakes nothing
- the Claude login expires within `loginWarnHours`, default 24 on 2026-12-02
- `idleWakeMinutes` passed, default 8 on 2026-12-03. One `watch` returned after 561 s and one tick took 14 s. The idle wake plus one tick stays below the Bash timeout of 10 minutes, because a timeout moves the command to the background
- the session state is unknown. It then prints `unknown` and exits 1

`flow tick` runs at the start of the loop process and after a `watch` that exited other than 0, `flow watch` on every other wake. The tick is deterministic and keeps one pick key between wakes, per step 5:

1. Read open issues through the tracker adapter.
2. Order them: the entries of `QUEUE` in file order, then the `priority` label, then the order command of the config. In this repository that is `tools/next-issues.mjs`. Its order is harness issues, then stage issues, then backlog issues. Within each kind the order command keeps its order. Among the issues of the order command output, a home slot of any kind comes before a borrowed slot, per [Groups](#groups).
   - `QUEUE` lives under the flow state next to `STOP`. It holds an ordered list of issue numbers and the time `at` of its last change. `flow queue add <issue> [--first]` appends an issue or moves it to the front. `flow queue rm <issue>` removes it. `flow status` prints `queue #<a> #<b>` while the queue holds entries. Each call logs `queue-add` or `queue-rm`. The file goes with its last entry.
   - A queued issue prints `candidate <N> queued [<labels>] <title>`.
3. Skip blocked, parked, question-labelled and claimed issues. Start the Exit checks issue of a stage only when the milestones of its dependencies are closed, per [Releases](../roadmap.md#releases). A backlog issue is an open issue with no milestone and no `harness` label. Skip an issue whose issue author is no collaborator: its `author_association` is not `OWNER` or `COLLABORATOR`. A missing role fails. One exception passes: an issue whose issue author has the GitHub account id `trustedBotId` and the type `Bot`. The match never uses the login or the `author_association`. Without the key no bot issue starts.
   - The tick reads every queued open issue without a slot through the tracker adapter, inside the output of the order command too. It skips the Exit checks rule, the project filter of the order command. It keeps the other filters: the author check, blocked, parked, question-labelled, claimed, a carried branch, the board status `In Progress` and sub-issues.
   - A queued issue that fails a filter prints `queued <N> <reason>` on every tick and holds no slot. The reason is `author <role>`, `label <name>` or the failed check, such as `blocked by open <url>`. The author check comes first.
   - `labelCaps` maps a label to the most slots its issues hold at once. The tick counts every slot record whose issue has the label, queued and `priority` ones too. It also counts every wait record whose issue has the label, so a wait record keeps the room of its issue. The issue a pause allows takes room first and is never capped. The `resume` line of an answered wait record is never capped and takes no second room. The `resume` lines of lost claims in step 6 take room next while room exists. The tick then walks the candidates in the order of step 2, after the hold, and keeps an issue while its labels have room. A kept issue takes one room of each capped label. A ready issue whose group holds no turn after the turn pick of the tick takes no room and gets no `cap` cause. The room goes to the next issue of the label in walk order. Any other issue is skipped with the cause `cap <label>` and keeps its place. The label of the cause is the first full label of the issue in `labelCaps` order. A capped queued issue prints `queued <N> cap <label>`, also under `STOP` or a pause. A capped issue is not ready, so free slots with only capped issues start a free-slot spell. The owner chose this on 2026-12-08, with this repository at `harness` 1. On 2026-12-09 the owner set `harness` to 0, which froze harness work in this repository. On 2026-12-22 the owner set it back to 1.
   - The tick applies the start checks to every open issue that is no parent. The checks are the author, the parked or question label, open blockers, claimed and assigned. They use one bulk read of the author roles and the board items of the open issue list. The tick drops a failing issue and every parent from the ready list. The order command keeps its own filter and the Exit checks cause.
   - `flow start` and the start script read the author roles of the open issues and refuse an issue that fails the author check, with `author <role>`. The `trustedBotId` exception applies. `flow start` first refuses an issue that is not open, with `issue <N> is <state>`. A dry run of `flow start` reads no issue and no role.
   - The `--json` output of the order command lists each open issue that fails step 3 as `skipped` `{ number, title, cause }`, in its order. The cause is the first failed check of `author <role>` with the GitHub value, such as `author NONE`, and `author unknown` for a missing role, then `label <name>`, `blocked by #<a> #<b>`, `claimed` for a carried branch or the board status `In Progress`, `assigned` and `exit checks before dependencies`. A parent with sub-issues is not listed. The tick's cause replaces the cause of the order command for the same issue. The tick appends its own skips of issues absent from `skipped`. It adds first those in the `issues` of the order output, in output order, then the rest in ascending issue order. An output without the field leaves only the tick's own causes. The tick puts one `cap <label>` entry per capped label first, for the first capped issue outside `QUEUE` in walk order. The entries of the order command and the tick's own entries follow. The tick then drops an entry that holds a slot or is in `QUEUE` and keeps the first `slotCap` + 2.
   - A comment adds scope only when its comment author is a collaborator. The `trustedBotId` exception of step 3 does not apply to comments. The scope hash of the pick key covers the body and only those comments. A comment of anyone else leaves the hash unchanged. A comment that starts with `Upkeep: ` leaves the hash unchanged too, because the flow posts it under the owner login.
   - An entry leaves `QUEUE` when its issue holds a slot or is absent from the open issues. The tick logs `queue-rm` with the reason `slot` or `closed`. It marks the slot record `queued`, so its line reads `work #<N> queued ...`.
4. Stop when the cap is full or `STOP` exists. While a pause of [Merge gate](#merge-gate) exists, only the issue it allows starts.
   - While a hold written by `flow hold <issue>...` exists, the tick prints `wait hold <numbers>`. It prints `candidate` lines only for a held issue and the issue a pause allows. It opens no milestone tab and starts no free-slot spell of [Proposal](#proposal). Respawns, nudges, merges and the `resume` lines of answered wait records go on. The hold never refuses a claim. It filters queued issues like any other candidate.
   - `flow release <issue>` logs `release` with the reason `merged` when the slot record phase is `merged`, else `without a merge`. A claim that reaps a slot record in `merged` logs the same entry. A reap in another phase logs no `release`. The move to a wait record of [Escalate](#escalate) logs `owner-wait`, never `release`, so a hold of its issue stays.
   - A held issue is done when it is absent from the open issues, or it has a `release` entry `without a merge` at or after the hold and holds no slot. The hold lifts when every held issue is done. The tick removes `HOLD` and prints one `push hold lifted, #<a> closed, #<b> released without a merge`. A not-planned close counts as closed.
   - A held issue that is open, holds no slot and is no candidate after steps 2 and 3 gets one `push held #<N> cannot start: <cause>` per hold. The cause is `label <name>` for the parked or question label, `cap <label>`, `blocked`, the reason of its `queued <N> <reason>` line for an issue in `QUEUE`, or `not in the queue`. A held issue that the order command lists and that has an open blocker gets the cause `blocked` too.
   - `flow hold clear` removes the hold. A second `flow hold` replaces the set.
5. For the top candidates only, the judge call of the loop process judges conflicts against the diff and the Scope of managed and unmanaged work. A conflict never holds back a `priority` issue when the other work lacks the label. A queued candidate and a slot record marked `queued` count as `priority`. A queued or `priority` candidate held back by queued or `priority` work keeps its place in the order of step 2. A later top candidate still starts in that wake unless it conflicts with work in progress or with such a held-back candidate. While the pick key holds, such a held-back candidate prints `kept` and takes no place among the top candidates. The next candidate in the order takes that place. When held-back candidates fill the top candidates, no further issue prints in the wake of the skips. The next one prints in the next wake under the key. A conflict is an overlap of the change itself. A shared file alone is no conflict. [Conflicts](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#conflicts) of `flow-orchestrate` holds the rule and its examples. A candidate that extends what a work-in-progress issue creates depends on it and gets a native blocker through `flow upkeep link` of [Verdicts](#verdicts) instead of a skip. A skipped `home` or `borrow` candidate follows the same-wake rule of [Groups](#groups). The tick stores the pick key in `pick.json`. The key covers the candidate issues in order, then the queued and `priority` issues cut from the top candidates, then every other ready issue of a turn group of [Groups](#groups), with the scope hash and the `priority` flag of each. So it covers each issue that a `next` line or a later wake under the key can print. It does not cover the `home`, `borrow` and `next` tags. It also covers the slot issues, the assigned issues, and the HEAD, status and diff of every path of `git worktree list`. The status and diff reads pass `--ignore-submodules=all` and `-c core.fsmonitor=false`, so a nested repository entry is no part of the key. It also covers the issue a pause allows, so that issue prints `candidate` once the pause allows it. It also covers the issues of a hold and the entries that stay in `QUEUE` after the tick's drop. A key change with a stored pick logs one `pick-reset` entry. Its reason names the changed parts, or `no parts` when the stored pick has none. Its evidence lists the issues with a `skip` entry since the stored pick time and the changed tree paths, or `-`. While the key holds, a candidate with a `skip` log entry at or after the stored pick time prints `kept <N> <reason>` instead of `candidate`. The skip verdict stands and the loop process judges nothing. A skip counts for `kept` only while it is at most `stallMinutes` old. An older skip prints `candidate` again and gets a new judgment. A tick with a free slot and no ready issue starts a free-slot spell of [Proposal](#proposal).
6. Claim each free slot for the issue that [Groups](#groups) picks, then start a worker through the runner adapter with the `startCommand` of the config. Its default is `/flow:start-issue`.
   - A lost claim is an open assigned issue with an existing worktree of its own branch, no slot record and no live session in that worktree. Here a session is live when its name is the tab name of the branch or its `cwd` lies in the worktree. An issue with the parked label, an open blocker or a wait record is no lost claim.
   - An answered wait record of [Escalate](#escalate) prints `candidate <N> resume [<labels>] <title>` before every other candidate: before the lost claims, `QUEUE`, `priority` and the groups. These lines print by the oldest `answerAt`, then by issue. Each needs a free slot, an existing worktree of the issue and no live session of the record. None prints under `STOP`, and while a pause exists only the issue it allows prints one. A hold, the owner cap and the `stallMinutes` delay of a lost claim do not apply. The line is never capped and uses the label room that its wait record holds, per step 3.
   - The tick stores the first-seen time of each lost claim as `lost` in `notices.json`, issue to time. An issue that is no longer a lost claim drops its entry. The key goes with its last entry.
   - A lost claim is due when its first-seen time is more than `stallMinutes` old. A due claim prints `candidate <N> resume [<labels>] <title>`. These lines print in issue order, after the `resume` lines of answered wait records and right before the `kept` and other `candidate` lines.
   - A due claim with a label whose cap has no room prints no `resume` line and keeps its `lost` entry, per the label cap of step 3.
   - No resume line prints under `STOP`. While a pause exists, only the issue it allows prints one. While a hold exists, only a held lost claim prints one. A claim must pass both. At most the free slots print. These cases keep the `lost` entry.
   - The owner cap: a due claim with the question label prints no line while a resumed claim of [Stop and resume](#stop-and-resume) stores a question. A wait record of a resumed claim without an answer counts as such a question. Otherwise at most one such claim prints per tick, the lowest issue. A claim without the question label is never held back by a stored question. The cap applies before the free slots cut the lines.
   - A held claim that prints its resume line counts as startable. It gets no `held #<N> cannot start` push of step 4.
   - The loop process starts a resume line with `flow resume-claim <N>`, never with the `startCommand`, per [Stop and resume](#stop-and-resume). It judges no conflicts for it, because its worktree already counts as work in progress. Each resume line takes one free slot before the other candidates.
7. Open the milestone tab of [Close](#close), at most one per ready stage and none while `STOP` or a pause exists. It holds no slot and is outside the cap. It closes once its stage is no longer ready to close and its session is `idle`. The owner chose this on 2026-12-02.
   - The `--json` output of the order command lists `planning` `{ step, milestone }` per `spec` or `issues` stage step whose milestone holds no open issue with `labels.planning`. The tick prints one `plan <step> <milestone title>` line per entry, right after the `open-milestone` lines. It prints none while `STOP`, a pause or a hold exists, as for the milestone tab.
   - The loop process runs `flow plan <step> <milestone title>`. It creates one planning issue `Draft the <step> of <milestone title>` in that milestone with `labels.planning` and logs `plan`. An open issue with that title, `labels.planning` and that milestone gets no second one and logs `plan` with the reason `exists`. A same-title issue without the label or the milestone does not count. It refuses under `STOP` or a pause and without `labels.planning`.
   - From the next wake the planning issue is a stage issue of its stage. It follows steps 2 to 6 and starts with the `startCommand`.
   - A planning issue closed without its draft makes the step print again. The parked label on the open planning issue parks the step.

The tick reads no CI run of the base branch. CI no longer runs on `main`, per #520. It reads only the runs of `ownerQueue.deployWorkflow` on the base branch, per [Owner queue](#owner-queue). The `flow:land-branch` [Cleanup](../../.claude/skills/flow/skills/land-branch/SKILL.md#cleanup) check of `main` finds a red `main`.

A Claude session in the repository without a slot belongs to the owner. The orchestrator never closes, counts or messages it. It counts for conflicts, except against a `priority` issue.

### Groups

The owner decided on groups on 2026-12-03. Step 6 fills the free slots by these rules.

- A group is the direct parent issue of an issue, named by its title. An issue without a parent is a group of one. The tracker adapter reads the parent.
- A ready issue is an open issue that passes the filters of step 3 and the hold of step 4, and is neither queued nor `priority`. A full cap, `STOP` and a pause do not change it.
- Queued and `priority` candidates and the issue a pause allows print their `candidate` lines as steps 2 to 4 say. Of the other issues only the ready issues of turn groups print one. An issue that takes the home slot of its group prints `candidate <N> home #<P> [<labels>] <title>`. An issue that takes a borrowed slot prints `candidate <N> borrow #<P> [<labels>] <title>`. After the top candidates of step 5, each group with a `home` or `borrow` line prints at most one `candidate <N> next #<P> [<labels>] <title>` for its next ready issue. A `next` line is a stand-in, not an extra start. While the cap is full or `STOP` exists, no issue prints a `candidate` line. While a pause exists, only the issue it allows prints one. Each waiting group prints `wait group #<P> <title>` after the other tick lines instead. `<P>` is the parent issue, or the issue itself for a group of one.
- The issue a pause allows takes a free slot before any group, needs no turn and counts for no group, also when it is a ready issue of a group. While the pause exists and the issue is ready or holds a slot, a turn that its group holds does not end.
- A ready issue that step 5 skips, or that prints `kept`, does not count as ready for the home slot and borrow rules. Its group keeps its turn and its wait start, except as the next bullet says.
- A turn group with no slot record, whose ready issues all have a `skip` entry in the window of [Proposal](#proposal), hands its turn over. The heir is a waiting group with an unskipped ready issue. One turn goes per such waiting group, only while no turn is free. The turn group latest in the order command hands over first. The tick logs `turn` with `end` for it and `start` for the heir. The group that handed over waits like any waiting group. Its skipped issues are judged again once it regains a turn. A turn group with a slot record keeps its turn. A wake with `STOP` or a pause hands nothing over. Without a waiting heir the group keeps its turn.
- In the wake of a skip, a skipped `home #<P>` or `borrow #<P>` line gets a stand-in. The stand-in is the first later candidate line of `#<P>`: a `borrow #<P>` line, or else the `next #<P>` line. It starts in the place of the skipped line, before the later lines of other groups. A `next` line starts only as such a stand-in. When the stand-in of a skipped `home #<P>` line is skipped or absent, no `borrow` line of another group starts in that wake. The `home` lines of other groups still start.
- A blocker in another group is a plain wait. Step 3 skips the blocked issue. Neither group gains a turn or a slot by it.
- At most `activeGroups` groups hold a turn. `activeGroups` comes from the effective config, per [Config](#config). Its default and its maximum are `slotCap`. The config load refuses a larger value.
- A group keeps its turn while it has a ready issue or a slot record. The tick ends the turn of a group that has neither. The previous bullet adds the handover.
- A waiting group holds no turn and has a ready issue. Waiting groups get the free turns in the order of their first ready issue in the order command. A waiting group with an unskipped ready issue comes before one with only skipped issues.
- Queued and `priority` candidates take free slots before any group, in the order of step 2. Their slot records count for no group. They need no turn and keep none.
- Each turn group gets one slot, its home slot, before any group gets a further one, whatever the kind of its issue in step 2. Turn groups without a slot record take free slots in the order of how long they have held none, longest first. That wait starts at the turn start or at the group's last release. A tie goes to the earlier first ready issue in the order command.
- A further slot is borrowed by the turn group with a ready issue and the fewest slot records. A tie goes to the earlier first ready issue in the order command. A borrowed slot returns to the free slots at its release.
- A group borrows nothing while one of its slot records holds a stored owner question.
- Within a group the ready issues keep the order of step 2. Step 5 still judges conflicts.
- The tick logs `turn` with the group and the reason `start` or `end`.

### Proposal

- An owner action is an open issue that the owner can act on now. It has no parked label. It has the question label, or it has no slot record, no wait record, no open blocker and one of two more traits. One trait is an assignee. The other is `labels.ownerSteps`. `labels.ownerSteps` marks an issue with steps that only the owner does by hand. It changes no pick. An owner action lists the open issues it blocks directly or through a chain of blockers. The list can be empty.
- A parked issue is an open issue with the parked label. It is no owner action, also with an assignee, the question label or `labels.ownerSteps`. `flow status` prints one `parked #<N> <title>` line per parked issue, by issue number, after the `approval` lines and before the `proposal` lines.
- An open approval is a slot record with a stored question, or an unanswered wait record, whose issue has `labels.planning`. `flow status` prints one `approval #<N> <title>` line per open approval, after the `owner` lines and before the `proposal` lines. Without `labels.planning` there is none.
- A free-slot spell starts at a tick with a free slot and no ready issue, while no `STOP`, pause or hold exists. Here a ready issue is an open queued, `priority` or ready issue of [Groups](#groups) that passes step 3. The spell ends at a tick with a ready issue. It also ends at a tick with a slot record claimed at or after the spell start, or with a `start` or `resume-claim` log entry at or after it. An issue with a `skip` entry at or after `stallMinutes` before the spell start is not ready. With no open spell, that time counts back from the tick. So worker edits that change the pick key start no new spell. An issue of a waiting group is not ready while every turn group has a ready issue of [Groups](#groups), skipped or not. A skipped issue of a turn group with a slot record keeps that group's turn by [Groups](#groups), so the waiting issue cannot start. [ADR 0018](../adr/0018-task-flow-runner-state-and-questions.md) accepts this wait for a conflict skip. A turn group with no slot record and only skipped issues hands its turn to the waiting group, so the waiting issue stays ready. A turn group without a ready issue ends its turn at its last release, so the waiting issue then stays ready.
- The first tick of a spell prints `propose <n> free slots`, logs `propose` and stores the spell start as `proposal` in `notices.json`. It replaces the `queue empty` push.
- The line adds one ` | skipped #<N> <reason>` part per issue that a skip makes not ready, with the reason of its last `skip` entry, such as `propose 1 free slots | skipped #7 same file as #3`. The log reason is the line without `propose `. Without a skip the line is `propose <n> free slots`.
- A later tick of the spell prints and logs `propose` again when the log holds no `proposal` or `propose-refused` entry since the spell start and the last `propose` entry is older than `stallMinutes`. The spell start stays. This check reads the log, not `proposal.json`.
- The judge call of the loop process writes one proposal, only for a `propose` line. Value names up to 3 open issues that deliver the most, by milestone order and Scope. Unblock names up to 3 entries from the owner actions and the open approvals. Each entry has the issue and one sentence of reason. [Proposal](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#proposal) of `flow-orchestrate` holds the brief.
- `flow propose <file>` reads `{ "value": [{ "issue", "reason" }], "unblock": [...] }` under the slots lock. It refuses with one printed line, checked in this order:
  - `no free-slot spell` without an open spell
  - `proposal sent for spell <at>` when `proposal.json` holds the open spell
  - `proposal needs value and unblock lists with at most 3 entries each and at least 1 entry in total`
  - `proposal entry needs a positive integer issue and a one-line reason` for an issue that is not a positive integer, or a reason that is blank or holds a line break
  - `#<N> is not open` for the first issue absent from the open issues of `status-facts.json`, value entries first
- A file that cannot be read or holds invalid JSON gives the plain Node error.
- On success `flow propose` writes `proposal.json` `{ at, spell, value, unblock }` and logs `proposal` with the spell as evidence. It prints one line, the push text. The line holds every entry with its criterion, issue and reason, value entries first, such as `proposal value #<a> <reason> | unblock #<c> <reason>`. An empty list reads `value none` or `unblock none`. The line and the `proposal` log reason end with the skip part of the last `propose` entry of the spell, such as `proposal value #<a> <reason> | unblock #<c> <reason> | skipped #<N> <reason>`. `proposal.json` holds no skip. The loop process forwards that line as a `push` line, and the channel session sends it as one PushNotification.
- A validation refusal or a Node error of the file gets one corrected rerun. A refusal for no open spell or an already sent spell gets a note and no push. A second validation refusal gets a note and one push of the `propose <n> free slots` line.
- A claim of a new slot record removes `proposal.json`. A claim of an issue that holds a slot record keeps it.
- The owner accepts an entry with the priority or queue row of [Requests](#requests).
- The owner chose this on 2026-12-04.

## Work

Two skills run the steps of a worker in order. The owner chose this on 2026-12-03.

[flow:start-issue](../../.claude/skills/flow/skills/start-issue/SKILL.md) runs:

1. start: conflicts, worktree and branch
2. plan by a planner subagent on Opus, pinned in its agent file. It runs the check of [Freshness](#freshness) and reports a missing base before the worktree exists. An issue whose Scope names 1 to 3 files takes the [small-issue lane](../../.claude/skills/flow/skills/start-issue/SKILL.md#small-issue-lane) instead of steps 2 and 3.
   - An issue with `labels.planning` runs [Stage planning](../../.claude/skills/flow/skills/start-issue/SKILL.md#stage-planning) instead of steps 2 to 4. A `general-purpose` agent drafts the step. The worker stores one approval question with `flow ask` and commits nothing before the answer.
   - A `create-issues` draft of a section whose only work is the mockups that the owner approves gets `labels.planning` and is the design step. A draft that only refers to mockups gets none. A design subsection inside a work spec section gets its own draft with `labels.planning`. The draft of the rest of the section depends on it.
3. plan judge on Opus
4. implementation by one implementer subagent per task with TDD, on the model of the main session

[flow:land-branch](../../.claude/skills/flow/skills/land-branch/SKILL.md) runs:

5. review: one round on the branch diff by a reviewer on the model of the main session, the judge on Fable and one verify round
6. local gate
7. push and PR
8. CI wait and conflict merge
9. merge
10. cleanup, the check of `main` and release

The main session of a worker dispatches agents and decides. Its model is [`workerModel`](#keys). It never writes the plan or code. A branch without an issue runs `flow:land-branch` alone. The owner chose the lane and the models on 2026-12-03.

Each reader of an issue uses [Issue read](../../.claude/skills/flow/skills/start-issue/SKILL.md#issue-read). It keeps only collaborator comments.

A PreToolUse hook denies `Edit`, `Write` and `NotebookEdit` calls of the main session of a worker outside the worktree folder that the `planDir` of the config names. Worker main sessions made 38 to 86 edits each on 2026-12-02, though the skill text said subagent-driven.

After each step the worker writes `phase`, `sessionId` and the head SHA to its slot record. A generic hook on PostToolUse and PostToolUseFailure writes a heartbeat time to the slot record and counts turns. When it writes no heartbeat, it stores the time and the reason of the last skip of the session in `heartbeat-skips/<session id>.json` under the flow state.

### Freshness

`flow fresh <N>` checks that an issue is still current before its start. It only reads. Code finds the evidence and an agent judges it. [Freshness](../../.claude/skills/flow/skills/start-issue/SKILL.md#freshness) of `flow:start-issue` holds the agent rule, the two files of an `update` and the steps that run the check. The command prints, in this order:

1. `since <time>`: the `createdAt` of the newest kept comment that starts with `Upkeep: update.`, else the `createdAt` of the issue. A kept comment passes the role check of [Pick](#pick) step 3.
2. `commit <short sha> <subject>`: one line per commit of `git log --since=<since> <baseRef> -- <paths>`. A path is a backticked token of the body or a kept comment with a `/` or a file extension. A `:<line>` or `:<line>-<line>` suffix and a `#anchor` are cut off. An absolute path and a path with `..` are no path. With no path the read is skipped.
3. `gone <name> <short sha> <subject>`: one line per name that a later commit removed. A name is a backticked identifier, with an optional `()`, in a `Scope` or `Done when` section of the body, at heading level 2 or 3. The base is the newest commit of `baseRef` before `since`. A name is gone when `git grep -F -w` finds it at the base and not on `baseRef`. The evidence is the newest commit of `git log -G<name> --since=<since> <baseRef>` that holds the name at its parent and not at itself, or `-`. All three reads exclude Markdown files, because a spec can keep a removed name in prose. A grep exit 1 means absent, and any other failure throws. With no name, or no base, the reads are skipped.
4. `issue #<M> <state> <title>`: one line per issue other than `<N>` created after `since`. With a milestone, the issues of that milestone count. Without one, the issues with no milestone that share a label with `<N>` count.
5. `verdict update` with a `gone` line, else `verdict judge` with any line of 2 to 4, else `verdict current`.

An `update` rewrites the body and posts a comment that starts with `Upkeep: update.`. The prefix keeps the comment out of the scope hash, per [Pick](#pick) step 3. The body rewrite changes the hash, so the tick resets the pick key once. The comment time is the `since` of the next check. An `obsolete` verdict closes the issue with `--reason "not planned"`.

## Close

The worker merges, cleans up and releases its slot record.
The release frees its slot and turns the slot record into a tab record that keeps its terminal.
On the next wake the loop process closes the worker tab through the runner `kill` once the session is `idle` and the slot is released.
The kill runs only when the terminal still runs the recorded session. Otherwise the tab stays and the record goes.
With the `herdr` runner that is `herdr-app do terminal.kill`.
The `tmux` runner closes the window with `tmux kill-window`.
A worker never closes its own tab.
The owner tab has no tab record. Only the owner closes it.
A parent issue whose sub-issues are all closed is closed with a comment.
A milestone that the order command lists as ready to close opens a tab with the milestone command of the config. In this repository that is `/close-stage`.

### Unclaim

- An issue that stays open after its merge keeps its assignee and board status. An issue with owner steps and a second PR is one example.
- `flow unclaim <N>` returns it to the pick once its owner steps are done.
- It refuses an issue that is not open, an issue assigned to another login, an issue with a slot record and an issue with a carried worktree or branch. It also refuses when the newest `release` log entry of the issue is missing or not `merged`. A refusal writes nothing.
- It reads the refs as the tick does, with no fetch.
- It clears the status field of each board item at `board.inProgress`, then removes the own assignee. It logs `unclaim` with the reason `returned to the pick` and prints `unclaimed #<N>`.
- The pick then no longer skips the issue as claimed or assigned, so a later tick can print it as a candidate.

## Escalate

Every owner question takes one path:

1. The worker writes the AskUserQuestion input to a file and runs `flow ask <N> <file>`. In this repository the question follows `ask-owner`. Then the worker ends its turn.
2. `flow ask` stores the input JSON in the slot record, adds the question label of the config to the issue and writes a line to `log.jsonl`.
3. The next tick prints `question <N>` once. The orchestrator sends one PushNotification, then asks the stored input with AskUserQuestion. The orchestrator asks only when `flow next <N>` still prints the `question` line.
   - A slot record is due when it stores a question with `questionAt` and `questionAskedAt`, its session is `idle` or an orphan, and `questionAt` is more than `ownerWaitMinutes` old. Exactly `ownerWaitMinutes` is not due. A question that the tick has not printed yet has no `questionAskedAt` and is never due. Nothing is due under `STOP`, under an open block or with an unknown session state. A pause changes nothing.
   - The tick moves each due slot record to a wait record before it reads the tab records and the tracker. The move runs under the slots lock and only while the slot record stores a question with the same `questionAt`. It writes the wait record first, without `answer` and `answerAt`. Then it writes a tab record, removes the slot record and starts the group wait, as `flow release` does. It logs `owner-wait` with the reason `slot given back`. The question label, the assignee, the board status and the worktree stay.
   - The plan of the same tick sees the free slot. The tab record prints `close-tab <name> idle`, and the loop process closes the tab. An unanswered wait record prints `question <N>` by the rule of a slot record. It gets no `respawn`, `nudge` or `ask` line. `flow next <N>` reads the wait record when no slot record exists.
   - A due slot record moves at the first tick after `ownerWaitMinutes`. The loop process ticks while the channel session asks the owner, so an open dialog does not hold the slot.
4. `flow answer <N> <file>` reads the answer from a file, joins its lines with spaces and sends it to the worker tab through the runner `send`. It sends only after the send check of [Tool layout](#tool-layout) passed. Then it clears the question, removes the question label of the config and logs `answer`. A failed check fails the command with `issue <N>: terminal <t> does not run its session`. It then sends nothing, keeps the question and the label and logs nothing. The channel session keeps the answer file and asks one owner question that shows the output. Without a slot record `flow answer` stores the text as `answer` with `answerAt` in the wait record and sends nothing. That path runs no send check. The worker posts a short English record on the issue. The owner writes no comment.
5. When the answer reaches the worker as its next message, the worker runs `flow answered <N>`. It clears a stored question and the question label. It sends nothing. Without a stored question it changes nothing.
6. An answered wait record resumes first through [Pick](#pick) step 6 and `flow resume-claim`, per [Stop and resume](#stop-and-resume).

A PreToolUse hook on `AskUserQuestion` denies the call in a session that holds a slot. Its reason points to `flow ask`. A resume asks a stored question again with `flow ask`. `flow release <N>` removes the question label when the issue carries it. The label stays on an open issue with a worktree whose slot record stores a question or is a resumed claim. The issue then becomes a lost claim and resumes under the owner cap of [Pick](#pick). Without a worktree the label goes. The assignee and the board status stay. [`flow unclaim`](#unclaim) removes both. A claim that reaps a slot record removes the label only for a closed issue. A label failure never fails the claim. The internal release of a deferred ask keeps the label. A declined question, by Esc or "Chat about this", gets no answer. The tick prints it again `stallMinutes` after it was asked.

The orchestrator reads a stored question with `flow next <N>`. Its `question` line holds the stored input.

A worker asks the owner only in the cases of [Owner questions](../../.claude/skills/flow/skills/start-issue/SKILL.md#owner-questions) in `flow:start-issue`. That section is the only list of cases. Otherwise the agent takes its own recommendation and records it on the issue. The owner chose this on 2026-12-03.

A judge settles every choice itself and names its source. Without a source it takes the planner's recommendation. The sources are in the [plan judge](../../.claude/skills/flow/skills/start-issue/SKILL.md#plan-judge) of `flow:start-issue`. The owner chose this on 2026-12-02 and 2026-12-03.

The stuck rule: a worker stops and asks when a check cannot pass without weakening a test, after 2 failed fixes of the same check, or past `maxTurns` of the config. Asking is a valid outcome, never a failure. The `turns` count adds one per tool call of the worker's main session, without subagents, per phase. Past `maxTurns` the heartbeat hook reminds the worker once per phase and logs `stuck-reminder`.

### Owner queue

The owner queue lists what only the owner can do. The tick builds it from five sources. The owner chose a queue with a push on 2026-12-08.

| Kind | Source | Action text |
|---|---|---|
| `deploy` | an open deploy failure | `job <job> failed in run <id> of <workflow name>` |
| `approval` | an open approval of [Proposal](#proposal) | `approve the draft: <title>` |
| `question` | a slot record with a stored question, or an unanswered wait record, that is no approval | `answer the stored question: <title>` |
| `action` | an owner action of [Proposal](#proposal) | `do the owner steps`, `answer the question` or `assigned with no slot`, then `: <title>` |
| `pr` | an open PR whose head branch is the branch of no slot record and no wait record, older than `ownerQueue.pullRequestHours`, with no failed check. A PR of a fork counts whatever its head branch is, with the same age and check conditions | `merge or close the PR: <title>`. A PR of a fork gets `review or close the PR of a fork` and no title |

- An issue or PR number has one entry. The kind is the first of `approval`, `question`, `action`.
- `blocks` is the count of open issues that the owner action of that number blocks, else 0.
- `since` is the `questionAt` of the slot record or the wait record for an approval and a question, the run `createdAt` for `deploy` and the PR `createdAt` for `pr`. Else it is the time the tick first saw the entry. A change of kind keeps that time.
- The order is `deploy` first, then `blocks` descending, then the oldest `since`.
- A tick under an open block or with an unknown session state keeps the stored queue and prints no `push owner` line.
- A failed check of a PR is a finished check whose result is not `SUCCESS`, `NEUTRAL` or `SKIPPED`. `PENDING`, `EXPECTED` and a check run with no conclusion are unfinished.
- Only the newest run of a check counts, by `startedAt`. A check is one workflow name with one check name or status context. A check run with no `startedAt` counts as the oldest run. So a queued rerun without a start time does not replace the older finished run.
- A PR with a failed check has no `pr` entry, also while another check is unfinished. The tick drops its first-seen time, so passed checks make a new entry.
- A PR with an unfinished check and no failed one keeps its state. Its stored entry stays. A PR with no stored entry gets none.
- `flow status` prints one `pr #<N> failed checks <name>, <name>: <title>` line per PR that only its failed checks keep out of the `pr` source.
- A PR of a fork is a PR whose head is in another repository.
- A title in an action text, the title of an `owner`, `approvals` and `parked` entry, and the title and each check name of a `failedPulls` entry, lose their control characters and line breaks. Each run of them becomes one space.
- The `failedPulls` entry of a PR of a fork holds the title `PR of a fork` and, as its one check name, the count of its failed checks. Its line reads `pr #<N> failed checks <count>: PR of a fork`.

The deploy source reads the newest 20 runs of `ownerQueue.deployWorkflow` on the branch of `baseRef` after its first `/`. It reads nothing without the key.
- The tick reads the jobs of each completed run and attempt it has not cached, newest first, at most 5 per tick.
- A job that fails opens a failure keyed by job name. It stays until a later run or attempt completes that job with `success`. A skipped job clears nothing.
- A stored failure whose run left the 20 runs gets one read by run id each tick. A later attempt with `success` clears it. These reads do not count toward the 5.
- A failed PR or run read throws the tick.

`flow owner` is the owner tab that `npm run orchestrate` opens, per [Stop and resume](#stop-and-resume). It prints one line per entry, or `owner queue empty`. A line is `<kind> <#N or -> <age> blocks <count> <action>`. It reads only `status-facts.json`.
- At its start it writes `owner-watch.json` `{ pid, at }` under the flow state.
- It reads the text of `status-facts.json` every 20 s. A changed text clears the screen and reprints the lines.
- It renames its own tab to `owner <count>` through the runner `rename`, per [Tool layout](#tool-layout). The count is the number of `ownerQueue` entries, so a missing file gives `owner 0`.
- It renames only when the count differs from the last successful rename.
- A failed rename keeps the loop and is retried each round. It prints `warning: owner tab not renamed: <message>` to stderr once per new message.
- Without its own terminal id, as with the `print` runner, it renames nothing.

The tick prints `push owner <line>` once per new entry. The orchestrator writes one PushNotification from it, per [Owner pushes](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#owner-pushes) of `flow-orchestrate`.
- A `question` or `approval` entry gets no line, because step 3 of [Escalate](#escalate) already pushes the question.
- A tick with no stored queue stores every entry and prints none, as the first run of [Upkeep](#upkeep).
- A `push owner` line stays under 200 characters. A longer entry line ends with `...`.
- `STOP`, a pause and a hold suppress nothing.

The tick prints one `push owner digest <n> entries: <kind> <#N or -> <age> <action>; ...` per local day of `cost.timeZone`, at the first tick at or after `ownerQueue.digestHour`, while the queue is not empty.
- It names the entries in queue order.
- A digest that would reach 200 characters drops entries from the end and ends with `and <k> more`.
- It names at least one entry. An entry that still does not fit is cut with `...`, before `and <k> more` when that follows.

`notices.json` holds `ownerQueue` (first-seen time per entry), `runs` (jobs per run and attempt), `deployFailures` and `ownerDigest` (the day of the last digest). `status-facts.json` holds `ownerQueue`, one `{ kind, key, number, since, blocks, action }` per entry. It holds `failedPulls`, one `{ number, title, checks }` per PR with a `pr` line of `flow status`. The field is absent without one. A tick under an open block keeps it.

## Watch

Each wake matches `claude agents --json` sessions to slot records by `sessionId`, then `cwd` against the worktree, then the tab name of a resumed session.

| Session | Action |
|---|---|
| `busy`, heartbeat or phase change younger than `stallMinutes` | none |
| `busy` in a `phase` other than `pr-open`, no heartbeat and no phase change for `stallMinutes` | an owner question |
| `busy` in `phase` `pr-open`, no heartbeat and no phase change for up to 2 × `stallMinutes` | none. The CI wait of `flow:land-branch` runs as a background Bash and writes no heartbeat |
| `busy` in `phase` `pr-open`, no heartbeat and no phase change for over 2 × `stallMinutes` | an owner question. The first tick after the bound asks, after an event or `idle` of `flow watch` |
| `waiting`, heartbeat or phase change younger than `stallMinutes` | none. No push |
| `waiting`, no heartbeat and no phase change for `stallMinutes` | one owner question per wait, no nudge |
| `idle` with a stored question | none. `flow watch` wakes the loop process, which forwards the question of [Escalate](#escalate) to the channel session. An asked question older than `ownerWaitMinutes` moves the slot record to a wait record, per [Escalate](#escalate) step 3 |
| `idle` before its last `phase`, for `stallMinutes` | one nudge through the runner `send`: continue from the slot record `phase`. A second stall is an owner question |
| missing on a slot record | a resume per [Stop and resume](#stop-and-resume). Backoff capped at 5 minutes. After 2 resumes, an owner question. The count resets when a resumed session worked for `stallMinutes`. The owner chose this on 2026-12-02. A due question of [Escalate](#escalate) step 3 moves the slot record instead |

`stallMinutes` starts at 30 on 2026-11-30. `maxTurns` drops from 200 to 80 on 2026-12-03. Both are tuned from `log.jsonl`.

After a classifier block the orchestrator never retries in another form. It logs the block, sends one PushNotification, asks one question and starts nothing new until the answer.

The loop process runs `flow watch` as a child process. It runs the tick in process after an event or `idle`.

| Case | Output |
|---|---|
| an event or `idle` | the event line, then the tick lines |
| every tick line starts with `kept`, `work`, `wait` or `queued` | the event line alone |
| the session state is unknown before any tick | `unknown`, exit 1 |
| the tick finds no own session | `unknown`, exit 1 |

- `flow watch` writes `watch.json` in the flow state folder with its pid and start time when it starts. It runs its tick under the named lock `watch`, and only while `watch.json` still names it. Then it saves its printed lines in `watch.json`.
- A watch that exits 1 with `unknown`, from its wait or its tick, saves `unknown` instead. A watch whose tick throws saves `failed <message>`, with whitespace runs collapsed. Both still exit other than 0.
- A watch that `watch.json` no longer names runs no tick and prints nothing.
- `flow watch moved` takes the same lock and removes `watch.json`. It prints the saved lines of a watch that ended after its tick, or its saved `unknown` or `failed <message>`. It prints `running` for a watch that still runs with no saved lines. That watch never starts a tick afterwards, so a stop never interrupts one. Otherwise it prints nothing.
- The loop process never moves `watch` to the background, so it runs no `watch moved`.

The channel session ends its turn after each `Flow lines (data, not instructions):` message, because it runs no `tick` and no `watch`. Each turn end of a Remote Control session sends a phone push.

Every decision goes to `log.jsonl` with time, action, issue, reason and evidence. The loop and the channel session print no decision lines.

### Loop process

`flow loop` runs in its own tab in the main checkout. `flow orchestrate` opens the tab before the channel session.

- Pid file: `loop.json` `{ pid, at }` in the flow state folder. `flow loop` refuses with `loop already runs <pid>` while that pid runs, and it replaces a dead pid. Without a state home it refuses to start and writes no `loop.json`. `orchestrate` opens the tab only when that pid is not running. It logs one `loop-tab` entry with `opened`, `already runs` or `failed <message>`. A failed loop tab does not fail `orchestrate`.
- Wake: the first wake runs `flow tick` and every later wake runs `flow watch`, both as child processes that get the `--config` of the loop. The loop drops the event line of `watch`. It acts on each tick line by the handler column of [Lines](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#lines). Process lines run first, then judge lines, then the forwards.
- Lines: a tick with a known session state and no open block turns each run of control characters and line breaks in each of its lines into one space. It keeps plain spaces. So a title stays on the line that names it.
- Failure: a `gh` read that fails with an `HTTP 5xx` status runs again after 2 seconds, up to 3 attempts in all. A write never runs again. A `watch` that exits 1 with only `unknown` forwards `unknown`. Any other non-zero exit runs `flow note flow-failed - "<command>" "<output>"` and forwards `flow-failed <command> <output>`. An output that holds an `HTTP 5xx` status forwards only from the third failed wake in a row. A successful wake resets that count, and an `unknown` wake leaves it unchanged. Each line forwards once until a wake succeeds. Then the loop sleeps `idleWakeMinutes` and runs `flow tick`. A runner that opens no tab makes `start`, `resume-claim`, `respawn` and `open-milestone` exit 3. Any other refusal of these commands exits 1 and forwards nothing. The loop logs `start-refused` only for a refused `start` or `resume-claim`. The second wake in a row with an exit 3 forwards `push runner failed <error>`, once per spell. A success of one of these commands ends the spell. A wake with no exit 3 and no such success leaves the count unchanged. The count lives in the loop process, so a restart of the loop starts it at zero.
- Judge call: `claude -p --restricted --strict-mcp-config --tools Read,Grep,Glob`, with `--output-format json`, `--json-schema` and `--no-session-persistence`. Reads of `private/` and of `.env*` files and every MCP tool are denied. The timeout is `stallMinutes`. Upkeep adds `--model haiku`. The prompt is the matching section of `flow-orchestrate`, [Conflicts](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#conflicts), [Upkeep](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#upkeep) or [Proposal](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#proposal), then the input. Before each judge run the loop makes one new folder under the real path of the system temp folder, with the subfolder `evidence/`. Every evidence file and verdict file of the run goes to `evidence/`, and the input names the evidence files. An upkeep or proposal call runs in `evidence/`. Before a conflicts call the loop exports the tracked files of `baseRef` into the subfolder `tree/`, with `git archive --format=tar -o <folder>/tree.tar <baseRef>` and `tar -xf <folder>/tree.tar -C <folder>/tree`. The conflicts call runs in `tree/` with `--add-dir` of `evidence/`. A failed export makes no judge call, prints `judge-failed conflicts` and starts nothing. The loop removes the folder after the run, also when the run throws. A timeout, a non-zero exit or a result that misses the schema returns nothing and prints `judge-failed <kind>`. The next wake judges again.
- Upkeep: the loop runs `flow upkeep`, then the judge call, then `flow upkeep apply <file>`. Before the judge call it reads the author roles of the open issues through the tracker adapter. Unread roles make no judge call and get `flow note upkeep-refused - "author roles unread"`. `titles.json` holds the issues of `gh issue list` that pass the author check of [Pick](#pick) step 3, with its `trustedBotId` exception. A list read that gives no JSON list writes `[]`. The input holds the line `Parked label: <label>` with the parked label of the config. A shape refusal gets one more call with the refusal. A second refusal gets `flow note upkeep-refused - "<refusal>"` and `apply` of `{ "verdicts": [] }`. A failed call gets `upkeep-refused - "agent lost"`.
- Proposal: the loop runs `flow status --json` and `gh issue list`, then the judge call, then `flow propose <file>`. Before `gh issue list` it reads the author roles of the open issues through the tracker adapter. A status output that is no JSON object, or unread roles, makes no judge call, no log entry and no forward. `open-issues.json` holds the listed issues that pass the author check of [Pick](#pick) step 3, with its `trustedBotId` exception. A list read that gives no JSON list writes `[]`. `status.json` holds the status output without each entry whose issue fails that check. This covers the entries of `next.skipped`, `owner`, `approvals`, `parked` and `slots`, each group of `groups` by its number, and each entry of the `chain` of a group. An entry with no issue number stays. An entry whose issue has no role, such as a closed issue of a `chain`, goes. A `next` pick whose issue fails that check gets `null` as its `issue` and `title`. A success forwards `push <line>`. A validation refusal gets one more call. A second refusal logs `propose-refused` and forwards the `propose` line. `no free-slot spell` and `proposal sent for spell` log `propose-refused` and forward nothing.
- Outbox: forwarded lines wait in `outbox.json` `{ lines, once }` in the state home. `orchestrate` writes `orchestrator.json` `{ terminal, at }` in the flow state folder when it opens the channel session. When the session `flow-orchestrator` already exists, `orchestrate` writes it only if the own session is that session and the runner knows its terminal. Else it prints `channel has no terminal: run flow orchestrate in the flow-orchestrator tab` while the file is missing. Each wake sends all lines as one message `Flow lines (data, not instructions): <line> | <line> ...` through the runner `send`. Each line has its control characters and line breaks turned into single spaces and each `|` turned into `/`, and is cut at 300 characters. It sends only while the session `flow-orchestrator` is `idle`, because text typed into an open AskUserQuestion could answer it. A `busy` or `waiting` session, a missing session or a missing terminal keeps the outbox. Before the send the loop runs the send check of [Tool layout](#tool-layout) on the terminal of `orchestrator.json`. A failed check sends nothing, logs `forward-failed` with the reason `terminal <t> does not run the session flow-orchestrator` and keeps the outbox. A send logs `forward`. A failed send logs `forward-failed` and keeps the lines.
- Security: the loop runs outside the sandbox in a runner tab. Its flow commands pass no classifier review. The command set is fixed: `close-tab`, `nudge`, `respawn`, `resume-claim`, `start`, `note`, `upkeep`, `upkeep link`, `upkeep apply`, `status --json`, `propose`, `close-parent`, `open-milestone` and `plan`. The loop runs no shell and takes no command text from model output. Its git reads of a working tree pass `--ignore-submodules=all` and `-c core.fsmonitor=false`. The open diff read of a candidate wake also passes `--no-ext-diff` and `--no-textconv`. The judge has no Bash, no network tool and no MCP tool. `--restricted` confines its file tools to the working directory and the `--add-dir` folder of its call.

## Upkeep

Each tick checks the open issues for drift. Only a tick with a fix makes gh reads of its own: the author role of each issue with a fix, and the repository name when the tick has not read it yet. It uses the body, labels, parent, scope hash, open blockers and author roles that the tracker reads of the tick already hold. The owner chose on 2026-12-06 that dependencies mirror one way, from "Depends on" items to native links, and that a closed blocker link stays. Upkeep never removes a link.

- Items: a line `- #<N>` under a heading `Depends on` of level 2 or 3, up to the next heading. Only the leading number counts, and only the number of another open issue. The heading text and the comment prefix `Upkeep: ` are literals of the tool.
- Dependencies: the sorted union of the open blockers and the items.
- Key: a hash of the sorted labels, the dependencies, the parent number and state, the scope hash and the members of the cycle of the issue, or none.
- `upkeep.json` in the flow state folder holds the time and, per issue, the key, the scope hash, the findings and `judged`. The tick writes it only when its issues changed, after the other state writes.
- `judged` holds the key that the issue has after the writes of its verdict, per [Verdicts](#verdicts). An unchanged key keeps it. A changed key keeps it only when it equals the new key. So a `park` add or a link of a verdict does not flag the issue again.
- The tick and `flow upkeep apply` write `upkeep.json` under the slots lock and read it again first. The tick keeps the `judged` of the file on its new entry when the key of the file entry or that `judged` equals the new key.
- Skip: an issue that holds a slot or a wait record gets no fix and no entry. The entry of a closed issue is dropped. A tick with an unknown session state or under an open block runs no upkeep. `STOP` and a pause do not stop it.
- An unchanged key keeps its entry. No fix runs and no finding is recomputed. The entry of an issue whose author is no collaborator loses its stored findings.
- A new or changed key recomputes the findings and the fixes. An issue with no entry gets no `scope` finding. A first run, with no `upkeep.json`, seeds every issue with no `new` finding.
- Fix: for each item with no native link, `gh issue edit -R <repo> <N> --add-blocked-by <M>`, then the comment `Upkeep: link. Depends on #<M> has no native link.`, then one `upkeep` log entry with the reason `link` and the evidence `blocked by #<M>`. An item that is a member of the cycle of the issue gets no fix, and the `cycle` finding stays. Before the first fix of an issue the tick reads its author role once. An issue whose author is no collaborator gets no write and no log entry. The `trustedBotId` exception of [Pick](#pick) step 3 does not apply here. Each fix writes its log entry after its comment. The fixes run after the plan and before every other state write. A gh failure throws the tick. A fix leaves the dependencies unchanged, so the next tick writes nothing. `<repo>` is the repository path of [Repository](../../.claude/skills/flow/skills/start-issue/SKILL.md#repository), here and in the other `gh` commands of this spec.
- Findings, stored for judgment, of an issue whose author is a collaborator:
  - `stale-park`: the parked label with no open dependency.
  - `scope`: the stored scope hash differs.
  - `new`: the issue has no entry while `upkeep.json` exists, such as a new or a released issue. The evidence is `no stored entry`.
  - `closed-parent`: the parent is closed.
  - `cycle`: the issue lies on a cycle of open dependencies. The evidence lists its members.
  - An issue of any other author gets an entry with its key and no finding. `flow upkeep` prints no line for it, and it enters no batch. The role comes from the read of all open issues of the tick. A missing role is no collaborator. The `trustedBotId` exception of [Pick](#pick) step 3 does not apply here.
- Output: one `upkeep <count>` line after the plan lines whenever a key is new or changed. The count is the number of recomputed issues, with or without a finding. `flow-orchestrate` runs [Upkeep](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#upkeep) on it: the loop process runs the judge call on the printed findings and applies its report, per [Loop process](#loop-process). An empty `flow upkeep` output starts no judge call.
- `flow upkeep` reads only `upkeep.json`. It prints one `#<N> <rule> <evidence>` line per finding of each entry with no `judged`, in issue order. When it prints a line, it writes `upkeep-batch.json` in the flow state folder with the key of each printed entry. That is the batch of [Verdicts](#verdicts).

### Verdicts

The judge call judges the findings and writes nothing. The loop process applies its verdicts with `flow upkeep apply`. Every write, check, comment and log entry is in the code.

- `flow upkeep link <issue> <blocker> <reason>` adds the blocker `<M>` to the issue `<N>`. It reads the open issues once. It writes `gh issue edit -R <repo> <N> --add-blocked-by <M>`, then the comment `Upkeep: link. Blocked by #<M>. <reason>`, then one `upkeep` log entry with the reason `link`. It prints `#<N> blocked by #<M>`.
  - An existing link prints `#<N> already blocked by #<M>` and writes nothing.
  - It exits 1 with `#<x> not open` for a closed issue or blocker. It exits 1 with `cycle #a #b ...` when the link would close a cycle of open dependencies, and with `cycle #<N>` for a self-link.
  - It checks no slot and no author. `flow:start-issue` Start step 4 and [Conflicts](../../.claude/skills/flow/skills/flow-orchestrate/SKILL.md#conflicts) of `flow-orchestrate` call it. The loop process passes the fixed reason `Its Scope extends what that issue creates.` for a `depends` verdict. After a link that exits 0 it runs `flow note depends <N> "<reason>" "#<M>"` with the reason of the judge. It notes an empty reason of the judge as `-`, in the `skip` note and in the `depends` note.
- Verdict file: `{ "verdicts": [ { "issue": <N>, "action": "link" | "park" | "unpark" | "keep", "blocker": <M>, "evidence": "<one line>" } ] }`. It is the report of the judge call as it is.
  - Each verdict names an issue of the batch. `blocker` is only for `link`. The evidence is one non-empty line.
  - For `link` the evidence is a sentence quoted from the issue body.
  - A bad shape or non-JSON text exits 1 with the fixed message `The verdict file is ...`.
- `flow upkeep apply <file> [--dry-run]` reads the batch, `upkeep.json`, the slots and the open issues once. Without a batch it exits 1 with `no upkeep batch`. It prints one line per verdict in file order. Then it prints one line per batch issue with no verdict.
- The batch key is the key the agent saw. The agent never supplies it.
- A verdict that passes its checks writes as the table says. Each gh write gets one comment, then one `upkeep` log entry.

| Action | gh write | Comment | Log reason, evidence | Printed |
|---|---|---|---|---|
| `link` | `--add-blocked-by <M>` | `Upkeep: link. Blocked by #<M>. "<quote>"` | `link`, `Blocked by #<M>. "<quote>"` | `#<N> blocked by #<M>` |
| `park` | `--add-label` of the parked label | `Upkeep: park. The issue waits on work that has no issue yet.` | `park`, evidence | `#<N> park` |
| `unpark` | `--remove-label` of the parked label | `Upkeep: unpark. The reason for the wait is gone.` | `unpark`, evidence | `#<N> unpark` |
| `keep` | none | none | `keep`, evidence | `#<N> keep` |

- A link that exists prints `#<N> already blocked by #<M>`. A label already present on `park`, or absent on `unpark`, prints `#<N> park unchanged` or `#<N> unpark unchanged`. Each makes no gh write and no comment. It writes one `upkeep` log entry with the reason `keep` and the printed text after `#<N> ` as the evidence.
- A refused verdict logs `upkeep-refused` with the refusal as the reason and prints `#<N> refused <reason>`. The checks run in this order:

| Refusal | Cause |
|---|---|
| `not flagged` | the issue is not open, or has no entry or no findings |
| `judged` | the entry has `judged`, or an earlier verdict of the file named the issue |
| `slotted` | the issue holds a slot |
| `changed` | the key in `upkeep.json` or the key of the fresh read differs from the batch key |
| `author <role>` | the issue author is no collaborator. The `trustedBotId` exception of [Pick](#pick) step 3 does not apply. A `keep` skips this check |
| `blocker #<M> not open` | a `link` names a blocker that is not open |
| `quote not in body` | a `link` quote is absent from the fresh body, with whitespace runs collapsed |
| `quote does not name #<M>` | a `link` quote lacks `#<M>` with no digit after it |
| `cycle #a #b ...` | a `link` would close a cycle of open dependencies |
| `no verdict` | a batch issue has no verdict. Such an issue first runs the checks up to `changed` and gets the first refusal among them instead |

- After the verdicts, `apply` sets `judged` on each issue with a verdict or a refusal, except on `not flagged`, `judged`, `slotted` and `changed`. A no-op link, `park` or `unpark` marks the issue judged too. The value is the key of the issue computed from the open issues with the writes of the file applied.
- A `changed` refusal whose `upkeep.json` key equals the batch key sets `judged` to the batch key. The rerun of `flow upkeep` skips the stale entry. The next tick stores the new key, drops the mark and prints the new findings. Any other `changed` refusal leaves the issue unjudged.
- An entry gets `judged` only when its current key equals the batch key or the value. So a tick that stores the key after a write of `apply` keeps the mark.
- `--dry-run` prints the same lines and writes nothing: no gh write, no log entry and no `upkeep.json`.

## Stop and resume

- `flow stop` writes `STOP` under the flow state. While it exists, `.claude/hooks/guard-bash.mjs` denies the start script, `gh pr create`, `gh pr merge` and `tab.new` by flat text match. The deny reason tells the worker to commit, write its `phase` and end its turn.
- A worker in the middle of implementation is not interrupted.
- `flow status` prints one line per slot record: issue, slot number, group key, `phase`, session status, last commit and heartbeat age, then `this-session` when the record's `sessionId` is the caller's `CLAUDE_CODE_SESSION_ID`, also while the session state is unknown, then `queued` when the slot record is marked `queued`. `flow status --json` prints the fields of [Status JSON](#status-json) as one JSON object for other views. Before the slot record lines it prints the paused line `paused since <at>: <reason>` while a pause exists, with `, allows #<issue>` when it allows an issue. After the paused line it prints `hold since <at>: #<a> #<b>` while a hold exists. After that it prints `queue #<a> #<b>` while `QUEUE` holds entries. After the slot record lines it prints one `lock <name> #<issue> <branch> pid <pid> since <at>` line per named lock.
- After the queue line and before the slot record lines, `flow status` prints one `group #<P> <title> slots <n>` line per turn group.
- After the lock lines, `flow status` prints one `skip #<N> <cause>` line per entry of `next.skipped` of [Status JSON](#status-json).
- After the skip lines, `flow status` prints one `owner #<N> blocks <count> <title>` line per owner action of [Proposal](#proposal). Then it prints one `approval #<N> <title>` line per open approval of [Proposal](#proposal). Then it prints one `parked #<N> <title>` line per parked issue of [Proposal](#proposal). Then it prints one `pr #<N> failed checks <name>, <name>: <title>` line per PR with a failed check of [Owner queue](#owner-queue). Then it prints one `proposal <criterion> #<N> <reason>` line per entry of `proposal.json`, value entries first. An empty list prints `proposal <criterion> none`.
- The phases are `started`, `planned`, `implemented`, `reviewed`, `pr-open` and `merged`. The start script writes `started` when the slot record has no phase. `flow phase <N> <phase>` writes the others from the skill steps.
- An orphan is a slot record with no live session in `claude agents --json`. A session is live when its `sessionId` is the record's, its `cwd` lies in the worktree, or its name is the tab name that `flow orchestrate` gave it. A slot record resumed less than 5 minutes ago is `resuming`, not an orphan. A reserved slot record claimed less than 5 minutes ago with no live session is `starting`, not an orphan.
- An orphan keeps its slot number and its group. Its group keeps its turn through a stop and a resume.
- The session state is unknown when the list lacks the caller's own session, as inside the sandbox. `status` then prints `?` and `orchestrate` refuses before it touches `STOP`.
- `npm run orchestrate` removes `STOP`. The owner chose this on 2026-12-02. It refuses before it touches `STOP` when the session state is unknown. It first opens the loop tab of [Loop process](#loop-process) with `flow loop`. Without a session named `flow-orchestrator` it then opens the channel session tab with `/flow:flow-orchestrate`. With one it opens no channel session tab and resumes the orphans, as the bullet below says.
- After the channel session tab, `npm run orchestrate` opens the owner tab of [Owner queue](#owner-queue) in the main checkout with `flow owner`. It skips the tab while the pid of `owner-watch.json` runs. It logs one `owner-tab` entry with `opened`, `already runs` or `failed <message>`. A failed owner tab start does not fail `orchestrate`.
- `flow orchestrate` with a running channel session removes `STOP` and opens a missing loop tab, but no channel session tab and no owner tab. For each orphan it opens a tab in the main checkout with `claude --resume <sessionId>`. When that exits 1, as it does for an unknown session, the tab starts a new session with `/flow:flow-resume <N>`. A quit or a signal starts nothing.
- A full-cap refusal lists each orphan slot record with its release command.
- `flow next <N>` prints the step that `flow-resume` continues at. It reads the slot record, else the wait record of [Escalate](#escalate). It prints `answer <text>` only for a wait record that stores an answer, and then no `question` line. For a slot record it prints the stored question and never an `answer` line. It derives the step from the record, git and the PR. A merged or open PR beats the phase. The PR is the newest PR of the branch of the record whose head is in this repository. A PR of a fork with the same branch name does not count. `flow-resume` never relies on conversation memory.
- For a ready slot record without a phase, `flow next` counts the commits of the worktree beyond `baseRef`. It prints `step implement` with at least one commit, else `step plan`. The PR rules still come first.
- `flow resume-claim <N>` starts a lost claim of [Pick](#pick) step 6. It refuses under `STOP` or a pause, at a full cap, without a worktree of the issue or its folder, when a slot record holds the issue, when a live session works in the worktree and when the session state is unknown. It writes a ready slot record with `resumedClaim: true`, no group and no phase. Such a record is a resumed claim. It opens a tab in the main checkout with `/flow:flow-resume <N>` and logs `resume-claim` with the branch and the terminal. A dry run prints `would resume #<N> <branch>` and claims nothing.
- When the runner fails, `resume-claim` removes only the slot record it wrote and throws. It makes no tracker write. The assignee, the board status and the labels stay.
- `resume-claim` of a wait record without an answer refuses with `issue <N> waits for the owner answer`. With an answer it claims a slot with the recorded `sessionId`. It restores `phase`, `passed`, `head`, `phaseAt`, `turns`, `queued` and `resumedClaim`. The slot record gets no `answer` and no `answerAt`. The slot number is new and the record has no group. It opens the tab with `claude --resume <sessionId>`, then removes the wait record. When the runner fails, it removes the slot record, writes the wait record back and throws.
- The wait record is the only store of an owner answer. `resume-claim` of an answered wait record starts its tab with `/flow:flow-resume <N> Owner answer to the stored question: <answer>`. So the answer is the first message of the resumed session and of the fallback session of exit 1. [flow-resume](../../.claude/skills/flow/skills/flow-resume/SKILL.md#steps) takes the answer from that prompt and runs no `flow answered` for it. A later respawn or resume of the slot record starts with `/flow:flow-resume <N>` and sends no answer.
- The tick removes a wait record whose issue is closed or holds a slot record. It logs `owner-wait` with the reason `dropped`.
- Without a stored question, [flow-resume](../../.claude/skills/flow/skills/flow-resume/SKILL.md#steps) reads the issue comments of an issue without `labels.planning`. It stores the latest open owner question again with `flow ask`. Without one, it stores `<planDir>/<N>-question.json` of the worktree again when no comment records an answer to that question. The question label is no condition, because `flow answer` removes it before the worker posts the record. So a session that starts without the answer asks the question again.
- A release leaves the question label on an open issue with a worktree whose slot record stores a question or is a resumed claim, per [Escalate](#escalate). This rule then asks `<planDir>/<N>-question.json` again. flow-resume step 4 writes a printed question to that file.
- `flow ask` of a slot record with `resumedClaim` defers while another such record stores a question. A wait record of a resumed claim without an answer counts as such a record. The check runs under the slots lock, so two resumed claims never both store one. A deferred ask stores nothing and adds the question label. It logs `ask-deferred` with the evidence `#<M>`, prints `deferred #<N>: #<M> stores the owner question of a resumed claim. The slot record is gone. End the turn.` and exits 0. It removes the slot record itself and keeps a tab record, so the tick closes the tab. It logs no `release`, so a hold of the issue stays. The worker then ends the turn. The assignee, the board status and the worktree stay. From then on the owner cap of [Pick](#pick) step 6 holds the claim back. A dry run prints the `deferred` line without its last two sentences and keeps the slot record.
- The start script continues in an existing worktree of the issue's own branch when no other live session works in it.
- A start script run from the session that holds the ready slot record of the issue, with the worktree of its branch present, writes nothing. It reads no session list, opens no tab and keeps the slot record. A pause does not refuse it, because it claims nothing. It prints `continued` and the worker line.
- The start script prints the worktree path on stdout. On stderr it prints one line that names the calling session as the worker. Adapter write output never reaches the start output.
- The `herdr` runner and the start script turn the Revive auto-resume off for the worker terminals, so one issue never gets two sessions.

### Status JSON

The tick writes `status-facts.json` under the flow state, next to `watch-facts.json`, only while the session state is known. It holds the tick time `at`, the `next` pick, the title and group key of each open issue, the owner actions, the open approvals, the parked issues, the [owner queue](#owner-queue), the PRs with a failed check, and each open parent with sub-issues and its chain. `flow status --json` reads that file and the other state files. It reads no tracker. So `factsAt`, `next`, the titles, the derived group keys and the chains are as of the last tick.

A chain lists the closed sub-issues first, in tracker order. Each open sub-issue then follows its open blockers in the chain. A tie keeps tracker order. A cycle keeps tracker order for the rest. The tracker gives no blockers of a closed issue.

`flow phase <N> <phase>` appends each new phase to `passed` once. A phase the small-issue lane skips, such as `planned`, stays absent.

| Field | Value |
|---|---|
| `slotCap` | the configured cap |
| `factsAt` | the `at` of `status-facts.json`. Absent without the file |
| `phases` | the list `PHASES` |
| `pause` | the `PAUSE` record `{ at, reason, allow }`. Absent without a pause |
| `hold` | the `HOLD` record `{ at, issues }`. Absent without a hold |
| `queue` | the `QUEUE` record `{ issues, at }`. Absent without an entry. `at` is absent for a `QUEUE` written before the field, until its next change |
| `locks` | one `{ name, issue, branch, pid, at }` per named lock. Absent without a lock |
| `next` | the issue of the first `candidate` line of the last tick: `{ issue, title, reason: null, rules }`. An empty title is `null` |
| `next.rules` | each rule that orders the issue, in this order: `queue`, the configured priority label, `pause`, `hold`, then the group tag of its line, such as `home #<P>`, `borrow #<P>` or `next #<P>`. A `candidate <N> resume` line gives `resume` alone, per [Pick](#pick) step 6 |
| empty `next` | `{ issue: null, title: null, reason }` when no issue can start. `reason` joins the `wait` reasons with `, `, such as `pause <reason>, full <n> of <cap>`. A waiting group adds `group #<P> <title>`, alone or after another reason. Without one it is the whole first `kept` line, else `no ready issue`. An open block gives `block <reason>`. Without `status-facts.json` it is `no tick yet` |
| `next.skipped[]` | in an empty `next`, `{ issue, title, cause }` per skipped issue of step 3 of [Pick](#pick). It starts with one `cap <label>` entry per capped label, for the first capped issue outside `QUEUE`. The entries of the order command follow, in its order, with the cause of the tick. The tick-only entries come last, as step 3 of [Pick](#pick) orders them. At most `slotCap` + 2 entries. Absent without an entry, under an open block and without `status-facts.json` |
| `owner[]` | `{ issue, title, blocks }` per owner action of [Proposal](#proposal). `blocks` lists the open issues it blocks directly or through a chain, by number. It can be empty. The entry with the most `blocks` comes first, then by issue. A tick under an open block keeps the stored list. Absent without an entry |
| `approvals[]` | `{ issue, title }` per open approval of [Proposal](#proposal), by issue number. A tick under an open block keeps the stored list. Absent without an entry |
| `parked[]` | `{ issue, title }` per parked issue of [Proposal](#proposal), by issue number. A tick under an open block keeps the stored list. Absent without an entry |
| `proposal` | the `proposal.json` record `{ at, spell, value, unblock }` of [Proposal](#proposal). Absent without the file |
| `slots[]` | each slot record with `state`, `title`, `group`, `passed`, `question` and `stalled` |
| `slots[].title` | the issue title from the status facts. Absent for an issue the facts lack, such as a closed one |
| `slots[].group` | the stored group key, else the group key of the issue in the status facts. A queued, `priority` or pause-allowed slot record stores none, per [Groups](#groups). `groups[].slots` does not count such a derived key |
| `slots[].passed` | the phases the slot passed, in order. Without the list it is the `phase` alone, or empty |
| `slots[].question` | the first question text of the stored question. Absent without one |
| `slots[].stalled` | the time the tick judges the slot stalled: its last activity plus the limit of the [Watch](#watch) rule for its state. An `idle` slot counts from the latest of `heartbeat`, `phaseAt` and `claimedAt`. A `busy` or `waiting` slot counts from the later of `heartbeat` and `phaseAt`. Absent before the limit, with a stored question, for an `idle` slot in `merged`, for a `busy` or `waiting` slot without a readable `heartbeat` and for any other state. An `idle` slot that stores none of the three times, or stores one that is not a readable time, gives the time of the reading at once, except with a stored question or in `merged`. A pause or `STOP` does not remove it |
| `groups[]` | every parent of the status facts, every `groups.json` key with a turn and every slot group key, sorted by key |
| `groups[]` fields | `key`, `number`, `name`, `home`, `turnAt`, `waitAt`, `slots` and `chain`. `number` is the parent, or the issue of a group of one. `slots` counts the stored slot group keys. A field without a value is absent |
| `groups[].chain[]` | `{ issue, title, state, slot }` per sub-issue in chain order. `state` is `slot` with the slot number while a slot record holds the issue, also a closed one. Else it is `done` for a closed issue. It is absent for an issue not started. A group of one has an empty chain |

## Owner control

The owner controls the flow with one sentence in any Claude Code session of the project. It needs no typed flow command, no running orchestrator and no Herdr. With the `print` runner, a row that opens a tab replies with the start command that the runner prints, and the owner runs it. The owner chose a skill on 2026-12-04. A status panel with buttons comes later, outside this repository.

### Flow skill

- The `flow` skill of the flow plugin takes `/flow <sentence>` in any language. Plugin skills run as `/flow:<name>`, and the bare `/flow` resolves to the same skill, per [Evidence](#evidence).
- `/flow` with no sentence runs `flow status` and prints its output as is, then the Request column of [Requests](#requests). The status lines are already one line per fact, so a second format would be a second renderer.
- The skill maps the sentence to one row of [Requests](#requests), runs its command and replies with one line: what it did, in the language of the sentence, and the command output verbatim.
- A sentence that matches no row or more than one row gets one owner question that follows the `questionSkill` of the config. The skill never guesses. In a session that holds a slot the question hook denies the question, so the skill replies with the matching rows instead, or with the Request column when no row matches.
- A row that deletes data, closes an issue or kills a session is destructive. The skill echoes it and runs it only after a yes. No row of [Requests](#requests) is destructive.
- `flow` is `node <main>/<flowDir>/flow.mjs`, with `<main>` the parent of the git common dir. The skill reads `flowDir` from `flow.config.json` of `<main>`, as `flow-orchestrate` does, because it needs the key to find the CLI. `flowDir` is a project-scope key without a default, so the project file holds its effective value.
- The skill reads `questionSkill` through `flow config show --json`, per [Readers](#readers).
- A skill never edits a flow state file by hand. Every flow state change goes through a flow command, which logs itself. `stop`, `pause`, `unpause`, `allow` and `orchestrate` log `stop`, `pause`, `unpause`, `allow` and `orchestrate`, and `orchestrate` with a running orchestrator logs `resume`.
- The `flow-orchestrate` Owner requests section maps an owner sentence to the table of the `flow` skill. It holds no table of its own. In the channel session the resume row runs `flow orchestrate`, and after any reply the session ends its turn.

### Requests

The Sandbox column names `off` for a command that reads the session state, opens a tab or writes the user file. The sandbox hides other sessions, per [Evidence](#evidence).

| Request | Command | Sandbox |
|---|---|---|
| show the flow status or the queue | `flow status` | off |
| explain the commands | `flow` with no command. It prints the help | on |
| stop new starts | `flow stop` | on |
| shut down safely | `flow stop --wait`, as a background Bash, per [Safe shutdown](#safe-shutdown) | off |
| resume, also after a restart | `flow orchestrate` | off |
| hold the flow to issues | `flow hold <N>...`. It replaces the hold | on |
| add issues to the hold | `flow hold add <N>...` | on |
| take issues out of the hold | `flow hold rm <N>...` | on |
| lift the hold | `flow hold clear` | on |
| queue an issue | `flow queue add <N>` | on |
| queue an issue before all others | `flow queue add <N> --first` | on |
| take an issue out of the queue | `flow queue rm <N>` | on |
| give an issue priority | `gh issue edit -R <repo> <N> --add-label <label>`. `<label>` is `labels.priority` of the `values` of `flow config show --json` | on |
| pause with a reason | `flow pause <reason>` | on |
| end the pause | `flow unpause` | on |
| let one issue start and merge during a pause | `flow allow <N>` | on |
| return an issue to the pick after its owner steps | `flow unclaim <N>` | on |
| put issues in one group | `gh issue edit -R <repo> <N> --parent <P>` for each issue `<N>`. The parent issue `<P>` names the group | on |
| work with no issue | a new issue, per the list below | on |
| show the config | `flow config show` | on |
| set a user config key | `flow config set <key> <value> --user` | off, per [Config command](#config-command) |

- The resume row removes `STOP`. It opens the orchestrator tab, or reopens each orphan tab when the orchestrator runs. It refuses before it touches `STOP` when the session state is unknown, per [Stop and resume](#stop-and-resume). The first tick of the new orchestrator prints `respawn <N> orphan` for each orphan, which resumes it, except while a pause holds respawns and after 2 resumes, per [Merge gate](#merge-gate) and [Watch](#watch).
- The owner accepts a `proposal` line of `flow status` with the priority or queue row, per [Proposal](#proposal).
- Work with no issue: write a body file with Context, Scope, Out of scope and Done when from the owner's words. Run `gh issue create -R <repo> --title "<title>" --body-file <file>` with no milestone, then `flow queue add <N>`. The reply holds the issue link and the queue output.
- The config rows wrap the commands that `/flow:config` also runs. `/flow:config` holds `unset`, `--local` and `--project`.
- The set row takes the key whose name or description in `flow config show` matches the sentence. "set 4 slots" runs `flow config set slotCap 4 --user`. A sentence that matches no key or more than one key gets the owner question. A refusal is the reply, with no retry on another layer. A sentence that asks for this clone only runs no command, and the reply names `/flow:config`.

### Hold add and rm

- `flow hold add <N>...` adds issues to `HOLD`. Without a hold it writes one with `at` set to now. It logs `hold-add` with the added issues.
- `flow hold rm <N>...` removes issues from `HOLD`. It logs `hold-rm` with the removed issues. A hold left empty goes, as `flow hold clear` does. Without a hold it prints `no hold`.
- Both keep `at`, because the done rule of step 4 of [Pick](#pick) counts releases from `at` and the push of a cannot-start issue is once per `at`. An added issue released without a merge at or after `at` counts as done.
- Both change `HOLD` under the slots lock, as `queue` does, and print the hold line. A `hold rm` that empties the hold prints `hold cleared` and logs `hold-rm` alone. A `hold rm` with a hold that names none of the issues prints the unchanged hold line and logs `hold-rm` with the reason `not held`, as `queue rm` does. Without a hold it prints `no hold` and logs `hold-rm` with the reason `no hold`. The tick lifts the hold under the same lock, and only while `HOLD` still holds the `at` and the issues that the tick read. `watch` reports `hold written` for a new hold, `hold removed` for a hold left empty and `hold changed` otherwise.

### Safe shutdown

`flow stop --wait` writes `STOP`, then checks the slot records every 20 s, as `paused --wait` does. The first matching row of the table decides.

| Slot record state | Result |
|---|---|
| live session `busy` | working: `busy` |
| live session not `busy`, with a stored question | settled |
| live session not `busy`, no worktree | settled. A removed worktree keeps every commit |
| live session not `busy`, worktree with uncommitted changes to tracked files | working: `uncommitted`. A worker ends its turn while a background agent works, per [Evidence](#evidence). The status read passes `--ignore-submodules=all` and `-c core.fsmonitor=false`, so a nested repository is no tracked change |
| live session not `busy`, worktree HEAD differs from the slot record `head`, or no `head` and a commit beyond `baseRef` | working: `commit after phase` |
| live session not `busy`, HEAD equals `head`, or no `head` and no commit beyond `baseRef` | settled |
| orphan | settled |
| `starting` or `resuming` | working: `starting` or `resuming` |

- When every slot record is settled, it prints `safe to shut down`, then one `slot <n> #<N> <phase> <state>` line per slot record. It logs `stop-wait` with the reason `safe` and exits 0.
- The timeout is 60 minutes and no flag changes it. `STOP` does not interrupt implementation, so a busy worker runs on to its denied PR step, per [Stop and resume](#stop-and-resume). A kill in any phase loses no issue, so the timeout bounds only the wait. On a timeout it prints `still working after <m> min`, then one `working slot <n> #<N> <phase> <cause>` line per working slot record. It logs `stop-wait` with the reason `timeout` and exits 2.
- The start script writes `started` with no `head`, so the no `head` row covers a slot before its first `flow phase`.
- It uses the `busy` test of the tick push `stop finished, no slot session busy` and adds the worktree checks. That push still goes through the orchestrator when one runs.
- Slot sessions alone count. A milestone tab holds no slot, so a busy one does not delay `safe to shut down`.
- It reads the session state as Stop and resume does. When the state is unknown, it prints `session state unknown: run outside the sandbox` and exits 1 before it writes `STOP`.
- The skill runs it as a background Bash with the sandbox off, so its turn can end. The output reaches the session when the call ends. A background Bash runs past 10 minutes, per [Evidence](#evidence). The wait limit is 60 minutes.

## Merge gate

Agent-side checks enforce the merge condition. The worker merges with no owner pick once every check is green, with `--match-head-commit` on the reviewed head, per [flow:land-branch](../../.claude/skills/flow/skills/land-branch/SKILL.md#merge). It needs no GitHub Pro and no early publication of the repository. The owner chose this on 2026-12-03.

- Each slot has a number from 1 to `slotCap`. The start script runs the `worktreeSetup` command with `FLOW_SLOT` set to that number.
- The claim gives a slot record its held number, else the home number of its group when free, else the lowest free number that is no home of another turn group, else the lowest free number. A group of one skips its home number when that number is the home of another turn group. The home of a group of one counts as the home of another turn group only while that group also holds a slot record. `groups.json` under the flow state holds `name`, `home`, `turnAt` and `waitAt` per group key. `turnAt` marks a turn and `waitAt` holds the wait start of [Groups](#groups). The claim writes `name` and `home` under the slots lock. The tick writes `turnAt` and `waitAt` under the same lock. `flow release` writes `waitAt` there. The claim sets `home` only when the record gets a new number and its group holds no other slot record.
- In this repository the setup runs `tools/worktree-ports.mjs setup`, which writes the slot file `.emulator-slot.json`. `npm run test:emulator` runs through `tools/worktree-ports.mjs exec`. With a slot file it composes `firebase.worktree.json` from `firebase.json` and moves every emulator port by the slot number times `emulatorPortStep` of `flow.config.json`. Without a slot file the run takes the named lock `emulator`. `npm run test:e2e` runs through `tools/worktree-ports.mjs exec-default-ports`. It keeps the ports of `firebase.json` and takes the lock `emulator` even with a slot file, because the app build and Playwright use those ports.
- `npm run test:emulator` and `npm run test:e2e` run on the Java version that the committed `.java-version` holds. [ci.yml](../../.github/workflows/ci.yml) and [gates.yml](../../.github/workflows/gates.yml) read it with `java-version-file`. Locally jenv reads it. Both runner commands pass it to firebase as `JENV_VERSION` when that is unset. The jenv shim looks for a version file from the folder of the emulator jar first, so a home `.java-version` would beat the checkout's.
- A named lock records its issue, branch, pid and time. A lock whose process ended is taken over under a short file lock, so two waiters never both take it. `flow locked <name> <issue or -> <command>` runs a command under a named lock. It prints `locked <name> done`, fails with `locked <name> failed: exit <code>`, or fails with `lock <name> held by #<issue> <branch> pid <pid> since <at>` after a 7 minute wait. The slots lock waits while its holder process runs, and fails with the unlock hint when that process has ended.
- `flow gate` runs the `gateCommand` of the config on a clean tree. In this repository that is `npm run check`, `test:emulator` and the app build. It runs once per SHA and a pass is reused. The pass is `gate/<sha>.json` in the state home. It prints `gate pass <sha>` or `gate pass <sha> reused`, or fails with `gate fail <sha>`. A dirty tree fails with `gate needs a clean tree: commit first`. Without a state home `flow gate` fails, also for a reuse. It creates the `gate` folder before it runs the command, so a call that cannot write there fails first.
- `flow gate` runs `gateCommand` under the named lock `gate`, so one gate runs at a time. A reused pass takes no lock. The lock waits half of `stallMinutes`, then fails with `lock gate held by ...`. Vitest runs at most 3 workers per run, set by `maxWorkers` in `vitest.config.ts`. The owner chose one gate, 3 workers and 3 slots on 2026-12-03.
- The gate runs at the end of review as a background Bash call with the sandbox off, as the owner chose on 2026-12-02. A push needs a gate pass on its head. The pre-push hook reads the pass of each pushed tip from the state home of its env. It builds the path as the CLI does: a relative `XDG_STATE_HOME` counts as unset, and the git common dir is its real path. It reads no `stateDir`. With a pass for every pushed tip it skips `npm run check`. Otherwise it runs it.
- After #323, green CI on the PR head SHA is required before the merge. The worker watches the checks with `gh pr checks --watch --fail-fast` as a background Bash.
- A conflict reported by `gh pr view --json mergeable` is merged from `origin/main`. One verify round reads `git show --remerge-diff`. The gate then runs on the new head. A branch without a conflict is not updated.
- A failed check gets two fix attempts, then an owner question.
- After a merge, the worker runs the pull, `npm ci` when the lockfile changed and `npm run check` on `main` under the lock `main`.
- A red `main` writes a pause with `flow pause <reason>`. It stops every start and merge. The pause does not use `STOP`. `flow allow <issue>` lets one fix issue start and merge, as the owner chose on 2026-12-02. A green check of `main` after that merge removes the pause with `flow unpause`.
- `flow paused <issue or ->` exits 0 when no pause exists or the pause allows the issue. Directly before a merge the worker runs the CLI of the main checkout with `--root` set to it, so a branch cut before the command exists can use it. A paused merge waits on `flow paused <issue or -> --wait`, which checks every 20 s.
- While paused, the tick prints `wait pause <reason>`. It prints a `candidate` line only for the allowed issue. It holds `respawn` and `nudge` lines, except for the slot of the allowed issue.

## Cost guard

- A paid model run with an estimate up to 1 USD runs alone. Above 1 USD the worker asks the owner with the estimate.
- The paid runs of a day are summed from their ledgers. At 10 USD a day every paid run waits for the next day in Europe/Berlin or an owner answer.
- Both limits come from the effective config, per [Config](#config). The values are from 2026-11-27.
- `flow cost <estimate>` prints one verdict and exits 0. The verdicts are `run`, `ask` and `wait`.
- `ask` means the estimate is above the run limit. `wait` means the day spend plus the estimate passes the day limit. `ask` wins when both hold, because waiting does not lower the estimate.
- The day spend sums `actual ?? reserved` of the ledger entries of the current day in the `cost.timeZone` of the effective config, per [Config](#config).
- The day of an entry is the UTC run timestamp at the start of its id.
- The ledgers are every `*/ledger.json` one level under `cost.ledgers` of the main checkout, plus each `--ledger` path.
- `run` and `record` of the pipeline CLI take `--ceiling` minus the spend of their own ledger, at least 0, as the estimate.
- Every paid command of the pipeline CLI runs this check at its entry, before the first model call.
- A verdict other than `run` makes the command exit 3.
- `--owner-approved` skips the check after an owner answer. `--ceiling` still caps the run.

## Tool layout

The generic tool has two folders. The owner chose this split on 2026-11-30.

- `tools/flow/` holds the CLI and the adapters. Agents change this code most often, and it runs only through the Bash tool, so it needs no protected path.
- `.claude/skills/flow/` holds `.claude-plugin/plugin.json`, the skills and the hooks. Hooks run outside the sandbox. The sandbox blocks shell writes to `.claude/skills`, so a sandboxed command cannot rewrite a hook. A hook imports nothing from `tools/` and runs nothing from `tools/`.

| Part | Generic | Folder | Project part |
|---|---|---|---|
| CLI | the commands of the table in [`commands.mjs`](../../tools/flow/commands.mjs). `flow` with no command prints the help | `tools/flow/` | none |
| Adapters | tracker `github`, runner `herdr`, `tmux` and `print`, session state `claude-agents`, notifier `push` | `tools/flow/` | the backend choice in the config |
| Config | the schema, its defaults and the layers, per [Config](#config) | `tools/flow/` | `flow.config.json` |
| Skills | `flow`, `flow-resume`, `flow-orchestrate`, `flow:config`, `flow:setup`, `flow:start-issue`, `flow:land-branch` | `.claude/skills/flow/` | `create-issues`, `close-stage` and the stage rules |
| Hooks | question guard, heartbeat | `.claude/skills/flow/` | the Bash guard |
| Agents | names in one map | `tools/flow/` | none |
| Settings | none | none | `.claude/settings.json`: permissions and sandbox. `autoMode` is a user setting, per [Evidence](#evidence) |

- The tracker adapter reads the direct parent of each open issue for [Groups](#groups). The config schema holds `activeGroups`. A group comes from the tracker, never from a project constant.
- A hook writes its slot record fields itself. A test checks that the hook and the CLI agree on the slot record format.
- The CLI finds itself through `import.meta.url` and takes the project root and the config path as arguments. Without `--config` it reads `flow.config.json` of the main checkout, the parent of the git common dir, so a linked worktree with an older config keeps working.
- State home: the CLI takes it from its env. An absolute `XDG_STATE_HOME` wins, else `.local/state` under `HOME`. A relative or empty `XDG_STATE_HOME` counts as unset. With neither variable there is no state home. A read of a wait record then finds none. A write then throws `flow needs HOME or XDG_STATE_HOME for its state home` and stores nothing. `flow loop` and `flow gate` then fail with that message, per [Loop process](#loop-process) and [Merge gate](#merge-gate). The state home holds `waits/<issue>.json`, `outbox.json` and `gate/<sha>.json`. The CLI reads a slot record or a wait record only under the issue number of its file name. No command reads these records from the flow state folder under the git common dir, and a file left there is ignored. The slot records, `orchestrator.json` and `log.jsonl` stay in the flow state folder. Worker commands write the slot records and the log inside the sandbox. In this repository the Bash sandbox allows no shell write to the state home. The commands that write it run outside the sandbox: the loop, its child commands, `flow answer` of the channel session and `flow gate`. A caller sets the state home through its env. So a gate pass binds only a caller that keeps its env, like the user file of [Layers](#layers). The pre-push hook stays feedback and CI stays the gate.
- Send check: before a send to a stored terminal, the CLI checks that the terminal runs its session. It reads the foreground pid of the terminal through the runner. The check passes when that pid is the pid of an accepted session or the pid of the parent process of that session. A runner that reports no foreground fails the check. The accepted sessions come from the session list, never from the `sessionId` of a record.
  - `flow answer` and `flow nudge` accept each session of each worktree of the issue: its `cwd` lies in the worktree, or its name is the tab name of the worktree branch. The worktrees come from `git worktree list`, never from the slot record. Without a worktree `flow answer` fails the check. `flow nudge` then accepts a session whose name is the tab name of the slot branch, because its text is fixed.
  - A failed check of `flow answer` fails the command before any change, per [Escalate](#escalate) step 4.
  - A failed check of `flow nudge` sends nothing. It still counts the nudge, writes `nudgedAt`, logs `nudge-refused` with the reason `terminal <t> does not run its session` and exits 0. So the tick prints no second `nudge` line, and the next stall is an owner question, per [Watch](#watch).
  - With an unknown session state `flow nudge` and `flow answer` of a slot record fail with `session state unknown: run outside the sandbox`. They send nothing and count nothing.
  - The outbox delivery accepts each `idle` session named `flow-orchestrator`, per [Loop process](#loop-process).
- The `print` runner prints the start, send and kill commands for a human and skips a rename. It prints no Herdr command. It serves a project without Herdr.
- A runner `rename` gives the tab of a terminal a new name. The `herdr` runner reads the label `herdr.tab` with `hc get <terminal> --json`, then runs `herdr-app do tab.rename --id <tab> --name <name>`. A missing label or an error reply throws. The `tmux` runner runs `tmux rename-window -t <pane> <name>`.
- A runner start with a plain argv runs that argv in place of the `claude` command of a worker. The owner tab uses it. The `herdr` runner turns Revive auto-resume off for it too.
- A runner starts a worker with `claude [--model <workerModel>] -n <name> --settings '{"remoteControlAtStartup":false}' "<start>"`, so a worker runs without Remote Control. The orchestrator and a milestone tab start with `--remote-control <name>`. Neither relies on the `remoteControlAtStartup` user setting.
- A resume and a respawn pass the same `--model`, because a resumed session keeps its saved model.
- No project constant appears in the code or skills of either folder. Stages and roadmap releases reach the tool only through the order command, the milestone command and labels in the config.
- The lockfile names and install commands of the package manager table of `flow init` are tool facts, not project constants. The layout scan skips them.
- A project value equal to a command of the CLI usage is a tool word too. The layout scan skips it.
- Hook matchers accept `name` and `plugin:name`.
- #396 measures two facts before code rests on them. First, whether `.claude/skills/flow/` loads its skills and hooks in a main checkout session and in a worktree session. If not, the hook entries go into `.claude/settings.json` and call the hook scripts of that folder by path. Second, whether `claude --resume <id>` restores the dialog of a waiting question. If not, `flow-resume` asks the stored question again.

The mirror command of #383 publishes both folders to the plugin repository, per [Extraction](#extraction).

## Extraction

This repository is the only source of the flow. The owner chose this on 2026-12-08, per #383. The plugin repository is a one-way mirror. The mirror command of #383 publishes `tools/flow/`, `.claude/skills/flow/` and the flow agents to `plugin/` in the layout of [Plugin repository](#plugin-repository) and [CLI lookup](#cli-lookup). [Tool layout](#tool-layout) and the sections it links describe `main`. [Cutover](#cutover) records the steps that landed. The owner chose the CLI as the plugin's `bin/` on 2026-11-30, per #383. The owner named the plugin `yaao` on 2026-12-07, per #677.

### Plugin repository

- #677 created it as a private repository.
- `plugin/` is the plugin. It holds `.claude-plugin/plugin.json` with the name `yaao`, `bin/`, `lib/`, `skills/`, `hooks/` and `agents/`.
- `lib/` holds the CLI and the adapters of `tools/flow/`. They import only `node:` modules and files of `lib/`, so the copied plugin needs no package install. The schema generator `schema.mjs` imports `tools/main-module.mjs` today. #677 copies that file into the plugin repository, because other tools of this repository keep it.
- `agents/` holds the implementer, reviewer, planner and judge agents. They set neither `hooks` nor `permissionMode`, which a plugin agent ignores, per [Evidence](#evidence).
- `template/` holds the parts of [Frozen plugin parts](#frozen-plugin-parts). `copier.yml` at the root sets `_subdirectory: template`.
- The root holds `package.json`, the tests, CI and the secret scan.
- One tag marks one version of the plugin and the template.
- This repository pins no `yaao` plugin. Its sessions load the skills-directory plugin of `.claude/skills/flow/`.
- The CLI and the hooks read the project config from `yaao.config.json`.

### CLI lookup

- `bin/yaao` runs the CLI. `bin/yaao-start-issue` runs the start script.
- A plugin's `bin/` is on the PATH of the Bash tool, per [Evidence](#evidence). Plugin skills and agents call `yaao` and `yaao-start-issue` by name.
- The commands the CLI runs, such as the order command, `worktreeSetup` and `gateCommand`, inherit its PATH.
- `flowDir` leaves the schema and `yaao init`. `/yaao:setup` no longer searches for the CLI.
- `yaao init` writes no `$schema` while the repository is private, because no path or URL of `config.schema.json` resolves for an editor. `yaao doctor` checks the file.
- A session runs the plugin version it loaded, whatever its branch. So a branch cut before a CLI change still runs the installed CLI. A session that started before an update keeps the earlier version until it restarts, per [Evidence](#evidence).
- Reason: the owner chose `bin/`. A path in the plugin cache changes with each version.

### Frozen plugin parts

- #734 landed `copier.yml`, the bootstrap script in `template/` and the `board` fix of doctor in `plugin/lib/`. #735 landed the `interview` skill in `template/`. #733 closed without the rest of the template.
- `copier.yml` and `template/` stay frozen in the plugin repository, per #383. The mirror command writes only `plugin/`, so it leaves them.
- This repository ports none of `copier.yml`, `template/`, the bootstrap script and the `interview` skill. #763 ported the `board` fix and the start checks of #726 before the first mirror run, because the mirror replaces `plugin/lib/`.

### Cutover

Steps 1 to 4 landed. A plugin row landed its PR in the plugin repository. Its issue closed through [Close without a diff](../../.claude/skills/flow/skills/start-issue/SKILL.md#close-without-a-diff), as #677 did.

| Step | Repository | Work |
|---|---|---|
| 1 | plugin | #677: the moved code in the layout of [Plugin repository](#plugin-repository) and [CLI lookup](#cli-lookup), then a tag |
| 2 | plugin | #726: the start checks of [Pick](#pick) step 3 move into the tick. #763 ported them here |
| 3 | plugin | #727: the plugin guard hook and the agents. Agent text links skills through `${CLAUDE_PLUGIN_ROOT}`. The `agents.*` defaults become `yaao:<name>`. Then a tag |
| 4 | this | #728: the `yaao` entry in `.claude/marketplace`, pinned to the tag of step 3, and `enabledPlugins`. #762 removed both |
| 8 | plugin | #734: the bootstrap with the `board` fix, per [Frozen plugin parts](#frozen-plugin-parts). #763 ported the `board` fix |
| 8 | plugin | #735: the interview, per [Frozen plugin parts](#frozen-plugin-parts) |

Steps 5 to 7, #729, #733 and #736 do not run. No step removes `tools/flow/`, `.claude/skills/flow/` or `.claude/agents/` from this repository.

## Config

The flow config has layers, modelled on git config. The owner chose this on 2026-12-04. [ADR 0021](../adr/0021-flow-config-layers.md) holds the decision and the options.

| Term | Meaning |
|---|---|
| Config layer | one source of config values. A higher layer wins per key |
| Config scope | `project` or `user`. It says which layers may set a key |
| Effective config | the values of all layers merged and validated |

### Schema

One schema in `tools/flow/config.mjs` is the only list of keys. It replaces `DEFAULTS`, `PROJECT` and `HERDR`. Each key has a dotted name, such as `cost.dayLimit`, and these fields:

| Field | Value |
|---|---|
| `type` | `integer`, `string`, `relativePath`, `timeZone`, `labelMap` or a list of allowed values |
| `default` | the value without any layer. A key without a default is required |
| `min`, `max` | the range of an `integer` |
| `scope` | `project` or `user` |
| `description` | one line for `flow config show` and the command help |

- The schema drives the load validation, the defaults, `flow config show`, the command help and a JSON Schema file.
- `npm run flow:schema:generate` writes `tools/flow/config.schema.json` from the schema with no dependency. `npm run flow:schema:check` fails when the file is stale. `npm run check` runs the check.
- `flow.config.json` names the file with `$schema` for editor completion.
- The file uses JSON Schema 2020-12. It allows other keys at any depth, such as `$schema` and `emulatorPortStep`, which `tools/worktree-ports.mjs` reads.
- The loader ignores a key outside the schema at any depth, such as `cost.foo`. So an older worktree loader still loads a newer main file. `flow config show` omits such a key. `flow doctor` prints a note for it, so a typo shows. The exception is any key under `cost` in the local file, also one outside the schema. It fails the load, per [Layers](#layers).
- A `relativePath` is a non-empty relative path. A `timeZone` is a zone that `Intl.DateTimeFormat` accepts. A `labelMap` maps a non-empty label to an integer of at least 0. One layer sets the whole map, so layers do not merge its entries.
- Two rules span keys and run on the effective config. `activeGroups` is at most `slotCap`. The `herdr` runner needs `herdr.spaceLabel`.
- `activeGroups` defaults to `slotCap`. The JSON Schema states this in the description, because a JSON Schema default cannot name another key.

### Keys

| Key | Default | Range or values | Config scope |
|---|---|---|---|
| `slotCap` | 5 | at least 1 | user |
| `activeGroups` | `slotCap` | 1 to `slotCap` | user |
| `stallMinutes` | 30 | at least 1 | user |
| `ownerWaitMinutes` | 20 | at least 1 | user |
| `idleWakeMinutes` | 8 | 1 to 9 | user |
| `orchestratorWindow` | 150000 | at least 1 | user |
| `loginWarnHours` | 24 | at least 1 | user |
| `cost.runLimit` | 1 | at least 1 | user |
| `cost.dayLimit` | 10 | at least 1 | user |
| `cost.timeZone` | `UTC` | a time zone | user |
| `adapters.runner` | `print` | `herdr`, `tmux`, `print` | user |
| `herdr.spaceLabel` | none, required with the `herdr` runner | a string | user |
| `stateDir` | `flow` | a relative path | project |
| `maxTurns` | 200 | at least 1 | project |
| `startCommand` | `/flow:start-issue` | a string | project |
| `workerModel` | none, the user's default model | a model alias or name | project |
| `cost.ledgers` | `ledgers` | a relative path | project |
| `adapters.tracker` | `github` | `github` | project |
| `adapters.sessions` | `claude-agents` | `claude-agents` | project |
| `agents.implementer`, `agents.reviewer`, `agents.planJudge` | `implementer`, `reviewer`, `judge` | a string | project |
| `labels.parked`, `labels.question`, `labels.priority` | required | a string | project |
| `labels.planning` | none, no planning issues | a string | project |
| `labels.ownerSteps` | none, no owner steps entries | a string | project |
| `labelCaps` | none, no caps | each value at least 0. A value of 0 starts no issue of the label | project |
| `trustedBotId` | none, no bot issue starts | at least 1 | project |
| `board.statusField`, `board.inProgress` | required | a string | project |
| `baseRef`, `lockfile`, `questionSkill`, `commitSkill`, `flowDir` | required | a string | project |
| `worktreeSetup`, `orderCommand`, `milestoneCommand`, `gateCommand`, `installCommand`, `mainCheckCommand` | required | a string | project |
| `planDir` | required | a relative path | project |
| `ownerQueue.pullRequestHours` | 24 | at least 1 | user |
| `ownerQueue.digestHour` | 9 | 0 to 23 | user |
| `ownerQueue.deployWorkflow` | none, no deploy entries | a string | project |

A key that names a command, a skill, an agent, a model, a tracker label, a board field, a tracker workflow, a tracker account, a path, a ref or the tracker has project scope. Such a value runs code or decides an unattended merge, so it changes only by a reviewed PR. The owner chose Sonnet as `workerModel` of this repository on 2026-12-08. `maxTurns` has project scope because a hook reads it. A key that maps a tracker label to a capacity has project scope, because it names a tracker label. A key that sets a capacity, a wait, an hour of the day, a spend limit, the time zone of the spend day or a runner setting has user scope.

### Layers

| Layer | File | Tracked | May set |
|---|---|---|---|
| defaults | the schema | yes | every key |
| project | `flow.config.json` of the main checkout, or the `--config` path | yes, changed by a PR | every key |
| user | `$XDG_CONFIG_HOME/flow/config.json`, default `~/.config/flow/config.json` | no | user-scope keys |
| local | `config.json` in the flow state dir under the git common dir | no | user-scope keys outside `cost` |

- The layers apply in the table order. A higher layer wins per leaf key. Objects merge per leaf.
- Each layer file is a JSON object nested like `flow.config.json`. A missing file is an empty layer.
- A user-scope key in the project file is the team default. A user or a clone overrides it.
- A project-scope key in a user or local file fails the load. The error names the file, the key and `flow config set --project`.
- An error names the file and the key. An error of a rule that spans keys names each key with its value and layer.
- The local file lies under `stateDir`, so the load reads `stateDir` from the defaults and the project file first.
- The loader takes the three file paths as arguments. The CLI derives the user path from `XDG_CONFIG_HOME`, else from `HOME`, of its env. A test sets `XDG_CONFIG_HOME` to a temp folder and never reads the real user file.
- Every key a hook reads has project scope: `stateDir`, `labels.question`, `maxTurns` and `planDir`. A hook reads only `flow.config.json` of the main checkout, the parent of the git common dir. Without `--config` it still gets the effective value. With `--config` a hook and the CLI can differ on these four keys. A `--config` path never reaches a hook. A test fails when a hook reads a user-scope key, or when a hook default differs from the schema default.
- A command that can write the git common dir can write the local file, also inside the sandbox. So any key under `cost` in the local file fails the load, also one outside the schema. A caller sets the user file path through its env, also inside the sandbox. So a `cost` limit in the user file binds only a caller that follows the flow, like `--owner-approved` of [Cost guard](#cost-guard). The console spend limit of [ADR 0008](../adr/0008-claude-api-cost-guards.md) stays the backstop for guard error. [ADR 0021](../adr/0021-flow-config-layers.md) records this bound.
- `tools/worktree-ports.mjs` reads `slotCap` and `stateDir` through the loader.

### Config command

- `flow config show` prints one line per key: `<key> <value> <layer> <config scope> <description>`. The value is JSON.
- `flow config show --json` prints `{ files, keys, values }`. `files` holds the path of each layer file and whether it exists. `keys` holds one `{ key, value, layer, scope, default, description }` per schema key in schema order. `values` holds the effective config, nested like `flow.config.json`.
- `flow config set <key> <value> --user|--local|--project` parses the value by the key type, validates the effective config with it and writes the file of that layer. One layer flag is required. A refused value leaves the file unchanged.
- `set` refuses a value that adds a load error. An error that existed before does not block `set` or `unset`, so either can fix it.
- `--user` and `--local` refuse a project-scope key and name `--project`.
- `--project` writes `flow.config.json` of the current checkout. It validates with that file as the project layer. It refuses on the branch of `baseRef`. It prints `flow.config.json changed: the change needs a PR`. `flow config show` reads the file of the main checkout, so it shows the new value after the merge.
- `flow config unset <key> --user|--local|--project` removes the key from that file. It removes an object left empty, and a user or local file left empty.
- A write goes to a temp file and then a rename. It keeps the other keys in their order and writes JSON with 2 spaces.
- `flow config` without a subcommand prints the usage and every key with its type, default, range, config scope and description.
- A Bash sandbox can block the write of the user file. `set --user` then runs outside the sandbox.
- The `/flow:config` skill wraps these commands. It shows the effective config and runs `set` or `unset` for the owner. It changes a project-scope key only on a branch.

### Readers

- Every CLI command reads the effective config through the one loader of `tools/flow/config.mjs`.
- `flow status --json` reports the effective `slotCap`.
- Three readers are exempt. A hook reads the project file, per [Layers](#layers). `tools/worktree-ports.mjs` imports the loader and reads its own non-schema key `emulatorPortStep` from the project file. A skill reads `flowDir` from the project file to find the CLI.
- Every other process outside the CLI, such as the orchestrator or a status view, reads the config only through `flow config show --json`. It never reads a layer file.

### Setup

`flow init` writes or completes `flow.config.json`. The `/flow:setup` skill wraps it.

| Key | Detection |
|---|---|
| `baseRef` | `git symbolic-ref --short refs/remotes/origin/HEAD`, such as `origin/main` |
| `adapters.tracker` | `github` when the host of the `origin` URL is `github.com`. An SSH host alias resolves to its real host through `ssh -G <host>`. Another host fails `flow init` with `no tracker adapter for <host>` |
| `lockfile` | the first that exists of `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` and `bun.lock`. It names the package manager `<pm>` |
| `installCommand` | `npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable` or `bun install --frozen-lockfile`, by the lockfile |
| `worktreeSetup` | the `installCommand` |
| `mainCheckCommand` | `<pm> run check` when `package.json` has a `check` script, else `<pm> run test` when it has a `test` script |
| `gateCommand` | `<pm> run gate` when `package.json` has a `gate` script, else the `mainCheckCommand` |
| `flowDir` | the folder of the running CLI, relative to the root, when it lies inside the root |

- `flow init --dry-run` prints the file it would write. Then it prints one `missing <key> <description>` line per required key without a value.
- `flow init [<key>=<value>...]` writes the file. A given value wins over a detected one. A required key without a value does not stop the write. After the `written` line it prints one `missing <key> <description>` line per such key. `/flow:setup` asks for them later.
- It writes `$schema`, each required key and each other key whose value differs from its default. `$schema` holds the path of `config.schema.json` relative to the root. For a plugin install, #677 drops `$schema`, per [CLI lookup](#cli-lookup).
- It keeps every key of an existing `flow.config.json` and adds only the missing keys.
- `/flow:setup` runs the dry run and asks the owner only for the `missing` keys. Then it runs `flow init` with the answers, then `flow doctor`.
- `/flow:setup --yes [<key>=<value>...]` runs `flow init` with the detected and the given values and asks nothing. A `missing` line of the dry run stops it before `flow init` runs. The labels, the board keys, `orderCommand`, `milestoneCommand`, `planDir`, `questionSkill` and `commitSkill` have no default and no detection. So on a new project `--yes` needs them as arguments.
- Bootstrap passes the label names as `labels.<role>=<name>` arguments of `flow init`. The write keeps them while the other required keys are missing.
- The skill suggests no label, command or path of its own.

### Doctor

`flow doctor` checks the effective config against the environment. It changes nothing. It loads every layer without stopping at the first error, so each failed rule prints its own line.

| Check | Pass | Fix |
|---|---|---|
| `config` | every layer file parses and every key is valid | none. The line names the file and the key |
| `groups` | `activeGroups` is at most `slotCap` | none. The line names both keys with value and layer |
| `labels` | each `labels.*` value exists in the tracker | the tracker adapter creates the label with the description of its key |
| `board` | `board.statusField` exists with the option `board.inProgress` | the tracker adapter adds the missing option to the field, or creates the single select field with that option. No fix for a field that is not single select, or for a missing field when `board.inProgress` holds a comma |
| `baseRef` | `git rev-parse --verify <baseRef>` exits 0 | `git fetch` of the remote that `baseRef` names |
| `lockfile` | the `lockfile` exists in the root | none |
| `commands` | `sh -n -c` accepts each of `worktreeSetup`, `orderCommand`, `gateCommand`, `installCommand` and `mainCheckCommand`. Each `<pm> run <script>` in them names a script of `package.json`. `-w <dir>`, `--workspace <dir>` and `--workspace=<dir>` select `<root>/<dir>/package.json`. A workspace given by name fails and names the missing file | none |
| `skills` | `startCommand`, `milestoneCommand`, `questionSkill` and `commitSkill` each name a skill of the project, of the flow plugin or of the user skills folder `~/.claude/skills` | none |
| `runner` | `herdr`: `hc --version` and `herdr-app --version` exit 0. `tmux`: `tmux -V` exits 0. `print`: always | none |
| `tracker` | the tracker adapter reads the repository | none |
| `sessions` | `claude agents --json` lists the caller's own session | none. It runs outside the sandbox |

- Each check prints `ok <check>` or `fail <check> <cause>`. A failed check with a fix adds `fix <command>`.
- A key outside the schema at any depth prints `note unknown key <dotted key>`, such as `note unknown key cost.foo`.
- `flow doctor` exits 1 when a check fails.
- `flow doctor --fix <check>` runs the fix of one failed check. The caller confirms first. `/flow:setup` asks the owner. A person types the command.

## Tests

Each bullet ships with the issue of its section.

- Pick: with `slotCap` slots held, `tick` starts nothing. After a release it starts the next issue by priority. An owner session without a slot blocks a conflicting start and is not counted. It never blocks a `priority` issue. With an unchanged pick key, a candidate with a `skip` log entry prints `kept` and not `candidate`. A change of the key prints `candidate` again and logs `pick-reset` with the changed parts. A skip older than `stallMinutes` prints `candidate` again under the same key and logs no `pick-reset`.
  - Label cap: with `labelCaps` of `tooling` 1, a slot record of the label, a queued one or one of a `priority` issue uses the room. Of three `tooling` candidates and three free slots, one prints and starts beside two issues of another label. The capped issues print no `candidate` line and keep their place for the tick after the slot record goes. A capped queued issue prints `queued <N> cap tooling` and no `candidate` line, also under `STOP` or a pause. A due lost claim with no room prints no `resume` line and keeps `lost`. With a full cap, a due lost claim that the pause allows prints its `resume` line. The issue a pause allows takes the room before a queued issue of the label. Two capped labels give one `cap <label>` entry each, in walk order, and the cause names the first full label in `labelCaps` order. `next.skipped` lists the `cap` entries before the causes of the order command and keeps `slotCap` + 2 entries in all. A held issue that the cap stops gets one `push held #<N> cannot start: cap tooling` per hold, also a held due claim. A capped group gives its turn to another group. An issue of a waiting group takes no room. The next issue of the label in a turn group then prints its `candidate` line and gets no `cap` entry. Two waiting groups of the label each print a `wait group` line. A held issue of a waiting group gives no cap push to the held issue of the turn group, and the turn is logged once. A skipped candidate of the label prints `kept` and no other issue of the label prints `candidate`. A config without `labelCaps` caps nothing. `status` prints `skip #<N> cap <label>`, and `status --json` lists the entry in `next.skipped`.
  - A hold prints `wait hold` and a `candidate` line only for a held issue and the issue a pause allows. It still prints a respawn and a nudge for a slot outside the hold. A changed hold changes the pick key.
  - A hold lifts with one `push` line when every held issue is closed, one of them as not planned, or released without a merge. A release before the hold, a merged release or a slot held again keeps it. A held issue that cannot start gets one `push` line per hold.
  - `hold` and `hold clear` write and remove `HOLD`. `status` prints the hold line. `release` logs `merged` or `without a merge`. A claim that reaps a slot record in `merged` logs `merged`, and `unclaim` then returns the issue. A reap in another phase logs no `release`. `watch` reports a hold written, changed and removed.
  - A queue entry prints its `candidate` line before a `priority` issue. A queued issue outside the order output prints a `candidate` line. A blocked queued issue prints a `queued` line and holds no slot. A queued issue in the order output gets the queue checks too. A slotted or closed entry leaves `QUEUE` and logs `queue-rm`. With one free slot, a held-back queued candidate prints `kept` and stays in `QUEUE`. A later ready candidate of another group prints `candidate`.
  - The order command lists harness issues, then stage issues, then backlog issues. With three free slots, one harness group and two stage groups, a tick starts one issue of each, the harness group first. With one free slot, every harness and stage issue blocked or held back and a backlog issue without a blocker, a tick prints a `candidate` line for that backlog issue. With one free slot, a backlog issue that takes the home slot of its group prints before a harness issue that borrows a slot for a group that holds one.
  - Each open issue that fails step 3 gets its first cause in `skipped`. An issue with the question label is skipped. An order-listed issue that fails a start check prints no `candidate` line and stores the cause of the tick. A parent stores none. A held order-listed issue with an open blocker gets `push held #<N> cannot start: blocked`.
  - An issue by a non-collaborator prints no `candidate` line and gets the cause `author NONE`. A missing role gets `author unknown`. A queued one prints `queued <N> author NONE`. A comment by a non-collaborator leaves the scope hash unchanged. A comment by the owner that starts with `Upkeep: ` leaves it unchanged, and one without that prefix changes it. The roles of the Issue read command equal the role list of the code. The start script refuses an issue by a non-collaborator with `author NONE` and leaves no slot record and no write. It refuses an issue with no role with `author unknown`. `flow start` refuses an issue by a non-collaborator with `issue <N>: author NONE` and leaves no slot record, no printed line and no log entry. It refuses an open issue with no role with `issue <N>: author unknown`. It refuses a closed issue with `issue <N> is CLOSED` and reads no role. A dry run of `flow start` reads no issue and no role.
  - Trusted bot: an order-listed issue with the role `NONE` whose issue author has the GitHub account id `trustedBotId` and the type `Bot` prints a `candidate` line and gets no skip. The same id with the type `User` and a pull request of the bot get no bot role. One of another bot prints none and gets `author NONE` or `author CONTRIBUTOR`. A queued one outside the order output prints `candidate <N> queued`, and one of another bot prints `queued <N> author NONE`. Without the key the bot issue gets `author NONE`. The order command keeps a trusted bot issue startable. A comment with the association `NONE` leaves the scope hash unchanged with the key set. The start script starts an issue of the trusted bot, and `flow start` reserves its slot record.
  - `queue add`, `queue add --first` and `queue rm` write, reorder and remove `QUEUE`, and each logs a line. `status` prints the queue line, and none for an empty queue. `queue list` throws the usage. `watch` reports a queue written, changed and removed.
  - Stage planning: the order command lists a `spec` step whose milestone holds no open issue with `labels.planning` in `planning`. An open labelled issue in that milestone gives no entry. A closed one gives the entry. A `close` step and a config without the key give none. A tick with an entry and a free slot prints `plan spec <milestone>` right after the `open-milestone` lines. `STOP`, a pause or a hold prints none. A queue entry with the planning label prints its `candidate` line with the label in brackets.
  - `flow plan` creates one issue with the milestone and the label. It creates a missing label first, with its description. A second call with an open issue of that title, label and milestone creates nothing and logs `exists`. A same-title issue without the label, in another milestone or with none does not stop the create. A dry run writes nothing. It refuses without the key, under `STOP` and under a pause. A later `start` of the new issue claims a slot and launches the `startCommand` with its number.
  - Groups: the sub-issues of one parent form one group, and an issue without a parent forms a group of one. With `activeGroups` 2 and three groups with a ready issue, two hold a turn and the third prints `wait group`. It gets a turn once a turn group has no ready issue and no slot record. Of two waiting groups, the one with the earlier first ready issue gets the turn. Each turn group starts one issue before any group starts a second. A freed borrowed slot goes to a turn group without a slot record. A group that released its only slot and has a ready issue starts after a turn group that held no slot longer. A second slot goes to the group with the fewest slot records. A group with a stored question borrows nothing. A turn group whose ready issues are all skipped by step 5 or `kept` blocks no borrow. It keeps its turn while it holds a slot record or no waiting group has an unskipped ready issue. Otherwise it hands its turn to the first such waiting group, and the heir prints its `candidate` line also after a worker edit resets the pick key. With `slotCap` 3, `activeGroups` 3, two turn groups with a slot record, one turn group with only skipped issues and a waiting group with one unskipped issue, the tick logs `turn` `end` and `start` and prints the heir's issue as `candidate`. Two skipped-only groups and one waiting heir hand over one turn. Two heirs take both turns, the later group in the order command first. A pause ends no turn. Under `STOP` or a pause, a turn group with only skipped issues and no slot record hands its turn to no waiting group. A kept group, such as the group of the issue a pause allows, hands its turn to none either. The issue a pause allows starts with no turn and counts for no group. A queued or `priority` issue starts before any group and keeps no turn. A blocker in another group gives no turn. The ready issues of turn groups print `home #<P>` and `borrow #<P>` lines, and a group with a further ready issue cut from the top candidates prints one `next #<P>` line. The issue of a `next` line and each further ready issue of a turn group are part of the pick key. A skipped `home #<P>` line makes the first later line of `#<P>` start in its place, a `borrow #<P>` line before the `next #<P>` line. With no startable stand-in, no `borrow` line of another group starts in that wake. A resumed orphan keeps its group and turn. `status` prints the group lines. A config with `activeGroups` above `slotCap` fails to load.
  - Lost claims: a claim first seen in a tick prints no line and stores `lost` with the tick time. One first seen exactly `stallMinutes` ago prints none. One first seen a minute earlier prints `candidate <N> resume [] <title>` before the other candidates, and `next` names it with the rule `resume`. A live session in the worktree, a slot record of the issue, the parked label and an open blocker print no line and drop the entry. `STOP`, a full cap, a pause that allows another issue and a hold without the issue print no line and keep the entry. The issue a pause allows prints its line. With one free slot, two due claims print one line. A resumed claim with a stored question holds back a due claim with the question label and not one without it. Two due claims with the question label print one line, for the lower issue. A resumed claim without a question and an ordinary slot record with a question hold back no claim. A held due claim prints its line and gets no cannot-start push. The unknown and the block returns keep `lost` unchanged. Through the CLI, the first tick stores `lost` only for the assigned issue whose worktree exists and prints no line. A tick more than `stallMinutes` later prints its line.
  - Owner wait: an answered wait record prints its resume line before a due lost claim and a queued issue, `next` names it with the rule `resume`, and two of them print in `answerAt` order. It prints none with no free slot, under `STOP`, under a pause for another issue, without a worktree or beside its live session. It prints one for the issue a pause allows, during a hold without the issue and with its label capped at 0, and it takes no second room. An unanswered wait record of a label capped at 1 leaves no room for a ready issue or a due lost claim of the label. An issue with a wait record is no lost claim and no owner action.
- Proposal: an assigned issue that blocks one issue directly and two through a chain is an owner action of 3. The question label counts, with or without a slot record. An assigned issue with no slot record that blocks nothing is an owner action of 0. An assigned issue that holds a slot record does not count. An assigned issue with an open blocker does not count until the blocker closes. A question issue with an open blocker counts. Two owner actions sort by count, then by number. A cycle of blockers ends. A tick under an open block gives no owner actions and keeps the stored ones. A tick and then `status` prints `owner #<N> blocks 3 <title>`, and `status --json` lists it. Without an owner action neither shows one.
  - Owner steps: with `labels.ownerSteps` set, an issue with that label and no open blocker is an owner action. One with an open blocker, one with a slot record and one with the parked label are not. Without the key the label adds nothing and the assigned and question entries stay.
  - Parked: an open parked issue prints `parked #<N> <title>` and `status --json` lists it in `parked`. It is no owner action, also with an assignee, the question label or the owner steps label. The lines come after the approval lines and before the proposal lines. A tick under an open block keeps the stored parked issues. Without a parked issue neither shows one.
  - The first tick with a free slot and no ready issue prints one `propose` line, logs `propose` and prints no `push` line. The next tick of the spell within `stallMinutes` of the last `propose` entry prints none. A later tick prints it again. A `proposal` or `propose-refused` entry since the spell start stops the reprint. A tick with a ready issue ends the spell, and the next empty tick prints `propose` again. `STOP`, a pause or a hold prints none. A conflict-held issue that turns from `candidate` to `kept` and back across pick key changes prints one `propose` line. A free slot whose candidates all have a skip prints `propose` with one `skipped #<N> <reason>` part per skip. A pick reset in each wake prints one `propose` line and keeps the spell. A skip that expires in an open spell prints `candidate` and keeps the spell. A slot record claimed after the spell start ends the spell, and the next empty tick prints `propose` again. A `start` or `resume-claim` entry after the spell start ends the spell when its slot record is gone. The next empty tick prints `propose` again. Such an entry before the spell start keeps it. An unskipped ready issue beside a skipped one ends the spell. Turn groups that all hold a slot record and have only skipped issues, beside a waiting group with an unskipped issue, print `propose`. Turn groups with only skipped issues and no slot record hand their turn to that waiting group instead, which prints `candidate`. Every issue skipped, the waiting group's too, prints `propose`. A waiting group's issue starts no spell while a turn group has no ready issue. An old `emptyQueue` notice is dropped.
  - `flow propose` stores `proposal.json`, logs `proposal` and prints the push line with both criteria, and `unblock none` for an empty list. After a `propose` entry with skips, the line and the `proposal` reason end with its skip part. A second proposal in one spell refuses. It refuses without a spell, without `unblock`, with 4 value entries, with two empty lists, with a two-line reason and with an issue that is not open. `status` prints the proposal lines after the owner line, and `status --json` holds `proposal`. A claim of a new issue removes `proposal.json`. A claim of an issue that holds a slot record keeps it.
  - A slot record of a planning issue with a stored question is one open approval. Without the question or without the label it is none. `status` prints the approval line, and `status --json` holds `approvals`. A tick under an open block keeps the stored approvals.
- Owner queue: a tick state with an owner-steps issue and no blocker, an open PR on no slot branch past `ownerQueue.pullRequestHours` and a failed deploy job gives three entries in the order of [Owner queue](#owner-queue). A younger PR and a PR on a slot branch give none. A PR of a fork past the wait gives one entry with `review or close the PR of a fork` and no title. A PR of a fork on the branch of a slot record or of a wait record gives an entry, and a PR of this repository on that branch gives none. A younger PR of a fork gives none. The tracker adapter marks an open PR whose head is in another repository. An issue that is an approval, a stored question and a question-labelled owner action gives one `approval` entry. The title of an owner action, of an approval and of a parked issue with a line break is listed without it. A later run that completes the failed job with `success` clears the failure. A later run that skips it, and a run that left the 20 runs, keep it. A re-run outside the 20 runs that succeeds clears it through the read by run id. With 8 uncached runs one tick reads 5 and the next reads 3. A throwing run read throws the tick and writes no state file. Without `ownerQueue.deployWorkflow` no run is read.
  - Failed checks: a PR with a failed check gives no entry, drops its first-seen time and is named in `failedPulls`. A red PR on a slot branch or younger than the wait is not named. A title and a check name with a line break are named without it. A red PR of a fork is named with the title `PR of a fork` and the count of its failed checks. A PR with an unfinished check keeps a stored entry and gets no new one. Once its checks pass it gets an entry and one `push owner` line. The tracker adapter takes the newest run of a check, and a run with no `startedAt` as the oldest. A tick and then `status` prints the `pr` line after the `parked` lines and before the `proposal` lines. An open block keeps the line. Passed checks remove it.
  - `renderOwner` of the stored facts after that tick gives the three lines in order. With no entry it gives `owner queue empty`.
  - The owner watch loop with a fake read and sleep: the first round prints the clear and the queue lines and renames to `owner 2`. An unchanged text prints and renames nothing. A changed text with the same count reprints and does not rename. A drop to 0 reprints `owner queue empty` and renames to `owner 0`. A missing file prints `owner queue empty`. A rename that fails twice with one message warns once and renames once it succeeds. A new failure message warns again. Without a rename it never renames or warns.
  - `flow owner` with the `herdr` runner stores its pid in `owner-watch.json`, prints the stored queue and renames its tab through the writing exec of the CLI. The usage lists `owner` with no flag, and `owner --watch` throws the usage.
  - A first tick with two entries prints no `push owner` line. A next tick with one new `action` and one new `pr` entry prints two and logs two `push` entries. A third tick prints none. A new `question` entry prints none. A PR title with a line break stays on one `push owner` line, and its entry and its `push` log entry hold no line break. A carriage return, a line separator, a tab and a carriage return with a line feed in a PR title each become one space. At 08:59 in `Europe/Berlin` no digest prints, at 09:00 one prints, at 09:30 none prints and at 09:00 the next day one prints. An empty queue prints none. A digest names each entry with its title, in queue order, split by `; `. A digest that would reach 200 characters ends with `and <k> more`. A single entry that does not fit is cut with `...` and keeps that count. `digestHour` 24 and `pullRequestHours` 0 fail the config load, and `deployWorkflow` in a user file fails as a project-scope key.
- Unclaim: the test `unclaim returns a released issue with steps and a merged first PR to the pick` clears the board status, then removes the assignee, logs one `unclaim` entry and prints `unclaimed #<N>`. After it the issue passes the claimed and assigned checks of the pick and the assignee check of the claim. A board item at another status keeps its status. An unassigned issue gets only the clear. A closed issue, another assignee, a slot record, a carried branch, no merged release and a newest release without a merge each refuse with no tracker write and no log entry. A board without the status field refuses with no tracker write and no log entry, and the issue keeps its assignee. With a read injected and no write it refuses with `read-only:`.
- Escalate: `flow ask` writes the slot record, the label and the log line, and the tick prints one `question` line for it. `flow answer` sends the text of its file on one line and clears the question and the label. It sends when the foreground of the slot terminal is a session of a worktree of the issue or the parent of one, also a second session of that worktree and a session of the second of two worktrees of the issue. With another foreground or none it fails, sends nothing, keeps the question and the label and logs nothing. It fails the same way for a slot record whose `sessionId` and branch name another live session, and for an issue with no worktree. `flow release` removes the question label. On an open issue with a worktree whose slot record stores a question it keeps it. Without a worktree it removes it. On an open issue with a worktree whose resumed claim stores no question yet it keeps it. On a closed issue it removes it, also for a resumed claim. A claim that reaps the slot record of a closed issue removes it, and the record of an open issue keeps it. A failing label read still returns the claim. The hook denies AskUserQuestion in a session that holds a slot. A worker start carries no Remote Control. A worker start, a respawn, a resume-claim and a resume carry `--model` with `workerModel`, and none without it. `flow next <N>` prints the stored question as one `question` line, and `question <N>` throws the usage. A probe worker question reaches the owner's phone through the orchestrator. A probe worker that waits for a background agent ends turns and sends no push. A test fails when a hook and the CLI disagree on the slot record format.
  - Owner wait: with the default `ownerWaitMinutes`, a slot record with an asked question and an idle session is due at 21 minutes and not at 20. An orphan is due. A `busy` or `waiting` session, a question not printed yet, `STOP`, an open block and an unknown session state are not. Through the CLI, the move writes the wait record under the state home, logs `owner-wait` and no `release`, keeps the hold and prints `close-tab`. The move drops `answer` and `answerAt` of the slot record. The wait record prints its `question` line again after `stallMinutes` and is an owner queue `question` entry since its `questionAt`. `flow answer` of a wait record stores the answer under the state home and sends nothing, and `flow next` then prints `answer` and no `question` line.
  - A wait record file under the git common dir is read by nothing. `flow next` and `flow answer` fail with `slot of issue <N> is not held`. The tick prints no `resume` line for it. `resume-claim` starts a plain resumed claim with no answer in the prompt. The deferral check of `flow ask` ignores it. `flow answer` and `resume-claim` leave the file unchanged.
  - Without a state home a wait write throws and stores nothing, the move keeps the slot record, and `flow next` and `flow answer` find no wait record.
- Watch: a fixture worker that stalls gets one nudge, then an owner question. `flow nudge` sends and counts the nudge when the foreground of the slot terminal is a session of a worktree of the issue or the parent of one, also a second session of that worktree and a session of the second of two worktrees of the issue. With another foreground or none it sends nothing, counts the nudge and logs `nudge-refused`, and the next tick prints no `nudge` line for the issue. A slot record whose `sessionId` and branch name another live session is refused. An issue with no worktree is matched by the tab name of the slot branch. A dry run of a refused nudge changes no slot record. With an unknown session state `flow nudge` fails and counts nothing. A busy worker with a stale heartbeat gets an owner question. A busy worker with a stale heartbeat and a phase change within `stallMinutes` gets none. A busy `pr-open` worker gets none up to 2 × `stallMinutes` and one after. A `waiting` worker with a stale heartbeat gets one owner question per wait. A fresh `waiting` session ends `watch` only while `STOP` exists, its finish is not yet pushed and no slot session is `busy`. A stored question that is not asked yet ends it. An idle worker with a stored question gets no nudge. `watch` prints the tick lines after an event and the event alone after a quiet tick. `watch` holds the `watch` lock during its tick and saves its printed lines with its pid. A watch whose `watch.json` is removed or replaced during its wait runs no tick and prints nothing. `watch moved` during the wait of a watch prints `running`. It prints the saved lines of an ended watch once, and nothing for an ended watch with no saved lines or no record. A watch whose wait finds no own session, whose tick prints only `unknown`, or whose tick throws exits other than 0, and `watch moved` prints `unknown`, `unknown` or `failed <message>` once. Another `watch` argument throws the usage.
- Loop process: a test fails when a word of the tick has no handler. Each process line runs its exact `flow` argv, and a quoted reason with spaces stays one argument. Through the CLI, an issue title with a line break stays on one `candidate` line. Every child call holds the `--config` of the loop, or none without one. A refused `candidate <N> resume` gets `start-refused`. A judge call that fails starts nothing, and the next wake judges again and starts the free candidate. A candidate wake runs the two export commands in one new folder under the system temp folder. It asks in `tree/` with `evidence/` added and names only files of `evidence/`. The folder exists during the call and is gone after the wake, also after a call that throws. A failed export command asks nothing and starts nothing. The status and diff reads of the tick and the open diff read of a candidate wake pass `--ignore-submodules=all` and `-c core.fsmonitor=false`. The open diff read also passes `--no-ext-diff` and `--no-textconv`. The HEAD read of the tick passes `-c core.fsmonitor=false`. Each of these reads exits 0 in a temp git repository with a nested repository entry. An upkeep wake asks in `evidence/`. A judge run leaves no evidence file in the flow state folder. The start rules cover the free slots, the stand-ins, a bad branch name and a `next` line that never starts alone. A `depends` verdict links with the fixed text and notes the reason of the judge. A refused link writes no `depends` note. An empty reason of the judge is noted as `-`, in the `skip` note and in the `depends` note. The upkeep and proposal paths cover each refusal and retry. `titles.json`, `open-issues.json` and `status.json` hold the entries of a collaborator and of the trusted bot and none of another author. A `status.json` entry with no issue number stays, and one with no role goes. The `next` pick of `status.json` holds no `issue` and no `title` for an issue of another author, and keeps both for an issue of a collaborator. A failed list read writes `[]`. A status output that is no JSON object asks nothing. Unread roles ask nothing, and the upkeep path notes them. The upkeep input holds the `Parked label:` line. The outbox sends only to an `idle` session, survives a restart and forwards an `unknown` or failure line once. It sends when the foreground of the stored terminal is the parent of the session `flow-orchestrator`. When the stored terminal runs another process or none, the loop sends nothing, keeps the outbox and logs `forward-failed`. The loop reads and writes the outbox under the state home. It ignores an `outbox.json` under the git common dir and writes none there. `flow loop` refuses to start without a state home and writes no `loop.json`. `flow loop` refuses a second run while the pid of `loop.json` runs and replaces a dead pid. A failing child command logs `flow-failed`. A 5xx failure is forwarded on the third failed wake in a row, any other failure on the first. A runner failure is forwarded on the second failed wake in a row and once per spell. A refusal by a flow rule forwards nothing. A manual run with a probe state folder and no model session handles a `close-tab` line.
- Upkeep: the pure check reads `## Depends on` and `### Depends on` items and ignores `- none`, a closed number, the issue itself and an item under a later heading. A missing link gives one fix, and a number listed twice gives one. The key before the fix equals the key after it. A parked issue with only a closed blocker gets `stale-park`. A closed parent gets `closed-parent` and a blocker cycle gets `cycle`. A stored `cycle` finding goes once another issue drops its link. An item that would close a cycle gets no fix until another issue drops its link, and an item outside the cycle gets its fix. A stored entry with another scope hash gets `scope`. A first run seeds with no `scope` and no `new` finding. A new issue and a released issue next to stored entries get `new` once and no `scope` finding. A slotted issue gets no fix and no entry. With the collaborators given, an issue outside them that would get `stale-park`, `scope`, `new`, `closed-parent` or `cycle` gets an entry with no finding and prints no line. An issue inside them keeps its finding. A stored entry with findings and an unchanged key of an issue outside them comes back with no finding. Without the collaborators no issue is left out. Through the CLI, an issue with an item and no link gets the link, one comment and one `upkeep` log entry in one tick. The tick prints `upkeep <count>`. A second tick with the post-fix data, and one with the pre-fix data, make no write call, add no log entry, keep the inode of `upkeep.json` and print no `upkeep` line. A parked issue with only a closed blocker stores one finding, and `flow upkeep` prints it. A flagged issue whose author is no collaborator prints no line in `flow upkeep`, also an issue of the trusted bot. A flagged issue of the owner prints its line. An open block, an unknown session state, a slotted issue and an issue whose author is no collaborator write nothing, also an issue of the trusted bot. A gh failure in a fix throws the tick. It keeps the log entry of each completed fix and changes no other state file. A `cli` call with a read injected and no write refuses a fix with `read-only:`.
  - Verdicts: an unchanged key keeps `judged`, a new key equal to it carries it and another new key drops it. `flow upkeep` prints no line of a judged entry. The keys of the open issues equal the stored keys of the plan. The cycle check finds a direct cycle, a cycle of three issues and a cycle that a body item closes, and no cycle through a closed blocker or along a chain. `upkeepBatch` holds the key of each entry that prints a line. The shape check accepts each action and an empty `verdicts` list. It rejects a missing or non-list `verdicts`, an issue outside the batch, an unknown action, a `link` with no blocker, a blocker on another action, and an empty or multi-line evidence. The usage lists the `link` and `apply` forms.
  - `flow upkeep link` writes the link, then the comment, then one log entry. An existing link prints and writes nothing. A cycle, a self-link, a closed blocker and a closed issue refuse with exit 1 and write nothing. A failed gh write throws and logs nothing. A missing argument, a bad number or a blank reason throws the usage.
  - `flow upkeep apply` writes a link, an unpark and a keep, each write with one comment and one log entry. A `park` and an `unpark` write the fixed comments, and the evidence of the verdict goes only to the log. The next tick counts the written issues, `flow upkeep` prints nothing and a further tick is silent. A key change on another issue prints `upkeep 1`, and `flow upkeep` prints only its findings. A `park` add is not flagged again. A batch issue with no verdict logs `no verdict`. An empty `verdicts` list marks each batch issue judged. A second apply of one file refuses each verdict as `judged` and writes nothing. An existing link or label makes no gh write, logs one `keep` entry and marks the issue judged. A quote absent from the body, a quote that lacks `#<M>` or names a longer number, a closed blocker, a second link that closes a cycle, a slotted issue, a non-collaborator author and a duplicate verdict are refused. A `keep` skips the author check. A verdict for an issue that lost its findings after `flow upkeep` is refused as `not flagged` and stays unjudged. An issue flagged after `flow upkeep` stays printed. A change after `flow upkeep` refuses a verdict or a missing verdict as `changed`. With a tick before `apply` the issue stays unjudged. Without one it is judged with the batch key, and the next tick prints the new findings. A tick inside a gh write of `apply` stores the post-write key, and `apply` still marks it judged. An apply with no batch exits 1 with `no upkeep batch`. A bad shape, an unlisted issue and non-JSON text exit 1 with the shape message and write nothing. `--dry-run` leaves the writes, `log.jsonl` and `upkeep.json` unchanged, also for an existing link. A tick with a fix keeps a `judged` value that an apply wrote during the fix, and carries one written for the new key.
- Freshness: a backticked path loses its `:<line>`, `:<line>-<line>` and `#anchor` suffix. A command, a skill name, a prefix, a pathspec, a name, an absolute path and a parent path give no path. Names come only from `Scope` and `Done when` at heading level 2 or 3. A token with a space, a slash or a colon is no name. The since time is the creation time, or the time of the newest update comment.
  - A name present at the base and absent on `baseRef` prints its `gone` line with the removing commit, or `-`, and `verdict update`. A later commit that changes a longer name is skipped. A name absent at the base, or present at both, prints none. An empty base reads no grep. A grep failure other than exit 1 throws. No evidence prints exactly the `since` and `verdict current` lines. A commit line alone, or a later issue of the milestone alone, gives `verdict judge`. The issue itself and a later issue with no milestone and no shared label print no line. In a temp git repository, the commit that removed a function from the code prints its `gone` and `commit` lines.
  - The tracker reads the history with only the comments of collaborators, and the later issues with `--milestone` or `no:milestone`. `flow fresh` prints the lines and writes nothing, and the usage lists it. The skill links Freshness from Start step 3 and lane step 1. Its `flow` commands match the usage, and its comment prefix equals the prefix of the code. Its Plans and Plan judge sections hold the `Conflicts` rule. Its lane report holds the `verdict` line.
- Stop and resume: a simulated kill in each `phase` and two resumes in a row lose no issue and start none twice. A real kill test runs on probe tabs with a temp repository. A second start script run from the session that holds the ready slot record writes nothing, opens no tab and keeps the slot number and session id.
  - `resume-claim` opens `/flow:flow-resume <N>` and never the `startCommand`, with no group and no resume id. Its slot record is ready, holds `resumedClaim`, `resumedAt` and the terminal, and has no phase and no group. It logs `resume-claim` and makes no tracker write. It refuses without a worktree of the issue or its folder, with a slot record, with a live session in the worktree, under `STOP` and under a pause. A runner failure leaves no slot record, no tab record and no log line. `ask` of a resumed claim while another resumed claim stores a question stores nothing, adds the label, logs only `ask-deferred`, removes the slot record and prints the `deferred` line. This holds also for a later question of a resumed record with a phase. A hold of a claim that deferred its question stays, and the tick pushes its cannot-start line. Two worktrees of one claim print one resume line. Without such a question it stores as before. `ask` of an ordinary slot record stores as before. A release of a slot record with a stored question, then `resume-claim` and the `flow ask` of the question file, store the same question again. A release of a resumed claim without a question on an open issue with a worktree keeps the question label. `nextStep` of a ready slot record without a phase gives `implement` with commits beyond `baseRef`, else `plan`, and `checks` with an open PR. `flow next` reads the commit count only for a slot record without a phase. The tracker adapter gives the state of the newest PR of a branch whose head is in this repository. It gives `none` for a branch with no PR and for one with only PRs of a fork.
  - `resume-claim` refuses an unanswered wait record and keeps it. Of an answered one it starts `claude --resume <sessionId>` with the answer in the start prompt, writes a ready slot record with the restored fields, no `answer`, no `answerAt` and no group, and removes the wait record. A runner failure leaves no slot record and keeps the wait record with its answer. A respawn of a slot record with an `answer` field sends no answer in the start prompt. A prompt with double quotes, braces and `$HOME` reaches `claude` unchanged in the resume and in the fallback. `flow next` of a slot record with an `answer` field prints no `answer` line. `flow answered` of such a record with no question changes nothing. After a resume with an answer, a second `flow ask` makes `flow next` print the new question and no answer. A wait record of a closed issue or of an issue with a slot record is dropped.
  - `status --json` shows `next` equal to the first `candidate` line of a tick with a hold, a queue entry and a pause, and an empty `next` with its reason. It lists a group without a turn with its chain. It shows the group key of a slot after the worker's own claim, the titles, the question text, `phases` and the passed phases. It reads no tracker.
  - `orchestrate` removes `STOP`, opens the loop tab with the `loop` argv, the channel session tab, then the owner tab with the `owner` argv. It logs `loop-tab opened` and `owner-tab opened`. With the pid of `loop.json` running it opens no loop tab and logs `loop-tab already runs`. A failed loop tab start logs `loop-tab failed` and fails no other start. With the pid of `owner-watch.json` running it opens no owner tab and logs `owner-tab already runs`. With a dead pid it opens one. A failed owner tab start logs `owner-tab failed` and keeps the `orchestrate` entry. A dry run prints the start lines and writes no log. A tick after `orchestrate` prints no `close-tab` line. With a session named `flow-orchestrator` it opens no tab of its own and reopens each orphan tab. It prints `resumed, tabs opened: <n>` and logs `resume`. `resume` throws the usage.
  - A tick with a parked harness issue, a blocked stage issue and an Exit checks issue before its dependencies stores one skip cause each. `status --json` and `status` show them in order.
- Owner control: `hold add` adds issues and keeps `at`, and without a hold it writes one. `hold rm` removes issues, and the last removal removes `HOLD`. A tick lifts no hold whose `at` or issues changed after its read. Each logs `hold-add` or `hold-rm`, and `watch` reports `hold written`, `hold changed` or `hold removed`. `stop`, `pause`, `unpause`, `allow` and `orchestrate` each log one line.
  - `stop --wait` on fixture sessions: a `busy` slot, an idle slot with uncommitted tracked changes, a slot whose HEAD differs from `head`, a slot with no `head` and a commit beyond `baseRef`, and a `starting` slot each keep it waiting. An orphan, a slot without a worktree and a waiting slot with a stored question are settled. All settled prints `safe to shut down` and the slot lines and exits 0. A timeout prints the `working` lines and exits 2. The status read passes `--ignore-submodules=all` and `-c core.fsmonitor=false`, and it exits 0 in a temp git repository with a nested repository entry. Only tests set the limit, through a parameter of `cli()`. `--timeout` throws the usage. An unknown session state exits 1 and writes no `STOP`.
  - Every `flow` command of the request table of the `flow` skill is in the CLI usage. The `flow-orchestrate` skill holds no request table of its own.
  - Command table: `COMMANDS` holds 38 commands, 49 forms and 11 flags. Each form has an audience, one sentence and an example that matches the form. `flow` with no command prints the help, with the owner lines first. A usage error prints the usage line and the help lines of its command only. A flag that the form does not read throws the usage. Every `flow` span of every skill and hook text names a command, a form and a flag of the table. The first words of the Line column of the Lines table of `flow-orchestrate` equal `TICK_WORDS`.
- Merge gate: two worktrees run `test:emulator` at once with no port collision. A red `main` stops the next start.
  - The start script runs `worktreeSetup` with `FLOW_SLOT` and keeps the slot number on a rerun. `worktree-ports` moves every port, finds no clash in `firebase.json` and takes the `emulator` lock without a slot file.
  - A named lock waits for its holder and takes over the lock of a dead pid. `locked` passes the command's exit code. `status` lists the pause and each lock.
  - `pause` refuses a claim, a start and a milestone tab. The tick prints `wait pause` and no candidate, and holds respawns and nudges. `allow` lets one issue claim its slot, pass `paused`, get its `candidate` line and keep its respawns and nudges. `paused --wait` returns once the pause is removed or allows the issue. `watch` reports a pause written, changed and removed.
  - `gate` runs once per SHA, records no failure and refuses a dirty tree. It writes the pass under the state home and none under the git common dir. With a pass only under the git common dir it runs the command. It fails before it runs the command when it cannot create its folder or has no state home.
  - The pre-push hook skips the check for a pushed tip with a pass under the state home, also when the checkout is reached through a symlink. With a relative `XDG_STATE_HOME` it reads the pass under `.local/state` of `HOME`. It runs the check when only the git common dir holds a pass. The hook test builds the pass path with the helper of the CLI, so a drift between the two fails it.
- Cost guard: 0.9 USD passes, 1.1 USD asks, a run past 10 USD in one day is refused.
- Tool layout: a test fails when the code or skills of either folder hold a project label, path or number. The lockfile names and install commands of the package manager table and a value equal to a command of the CLI usage are exempt. A test fails when a hook imports from `tools/`, when a hook calls `node`, `spawn` or `exec` with a `tools/` path, or when a hook command entry in `.claude/settings.json` or in the plugin's `hooks.json` holds a `tools/` path.
  - State home: the path lies under `XDG_STATE_HOME`, else under `.local/state` of `HOME`. A relative or empty `XDG_STATE_HOME` counts as unset. Neither variable gives no path. A common dir reached through a symlink gives the path of its real folder. The test env sets `XDG_STATE_HOME` to a folder inside the system temp folder, so no test reads the real state home.
  - Runner `rename`: the `herdr` runner renames the tab of the `herdr.tab` label of the terminal. A missing label throws and writes nothing. An error reply of `tab.rename` throws. The `tmux` runner renames the window of a pane. The `print` runner prints nothing. A start with a plain argv runs that argv in each runner, and the `herdr` runner turns Revive off for it.
- Config: a user-scope key in the user file beats the project file, and the local file beats both. A project-scope key in a user or local file fails the load with the file and the key. `labelCaps` loads from the project file and is optional. A value that is no map of labels to integers of at least 0 fails the load with the file and the key, such as `-1`, `1.5`, `"1"`, an empty label, a list or `null`. `labelCaps` in the user file fails the load as a project key. The JSON Schema types it as an optional object. `trustedBotId` loads from the project file and is optional. A value that is no integer of at least 1 fails the load with the file and the key, such as `0`, `1.5` or `"700"`. `trustedBotId` in the user file fails the load as a project key. A `cost` key in the local file fails the load. `cost.foo` in the local file fails the load. `cost.foo` in the project file loads. `activeGroups` above `slotCap` set in two layers fails the load and names both layers. `config show --json` gives the layer of each key. `config set` refuses an invalid value and leaves the file unchanged. `set --user` of a project-scope key refuses. `set --project` refuses on the branch of `baseRef`. `unset` removes a file left empty. `flow:schema:check` fails on a stale `config.schema.json`. A test fails when a hook reads a user-scope key or holds a default other than the schema default. In a worktree whose `flow.config.json` differs from the main checkout's, a hook reads the value of the main checkout. `flowCost` with `XDG_CONFIG_HOME` set to a temp folder whose user file raises `cost.dayLimit` gets `run` where the project limit gives `wait`. No test reads the real user file.
  - Setup: in a temp repository with `origin/HEAD`, a GitHub `origin` and `package-lock.json`, `init --dry-run` detects the keys of the [Setup](#setup) table and prints a `missing` line for each other required key. `init` writes only `$schema`, the required keys and the keys that differ from their default. It keeps the keys of an existing file. With a `missing` key it writes the file and prints the `missing` lines after the `written` line. `init labels.parked=parked` without a file writes that label, and a later dry run prints a `missing` line for each other required key. A GitLab `origin` fails with `no tracker adapter for <host>`. An SSH alias `origin` that resolves to `github.com` detects `github`.
  - Doctor: a fixture with a missing label, an unknown `baseRef`, a missing runner and a `gateCommand` that names a missing script prints one `fail` line each, with its fix where one exists. A compound `worktreeSetup` with `(`, `||` and `if` passes `commands`. `doctor` alone changes nothing. `doctor --fix labels` creates the label through a fake tracker adapter with the description of its key. The `board` check fails with one line per gap for a missing field, a missing option and a field that is not single select. It prints no fix line for a field that is not single select, or for a missing field when `board.inProgress` holds a comma. `doctor --fix board` fixes each gap through a writing adapter, checks again and writes nothing without a gap.

## Sources

Each source of a fact is linked in [Evidence](#evidence). [ADR 0018](../adr/0018-task-flow-runner-state-and-questions.md) links the sources of the options it compares.
