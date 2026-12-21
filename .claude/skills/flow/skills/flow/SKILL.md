---
name: flow
description: Use when the owner controls the task flow with one sentence in any session, such as `/flow` or `/flow pause for the release`. Shows the flow status or maps the sentence to one flow command and runs it.
argument-hint: [<sentence>]
---

# Control the flow

`<main>` is the parent of the folder that `git rev-parse --path-format=absolute --git-common-dir` prints. The config is `flow.config.json` in `<main>`. Read `flowDir` from it. `flow` is `node <main>/<flowDir>/flow.mjs`, with the absolute path written out. Read `questionSkill` from the `values` of `flow config show --json`. It runs in the sandbox.

## Steps

1. With no sentence, run `flow status` with `dangerouslyDisableSandbox: true`. Print its output as it is. Then print the Request column of [Requests](#requests). `flow` with no command prints the help of every command.
2. With a sentence in any language, map it to one row of [Requests](#requests). Run the command of the row as its Sandbox column says. `off` means `dangerouslyDisableSandbox: true`.
3. Reply with one line in the language of the sentence that says what the command did. Then print the command output verbatim.
4. A sentence that matches no row or more than one row gets one owner question. It follows the `questionSkill` that `flow config show --json` prints. Never guess. When the question hook denies the question, reply with the matching rows instead. With no matching row, reply with the Request column.
5. A row that deletes data, closes an issue or kills a session is destructive. Echo its command and run it only after a yes. No row of [Requests](#requests) is destructive.
6. Never edit a flow state file by hand. Every flow state change goes through a flow command, which logs itself.

## Requests

The Sandbox column names `off` for a command that reads the session state, opens a tab or writes the user file. The sandbox hides other sessions and can block the write of the user file.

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
| work with no issue | a new issue, per [Work with no issue](#work-with-no-issue) | on |
| show the config | `flow config show` | on |
| set a user config key | `flow config set <key> <value> --user` | off |

- `<repo>` is the [Repository](../start-issue/SKILL.md#repository) path of `flow:start-issue`.
- The owner accepts a `proposal` line of `flow status` with the priority or queue row.
- With the `print` runner, a row that opens a tab prints the start command. Reply with that command for the owner to run.
- The resume row removes `STOP`. It opens the orchestrator tab, or reopens each orphan tab when the orchestrator runs. It refuses before it touches `STOP` when the session state is unknown.
- The set row takes the key whose name or description in `flow config show` matches the sentence. "set 4 slots" runs `flow config set slotCap 4 --user`. A sentence that matches no key or more than one key gets the question of step 4.
- A refusal of `set` is the reply. Never retry it with another layer or flag.
- A sentence that asks for this clone only runs no command. The reply names [/flow:config](../config/SKILL.md), which holds `--local`.
- The config rows wrap commands of [/flow:config](../config/SKILL.md). It holds `unset`, `--local` and `--project`.

## Safe shutdown

1. Run `flow stop --wait` with `run_in_background: true` and `dangerouslyDisableSandbox: true`. The turn can end while it waits.
2. Reply with one line that the wait runs.
3. The output reaches the session when the call ends. Reply with one line and the output verbatim.
   - Exit 0: `safe to shut down`, then one line per slot.
   - Exit 2: the timeout of 60 minutes passed. The output names each working slot.
   - Exit 1: an error or an unknown session state.

## Work with no issue

A request for work with no issue gets a new issue with no question:

1. Write a body file with Write. In a main checkout session it goes in the scratchpad. In a worktree session it goes under the `planDir` that `flow config show --json` prints, inside the worktree, because the main-edit hook allows Write only there. The file holds the sections Context, Scope, Out of scope and Done when, from the owner's words. The Done when follows [Machine load](../start-issue/SKILL.md#machine-load) of `flow:start-issue`.
2. Run `gh issue create -R <repo> --title "<title>" --body-file <file>` with no milestone.
3. Run `flow queue add <N>` for the new issue.
4. Reply with one line: the issue link and the command output.
