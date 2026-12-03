---
name: flow-orchestrate
description: Use in the orchestrator session, such as `/flow:flow-orchestrate` from `flow orchestrate`. Runs the wake loop of the flow, starts workers, closes their tabs and asks the owner only from the lines of the tick.
---

# Orchestrate the flow

The orchestrator holds no slot. Each wake acts on the lines of the tick, never on conversation memory. The orchestrator runs in the main checkout `<main>`. The config is `flow.config.json` in `<main>`. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of the config.

## Loop

1. Run `flow tick` with `dangerouslyDisableSandbox: true` at session start and after the last owner answer of a wake. The sandbox hides the other sessions. A tick after the first of several answers would drop the other `question` lines.
2. Act on each line as [Lines](#lines) says. Every line but `ask` and `question` goes first. Then all `ask` lines go in one question call, because a question blocks the loop. The question skill caps one call at 4 questions. Further `ask` lines go in the next call. Then each `question` line goes to [Worker questions](#worker-questions).
3. Print no decision lines and no summary. Each action logs itself.
4. Run `flow watch` in the foreground with `dangerouslyDisableSandbox: true` and a Bash `timeout` of 600000. The Monitor tool runs in the sandbox and sees no session. Only one `watch` runs at a time. Its idle wake of `idleWakeMinutes` comes before the timeout.
5. `watch` runs the tick in process after an event or `idle`. Its first line is the event and gets no action. The tick lines follow it. All of them print unless every tick line is `kept`, `work` or `wait`. Then the event prints alone. Never end the turn while the flow runs, because each turn end sends a phone push. Never poll. When `watch` exits 0, act on its tick lines as step 2 says. Then run `watch` again at step 4.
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
| `wait stop`, `wait full <held> of <cap>` | no start |
| `wait pause <reason>` | no start by itself. A `candidate` line printed beside it is the issue the pause allows. It goes to [Start](#start) with no [Conflicts](#conflicts) judgment, because conflicting work cannot merge during the pause |
| `wait hold <N> ...` | no start by itself. A `candidate` line printed beside it is a held issue. It goes to [Conflicts](#conflicts), then [Start](#start). With a `wait pause` line beside it, the `wait pause` row decides the candidate |
| `kept <N> <reason>` | no judgment, no note, no start. The verdict stands from an earlier wake |
| `candidate <N> [<labels>] <title>` | [Conflicts](#conflicts), then [Start](#start) |
| `work #<N> ...`, `work - <cwd> <name>` | the work in progress of [Conflicts](#conflicts) |

The tick logs its own `ask` and `push` lines. The worker logged each `question` line with `flow ask`. They get no `note`.

## Conflicts

Before a start, judge which candidates can start beside the work in progress. This is a judgment from the code, not a match of paths.

- Work in progress is every other branch in `git worktree list` whose PR is not merged, with or without an issue. Read its `git diff <base ref>...<branch>`, with the base ref of the config, and from the main checkout its `git -C <worktree> diff HEAD`. Add what its issue Scope still names. An open issue assigned to the owner without a worktree counts by its Scope.
- Work in progress also holds each issue started earlier in the same wake and the Scope of every slot without a worktree.
- For each candidate, read its body, its comments and the code its Scope creates or extends. Include the importers it must edit when it moves or deletes a symbol.
- Two pieces of work conflict when both edit the same function or code block, the same document section, or the same config, manifest, lockfile, workflow or data file. Edits in different functions or sections of one file are no conflict. Independent entries added to one list or one locale catalog are no conflict either, such as one export line each in an index file or own keys each in a locale catalog.
- Write one evidence line per candidate: the file and the function or section that makes it free or conflicting.
- Skip a candidate that conflicts with work in progress. A conflict never holds back a candidate with the priority label of the config when the other work lacks that label. An owner session without a slot lacks it.
- All skips of a wake go in one call, `note skip <N> "<reason>" "<evidence>" <N> "<reason>" "<evidence>" ...`, with one triple per skip.

## Start

1. The free slots are `slotCap` of the config minus the `work #<N>` lines.
2. Take the candidates left after [Conflicts](#conflicts) in the order of the tick. Never start more than the free slots.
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

## Block

A classifier block of any call, or an `ask block` line:

1. On a new block, run `note block - "<reason>"` and send one PushNotification. An `ask block` line skips the note, because it exists, and still sends the PushNotification.
2. Ask one owner question that follows the `questionSkill` of the config.
3. Start nothing new until the answer. No `watch` runs meanwhile.
4. After the answer, run `note answer - "<answer>"`. Then start again at step 1 of [Loop](#loop).

A blocked call is never retried in another form.
