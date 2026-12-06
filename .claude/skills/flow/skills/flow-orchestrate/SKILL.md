---
name: flow-orchestrate
description: Use in the orchestrator session, such as `/flow:flow-orchestrate` from `flow orchestrate`. Runs the wake loop of the flow, starts workers, closes their tabs and asks the owner only from the lines of the tick.
---

# Orchestrate the flow

The orchestrator holds no slot. Each wake acts on the lines of the tick, never on conversation memory. The orchestrator runs in the main checkout `<main>`. The config is `flow.config.json` in `<main>`. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of the config.

## Loop

1. Run `flow tick` with `dangerouslyDisableSandbox: true` at session start and after the last owner answer of a wake. The sandbox hides the other sessions. A tick after the first of several answers would drop the other `question` lines.
2. Act on each line as [Lines](#lines) says. Every line but `ask` and `question` goes first. Then all `ask` lines go in one question call, because a question blocks the loop. The question skill caps one call at 4 questions. Further `ask` lines go in the next call. Then each `question` line goes to [Worker questions](#worker-questions).
3. Print no decision lines and no summary. Each action logs itself. Only an [owner request](#owner-requests) gets a one-line reply.
4. Run `flow watch` in the foreground with `dangerouslyDisableSandbox: true` and a Bash `timeout` of 600000. The Monitor tool runs in the sandbox and sees no session. Only one `watch` runs at a time. Its idle wake of `idleWakeMinutes` comes before the timeout.
5. `watch` runs the tick in process after an event or `idle`. Its first line is the event and gets no action. The tick lines follow it. All of them print unless every tick line is `kept`, `work`, `wait` or `queued`. Then the event prints alone. Never end the turn while the flow runs, because each turn end sends a phone push. Never poll. When `watch` exits 0, act on its tick lines as step 2 says. Then run `watch` again at step 4.
6. When `watch` prints `unknown` and exits 1, act as on the `unknown` line of a tick. This also covers an in-process tick that finds no own session.
7. When `tick` exits other than 0, or `watch` exits otherwise, run `note flow-failed - "<command>" "<output>"`. Then ask one owner question that shows the output. A failing in-process tick makes `watch` exit other than 0. It takes this path. No `watch` runs until the answer. Then start again at step 1. Only such a failure that needs the owner ends a turn.

## Lines

Each action is `flow <keyword> <arguments>` with `dangerouslyDisableSandbox: true`. A reason or evidence with spaces is quoted, because each is one argument.

| Line | Action |
|---|---|
| `unknown` | `note ask-unknown - "session state unknown"`, then one owner question that the session state is unknown. No `watch` until the answer. Then step 1 of [Loop](#loop) runs again. It is the only tick line |
| `ask block <reason>` | [Block](#block). It is the only tick line |
| `close-tab <name> <reason>` | `close-tab <name>` |
| `respawn <N> <reason>` | `respawn <N>` |
| `nudge <N> <reason>` | `nudge <N>` |
| `ask <N> <reason>` | [Questions](#questions) |
| `question <N>` | [Worker questions](#worker-questions) |
| `push <message>` | one PushNotification with the message |
| `close-parent <N> <reason>` | `close-parent <N>` |
| `open-milestone <argument> <title>` | `open-milestone <argument> <title>` |
| `wait stop`, `wait full <held> of <cap>`, `wait group #<P> <title>` | no start |
| `wait pause <reason>` | no start by itself. A `candidate` line printed beside it is the issue the pause allows. It goes to [Start](#start) with no [Conflicts](#conflicts) judgment, because conflicting work cannot merge during the pause |
| `wait hold <N> ...` | no start by itself. A `candidate` line printed beside it is a held issue. It goes to [Conflicts](#conflicts), then [Start](#start). With a `wait pause` line beside it, the `wait pause` row decides the candidate |
| `kept <N> <reason>` | no judgment, no note, no start. The verdict stands from an earlier wake. A queued or priority `<N>` still counts as work in progress of [Conflicts](#conflicts) |
| `queued <N> <reason>` | no action. A queued issue that cannot start, with its reason |
| `candidate <N> [<labels>] <title>`, `candidate <N> queued [<labels>] <title>`, `candidate <N> home #<P> [<labels>] <title>`, `candidate <N> borrow #<P> [<labels>] <title>` | [Conflicts](#conflicts), then [Start](#start). `#<P>` names the group |
| `candidate <N> next #<P> [<labels>] <title>` | no judgment and no start by itself. It is the stand-in of group `#<P>` in [Start](#start) |
| `work #<N> ...`, `work #<N> queued ...`, `work - <cwd> <name>` | the work in progress of [Conflicts](#conflicts) |

The tick logs its own `ask` and `push` lines. The worker logged each `question` line with `flow ask`. They get no `note`.

## Conflicts

Before a start, judge which candidates can start beside the work in progress. This is a judgment from the code, not a match of paths.

- Work in progress is every other branch in `git worktree list` whose PR is not merged, with or without an issue. Read its `git diff <base ref>...<branch>`, with the base ref of the config, and from the main checkout its `git -C <worktree> diff HEAD`. Add what its issue Scope still names. An open issue assigned to the owner without a worktree counts by its Scope.
- Work in progress also holds each issue started earlier in the same wake and the Scope of every slot without a worktree.
- Work in progress also holds each queued or priority candidate skipped earlier in the same wake. It holds the issue of each `kept` line that `flow queue list` prints or that carries the priority label of the config.
- For each candidate, read its body and comments with [Issue read](../start-issue/SKILL.md#issue-read) of `flow:start-issue`, and the code its Scope creates or extends. Include the importers it must edit when it moves or deletes a symbol.
- Two pieces of work conflict when the change itself overlaps. A shared file alone is no conflict. Git merges independent edits of one file. [Conflict](../land-branch/SKILL.md#conflict) of `flow:land-branch` resolves the rest. One example of each kind:
  - Same function: both change the body of one function.
  - Same section of a spec: both rewrite one numbered step of one spec.
  - Same test: both change the expectations of one `it` block.
  - Same behaviour named by both Scopes: both change the order in which the tick prints `QUEUE` entries, in any files.
  - No conflict: each adds one command to the command list of one CLI file, or own keys to one locale catalog.
- Write one evidence line per candidate: the file and the function or section that makes it free or conflicting.
- Skip a candidate that conflicts with work in progress. A conflict never holds back a candidate with the priority label of the config when the other work lacks that label. An owner session without a slot lacks it.
- The `queued` mark of a `candidate` or `work` line counts as the priority label.
- A queued or priority candidate held back by queued or priority work keeps its place in the order of the tick. Skip it as any other skip. Judge each later candidate as usual. A later candidate that conflicts with it is skipped.
- All skips of a wake go in one call, `note skip <N> "<reason>" "<evidence>" <N> "<reason>" "<evidence>" ...`, with one triple per skip.

## Start

1. The free slots are the effective `slotCap` of `flow config show --json` minus the `work #<N>` lines.
2. Take the candidates left after [Conflicts](#conflicts) in the order of the tick. Never start more than the free slots.
   - A skipped `home #<P>` or `borrow #<P>` line gets a stand-in. It is the first later candidate line of `#<P>`: a `borrow #<P>` line, or else the `next #<P>` line. Judge it in [Conflicts](#conflicts). When it is free, start it in the place of the skipped line, before the later lines of other groups.
   - A `next #<P>` line starts only as such a stand-in. It is never an extra start.
   - When the stand-in of a skipped `home #<P>` line is skipped or absent, start no `borrow` line of another group in that wake. The `home` lines of other groups still start.
3. Name the branch as `flow:start-issue` does.
4. Run `start <N> <branch>`. A refusal writes no log line itself. It gets `note start-refused <N> "<refusal>"`. The next candidate gets the slot.

## Questions

- `ask` lines follow the `questionSkill` of the config. Each question names the issue, the reason of the line and what happens when nobody answers.
- Before the AskUserQuestion of an `ask <N>` line, send one PushNotification `#<N> needs you: <question header>` of under 200 characters. A question asked mid-turn sends no push by itself.
- `push` lines go to PushNotification, one per line.
- The owner answer decides the action on its issue. An action logs itself. An answer that leads to no action gets `note ask-answer <N> "<answer>"`. The action name differs from `answer`, which lifts a block. After the last owner answer of the wake, start again at step 1 of [Loop](#loop).

## Worker questions

A `question <N>` line is an owner question that the worker of issue `<N>` stored with `flow ask`. The worker ended its turn and waits for the answer.

1. Run `question <N>`. It prints the AskUserQuestion input that the worker wrote.
2. Send one PushNotification `#<N> needs you: <header of the first question>` of under 200 characters.
3. Call AskUserQuestion with that input as stored. Change no question, header or option.
4. Write the answer to a file in the scratchpad with Write. The answer names each question and the picked option or the owner's text.
5. Run `answer <N> <file>`. It reaches the worker as its next message on one line, clears the stored question and logs itself.
6. After the last owner answer of the wake, start again at step 1 of [Loop](#loop).

A declined question gets no `answer`. The tick prints its `question` line again `stallMinutes` after it was asked.

## Owner requests

An owner sentence about the order of work maps to one command. A `flow` command runs as [Lines](#lines) says:

| Request | Action |
|---|---|
| queue an issue | `queue add <N>` |
| queue an issue before all others | `queue add <N> --first` |
| take an issue out of the queue | `queue rm <N>` |
| show the queue | `queue list` |
| put issues in one group | `gh issue edit <N> --parent <P>` for each issue `<N>`. The parent issue `<P>` names the group |

Each `flow` command logs itself. The reply is one line, the command output.

A request for work with no issue gets a new issue with no question:

1. Write a body file in the scratchpad with Write. It holds the sections Context, Scope, Out of scope and Done when, from the owner's words. The Done when follows [Machine load](../start-issue/SKILL.md#machine-load) of `flow:start-issue`.
2. Run `gh issue create --title "<title>" --body-file <file>` with no milestone.
3. Run `queue add <N>` for the new issue.
4. Reply with one line: the issue link and the command output.

After a reply of either kind, go on at step 4 of [Loop](#loop). A changed queue wakes `watch`.

## Block

A classifier block of any call, or an `ask block` line:

1. On a new block, run `note block - "<reason>"` and send one PushNotification. An `ask block` line skips the note, because it exists, and still sends the PushNotification.
2. Ask one owner question that follows the `questionSkill` of the config.
3. Start nothing new until the answer. No `watch` runs meanwhile.
4. After the answer, run `note answer - "<answer>"`. Then start again at step 1 of [Loop](#loop).

A blocked call is never retried in another form.
