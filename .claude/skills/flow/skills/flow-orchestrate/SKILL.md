---
name: flow-orchestrate
description: Use in the orchestrator session, such as `/flow:flow-orchestrate` from `flow orchestrate`. Runs the wake loop of the flow, starts workers, closes their tabs and asks the owner only from the lines of the tick.
---

# Orchestrate the flow

The orchestrator holds no slot. Each wake acts on the lines of the tick, never on conversation memory. The orchestrator runs in the main checkout `<main>`. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of `flow.config.json` in `<main>`. Every other value of the config is the effective value in the `values` of `flow config show --json`.

## Loop

1. Run `flow tick` with `dangerouslyDisableSandbox: true` at session start and after the last owner answer of a wake. The sandbox hides the other sessions. A tick after the first of several answers would drop the other `question` lines.
2. Act on each line as [Lines](#lines) says. Every line but `ask` and `question` goes first. Then all `ask` lines go in one question call, because a question blocks the loop. The question skill caps one call at 4 questions. Further `ask` lines go in the next call. Then each `question` line goes to [Worker questions](#worker-questions).
3. Print no decision lines and no summary. Each action logs itself. Only an [owner request](#owner-requests) gets a one-line reply.
4. Run `flow watch` in the foreground with `dangerouslyDisableSandbox: true` and a Bash `timeout` of 600000. The Monitor tool runs in the sandbox and sees no session. Only one `watch` runs at a time. Its idle wake of `idleWakeMinutes` comes before the timeout.
5. `watch` runs the tick in process after an event or `idle`. Its first line is the event and gets no action. The tick lines follow it. All of them print unless every tick line is `kept`, `work`, `wait` or `queued`. Then the event prints alone. Never end the turn while the flow runs, because each turn end sends a phone push. Never poll. When `watch` exits 0, act on its tick lines as step 2 says. Then run `watch` again at step 4.
6. When `watch` prints `unknown` and exits 1, act as on the `unknown` line of a tick. This also covers an in-process tick that finds no own session.
7. When `tick` exits other than 0, or `watch` exits otherwise, run `flow note flow-failed - "<command>" "<output>"`. Then ask one owner question that shows the output. A failing in-process tick makes `watch` exit other than 0. It takes this path. No `watch` runs until the answer. Then start again at step 1. Only such a failure that needs the owner ends a turn.

## Lines

Each action is `flow <keyword> <arguments>` with `dangerouslyDisableSandbox: true`. A reason or evidence with spaces is quoted, because each is one argument.

| Line | Action |
|---|---|
| `unknown` | `flow note ask-unknown - "session state unknown"`, then one owner question that the session state is unknown. No `watch` until the answer. Then step 1 of [Loop](#loop) runs again. It is the only tick line |
| `ask block <reason>` | [Block](#block). It is the only tick line |
| `close-tab <name> <reason>` | `flow close-tab <name>` |
| `respawn <N> <reason>` | `flow respawn <N>` |
| `nudge <N> <reason>` | `flow nudge <N>` |
| `ask <N> <reason>` | [Questions](#questions) |
| `question <N>` | [Worker questions](#worker-questions) |
| `push owner <line>` | one PushNotification `Owner: <line>` |
| `push <message>`, except `push owner <line>` | one PushNotification with the message |
| `propose <n> free slots`, `propose <n> free slots \| skipped #<N> <reason> ...` | [Proposal](#proposal) |
| `close-parent <N> <reason>` | `flow close-parent <N>` |
| `open-milestone <argument> <title>` | `flow open-milestone <argument> <title>` |
| `plan <step> <milestone title>` | `flow plan <step> <milestone title>` |
| `wait stop`, `wait full <held> of <cap>`, `wait group #<P> <title>` | no start |
| `wait pause <reason>` | no start by itself. A `candidate` line printed beside it is the issue the pause allows. It goes to [Start](#start) with no [Conflicts](#conflicts) judgment, because conflicting work cannot merge during the pause |
| `wait hold <N> ...` | no start by itself. A `candidate` line printed beside it is a held issue. It goes to [Conflicts](#conflicts), then [Start](#start). With a `wait pause` line beside it, the `wait pause` row decides the candidate |
| `kept <N> <reason>` | no judgment, no note, no start. The verdict stands from an earlier wake for `stallMinutes`. Then the tick prints `candidate` again. A queued or priority `<N>` still counts as work in progress of [Conflicts](#conflicts) |
| `queued <N> <reason>` | no action. A queued issue that cannot start, with its reason |
| `upkeep <count>` | [Upkeep](#upkeep). The tick rechecked `<count>` issues for drift and stored the findings |
| `candidate <N> resume [<labels>] <title>` | [Start](#start) with no [Conflicts](#conflicts) judgment, because its worktree already counts as work in progress. This row also decides such a line beside a `wait pause` or `wait hold` line. A wait record with a stored answer prints first. Its tab reopens the session with `claude --resume <sessionId>` |
| `candidate <N> [<labels>] <title>`, `candidate <N> queued [<labels>] <title>`, `candidate <N> home #<P> [<labels>] <title>`, `candidate <N> borrow #<P> [<labels>] <title>` | [Conflicts](#conflicts), then [Start](#start). `#<P>` names the group |
| `candidate <N> next #<P> [<labels>] <title>` | no judgment and no start by itself. It is the stand-in of group `#<P>` in [Start](#start) |
| `work #<N> ...`, `work #<N> queued ...`, `work - <cwd> <name>` | the work in progress of [Conflicts](#conflicts) |

The tick logs its own `ask`, `push` and `propose` lines. The worker logged each `question` line with `flow ask`. They get no `note`.

## Conflicts

Before a start, judge which candidates can start beside the work in progress. This is a judgment from the code, not a match of paths.

- Work in progress is every other branch in `git worktree list` whose PR is not merged, with or without an issue. Read its `git diff <base ref>...<branch>`, with the base ref of the config, and from the main checkout its `git -C <worktree> diff HEAD`. Add what its issue Scope still names. An open issue assigned to the owner without a worktree counts by its Scope.
- A branch released without a merge whose issue waits for the owner is no work in progress. The last `release` log entry of its issue has the reason `without a merge`. Its issue has no `work #<N>` line and carries `labels.parked` of the config. No `work - <cwd>` line names its worktree.
- Work in progress also holds each issue started earlier in the same wake and the Scope of every slot without a worktree.
- Work in progress also holds each queued or priority candidate skipped earlier in the same wake. It holds the issue of each `kept` line that the `queue` line of `flow status` names or that carries the priority label of the config.
- For each candidate, read its body and comments with [Issue read](../start-issue/SKILL.md#issue-read) of `flow:start-issue`, and the code its Scope creates or extends. Include the importers it must edit when it moves or deletes a symbol.
- Two pieces of work conflict when the change itself overlaps. A shared file alone is no conflict. Git merges independent edits of one file. [Conflict](../land-branch/SKILL.md#conflict) of `flow:land-branch` resolves the rest. One example of each kind:
  - Same function: both change the body of one function.
  - Same section of a spec: both rewrite one numbered step of one spec.
  - Same test: both change the expectations of one `it` block.
  - Same behaviour named by both Scopes: both change the order in which the tick prints `QUEUE` entries, in any files.
  - No conflict: each adds one command to the command list of one CLI file, or own keys to one locale catalog.
- Write one evidence line per candidate: the file and the function or section that makes it free or conflicting.
- Skip a candidate that conflicts with work in progress. A skip names a conflict of the change. An owner ordering rule goes through `flow hold` or `flow queue` of [Requests](../flow/SKILL.md#requests). No skip gives an owner rule as its reason. A conflict never holds back a candidate with the priority label of the config when the other work lacks that label. An owner session without a slot lacks it.
- A candidate whose Scope extends what a work-in-progress issue `<M>` creates depends on it. That is no conflict. Run `flow upkeep link <N> <M> "<reason>"` instead of a skip. Its `blocked by` or `already blocked by` line links the candidate, and the candidate gets no `note skip` triple, because the link logs itself. A refusal keeps the skip with the refusal as evidence. Work without an issue keeps the skip.
- A linked candidate counts as a skipped one in every other rule of Conflicts and [Start](#start). Its `home` or `borrow` line gets a stand-in. A queued or priority linked candidate counts as work in progress.
- The `queued` mark of a `candidate` or `work` line counts as the priority label.
- A queued or priority candidate held back by queued or priority work keeps its place in the order of the tick. Skip it as any other skip. Judge each later candidate as usual. A later candidate that conflicts with it is skipped.
- All skips of a wake go in one call, `flow note skip <N> "<reason>" "<evidence>" <N> "<reason>" "<evidence>" ...`, with one triple per skip.

## Start

1. The free slots are the effective `slotCap` of `flow config show --json` minus the `work #<N>` lines.
2. Start the `candidate <N> resume` lines first, in the order of the tick. An answered worker prints first. Run `flow resume-claim <N>` for each. It needs no branch name. For an answered worker it reopens the session with `claude --resume <sessionId>` and the stored answer. Each start takes one free slot. A refusal gets `flow note start-refused <N> "<refusal>"`, as step 5 says.
3. Take the candidates left after [Conflicts](#conflicts) in the order of the tick. Never start more than the free slots that are left.
   - A skipped `home #<P>` or `borrow #<P>` line gets a stand-in. It is the first later candidate line of `#<P>`: a `borrow #<P>` line, or else the `next #<P>` line. Judge it in [Conflicts](#conflicts). When it is free, start it in the place of the skipped line, before the later lines of other groups.
   - A `next #<P>` line starts only as such a stand-in. It is never an extra start.
   - When the stand-in of a skipped `home #<P>` line is skipped or absent, start no `borrow` line of another group in that wake. The `home` lines of other groups still start.
4. Name the branch as `flow:start-issue` does.
5. Run `flow start <N> <branch>`. A refusal writes no log line itself. It gets `flow note start-refused <N> "<refusal>"`. The next candidate gets the slot.

## Questions

- `ask` lines follow the `questionSkill` of the config. Each question names the issue, the reason of the line and what happens when nobody answers.
- Before the AskUserQuestion of an `ask <N>` line, send one PushNotification `#<N> needs you: <question header>` of under 200 characters. A question asked mid-turn sends no push by itself.
- `push` lines go to PushNotification, one per line.
- The owner answer decides the action on its issue. An action logs itself. An answer that leads to no action gets `flow note ask-answer <N> "<answer>"`. The action name differs from `answer`, which lifts a block. After the last owner answer of the wake, start again at step 1 of [Loop](#loop).

## Worker questions

A `question <N>` line is an owner question that the worker of issue `<N>` stored with `flow ask`. The worker ended its turn and waits for the answer. When the question was asked and is older than `ownerWaitMinutes`, the tick gives the slot of an idle worker back. Its slot record turns into a wait record and the tick prints `close-tab` for its tab. `flow next <N>` still prints the question.

1. Run `flow next <N>` with `dangerouslyDisableSandbox: true`. Its `question` line holds the AskUserQuestion input that the worker wrote. When it prints no `question` line, the worker got the answer. Skip steps 2 to 5.
2. Send one PushNotification `#<N> needs you: <header of the first question>` of under 200 characters.
3. Call AskUserQuestion with that input as stored. Change no question, header or option.
4. Write the answer to a file in the scratchpad with Write. The answer names each question and the picked option or the owner's text.
5. Run `flow answer <N> <file>`. It reaches the worker as its next message on one line, clears the stored question and logs itself. For a wait record it stores the answer instead. The tick then prints `candidate <N> resume` for the issue.
6. After the last owner answer of the wake, start again at step 1 of [Loop](#loop).

A declined question gets no `flow answer`. The tick prints its `question` line again `stallMinutes` after it was asked.

## Proposal

A `propose <n> free slots` line opens a free-slot spell: a slot is free and no issue is ready. An issue skipped in [Conflicts](#conflicts) counts as not ready. Each `skipped #<N> <reason>` part of the line names one. The owner gets one proposal per spell. Run these steps only for a `propose` line. The tick prints `propose` again `stallMinutes` after the last one until the spell logs `proposal` or `propose-refused`. Each such line runs these steps again.

1. Run `flow status --json` with `dangerouslyDisableSandbox: true`. Read `owner` and `next.skipped`.
2. Read the open issues with `gh issue list -R <repo> --state open --limit 500 --json number,title,milestone,labels,assignees`. `<repo>` is the [Repository](../start-issue/SKILL.md#repository) path. Read each pick with [Issue read](../start-issue/SKILL.md#issue-read) of `flow:start-issue`.
3. Value: up to 3 open issues that deliver the most. Order them by milestone, with the open milestones in natural title order, then by Scope.
4. Unblock: up to 3 owner actions or approvals that let the most work run without the owner afterwards. They come from `owner` and `approvals` of the status output of step 1.
5. Each entry is `{ "issue": <N>, "reason": "<one sentence>" }`. The reason holds no line break.
6. Write `{ "value": [...], "unblock": [...] }` to a file in the scratchpad with Write. Both lists are required. Each holds at most 3 entries. Together they hold at least 1.
7. Run `flow propose <file>` with `dangerouslyDisableSandbox: true`. Send its one output line as one PushNotification. The line names every entry with its criterion, issue and reason. It also names each skip of the spell.
8. A validation refusal gets one corrected file and one rerun of `flow propose`. The validation refusals are `proposal needs value and unblock lists ...`, `proposal entry needs ...`, `#<N> is not open`, and the Node error of a file that cannot be read or holds invalid JSON.
9. A second validation refusal gets `flow note propose-refused - "<refusal>"` and one PushNotification of the `propose <n> free slots` line.
10. The refusal `no free-slot spell` or `proposal sent for spell <at>` gets `flow note propose-refused - "<refusal>"` and no push.

## Upkeep

An `upkeep <count>` line runs these steps. Each `flow` command runs with `dangerouslyDisableSandbox: true` and logs its own writes and refusals.

1. Run `flow upkeep`. Empty output ends the steps. Printed lines are the batch. `flow upkeep` records each issue of the batch with the key that the agent will see.
2. Start one `general-purpose` agent with `model: haiku`. The Agent tool runs it in the background and returns at once. The agent is a subagent of the orchestrator. It holds no slot and is outside `slotCap`. Go on with the loop. Steps 6 to 9 run when its report arrives as a message.
3. The brief holds the printed lines, the command of [Issue read](../start-issue/SKILL.md#issue-read) of `flow:start-issue` and the title index command `gh issue list -R <repo> --state open --limit 500 --json number,title`. The agent reads only the issues of the lines and the title index. It writes nothing and runs no other command.
4. The brief holds the actions. The agent gives one verdict per issue, not per line:
   - `link`: the body names an open issue `<M>` that the issue needs first. `blocker` is `<M>`. The evidence is that sentence, copied from the body word for word.
   - `park`: the issue waits on work that has no issue yet, and it lacks the parked label of the config.
   - `unpark`: the issue has the parked label, and the reason is gone.
   - `keep`: no change fits. The evidence says why. A `closed-parent` or `cycle` finding gets `keep`.
5. The brief holds the report shape: `{ "verdicts": [ { "issue": <N>, "action": "link" | "park" | "unpark" | "keep", "blocker": <M>, "evidence": "<one line>" } ] }`. `blocker` is only for `link`. The evidence is one non-empty line.
6. Write the report as it is to a file in the scratchpad with Write. Add no issue list and no key. `apply` reads the batch that step 1 recorded.
7. Run `flow upkeep apply <file>`. A `#<N> refused <reason>` line is a result. It gets no rerun.
8. A shape refusal exits 1 with the message that starts `The verdict file is`. The Node error of a file that cannot be read is one too. It gets one corrected file and one rerun of `apply`.
9. A second shape refusal gets `flow note upkeep-refused - "<refusal>"`. Then `apply` runs on a file `{ "verdicts": [] }`. So no batch is judged again on the same inputs.
10. The report arrives as a message, mostly while `flow watch` runs. The harness then moves `watch` to the background and prints its ID. Run steps 6 to 9 and step 1 again. Then run `flow watch moved`, only for a moved `flow watch`. Its output decides the stop:
    - `running`: stop that `watch` with `TaskStop` and its ID. It starts no tick after `watch moved`.
    - lines: that `watch` ended after its tick and gets no stop. Act on the lines as step 5 of [Loop](#loop) says for an exit 0 of `watch`.
    - `unknown`: that `watch` exited 1 and gets no stop. Act as step 6 of [Loop](#loop) says.
    - `failed <message>`: that `watch` exited otherwise and gets no stop. Act as step 7 of [Loop](#loop) says, with `<message>` as the output.
    - empty: that `watch` ended with no tick and gets no stop.
    Act only on the output of `watch moved`, never on the output of the moved `watch`. Then go on at step 4 of [Loop](#loop), except after `unknown` or `failed`, which follow step 6 or 7.
11. While the agent runs, an `upkeep` line runs none of these steps. So step 1 never replaces the batch that the agent judges. A report that does not come within `stallMinutes` of the start, or a failure message, gets `flow note upkeep-refused - "agent lost"`. Then step 1 runs once more, and non-empty output starts a new agent. A second loss in a row waits for the next `upkeep` line. A later report of an agent noted as lost gets no `apply`, because step 1 replaced its batch.

## Owner requests

An owner sentence maps to one row of [Requests](../flow/SKILL.md#requests) of the `flow` skill and follows its steps. The command runs as the Sandbox column of that table says. In this tab the resume row runs `flow orchestrate`. Each `flow` command logs itself.

After any reply, go on at step 4 of [Loop](#loop). A changed queue wakes `watch`.

## Block

A classifier block of any call, or an `ask block` line:

1. On a new block, run `flow note block - "<reason>"` and send one PushNotification. An `ask block` line skips the note, because it exists, and still sends the PushNotification.
2. Ask one owner question that follows the `questionSkill` of the config.
3. Start nothing new until the answer. No `watch` runs meanwhile.
4. After the answer, run `flow note answer - "<answer>"`. Then start again at step 1 of [Loop](#loop).

A blocked call is never retried in another form.
