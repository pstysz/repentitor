---
name: setup
description: Use when the owner wants to create or complete the task flow config of a project, such as `/flow:setup` or `/flow:setup --yes <key>=<value>`. Asks only for the keys that `flow init` cannot detect, writes `flow.config.json` and runs `flow doctor`.
argument-hint: "[--yes] [<key>=<value>...]"
---

# Set up the flow config

`<top>` is the output of `git rev-parse --show-toplevel` in the current checkout. The config is `flow.config.json` in `<top>`. `flow` is `node <top>/<flowDir>/flow.mjs`.

## Find the CLI

1. When the config exists and holds `flowDir`, use that `flowDir`.
2. Otherwise run `git ls-files '*flow.mjs' '*config.schema.json'` in `<top>`. The `flowDir` is the one folder that holds both files.
3. With no such folder or more than one, reply that the CLI was not found and name the folders. Run nothing more.

## Steps

1. `--yes` is a flag of the skill only. Never pass it to `flow`. Pass each `<key>=<value>` argument as one word in single quotes.
2. Run `flow init --dry-run` with the given `<key>=<value>` arguments. A non-zero exit is an error. Reply with its output as it is. Never retry it.
3. The dry run exits 0 when keys are missing. Each missing key prints one `missing <key> <description>` line at the end.
4. Without `--yes`, ask the owner for each missing key. Name each key with its description. Suggest no value. When the file that the dry run printed holds `questionSkill`, the question follows that skill. Otherwise ask in one plain message, because no config names a question skill yet. Wait for the answers. With no `missing` line, ask nothing.
5. With `--yes`, a `missing` line stops the skill. Reply with the missing keys and that `--yes` needs each of them as a `<key>=<value>` argument. Run nothing more.
6. Run `flow init` with the given arguments and one `<key>=<value>` argument per answer. An error is the reply. On success it prints `flow.config.json written: <path>`. Take `<path>` from that line.
7. Run `flow doctor --config <path>` with `dangerouslyDisableSandbox: true`, because its `sessions` check runs outside the sandbox. Print its lines as they are. It exits 1 when a check fails. That is output to print, not an error of the skill.
8. Each `fix` line ends with the name of a failed check. Never run a `fix` line as printed, because it has no `--config`.
   - Without `--yes`, ask the owner whether to run the fix of each such check. On a yes, run `flow doctor --config <path> --fix <check>` and print its lines as they are.
   - With `--yes`, run no fix. Reply with the `fix` lines as they are.
