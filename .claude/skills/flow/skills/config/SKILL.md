---
name: config
description: Use when the owner wants to see or change a task flow config value, such as `/flow:config` or `/flow:config slotCap 3`. Shows the effective config and runs `flow config set` or `unset` on the right layer.
argument-hint: [<key> <value> | unset <key>]
---

# Show or change the flow config

`<main>` is the parent of the git common dir. The config is `flow.config.json` in `<main>`. `flow` is `node <main>/<flowDir>/flow.mjs`, with `flowDir` of the config.

## Steps

1. With no argument, run `flow config show` and print its output as it is. Each line is `<key> <value> <layer> <config scope> <description>`.
2. With an argument, find the config scope of the key in the fifth field of the key rows of `flow config` without a subcommand. It reads no layer, so it works on a broken file. An unknown key gets one line that names it, and no command runs.
3. A `user` scope key goes to the user layer. Run `flow config set <key> <value> --user` with `dangerouslyDisableSandbox: true`, because the sandbox can block the write of the user file.
4. When the owner asks for this clone only, run the same command with `--local`. It runs in the sandbox. A `cost` key never goes to the local layer, and the command refuses it.
5. A `project` scope key changes `flow.config.json` and needs a PR.
   - In a worktree, run `flow config set <key> <value> --project`. When the `flow.config.json` of the worktree sets `baseRef`, the CLI refuses it on the branch of that `baseRef`.
   - In the main checkout, reply that the key needs a branch and a PR. Run nothing.
6. `unset` takes the same layer flags and follows the same steps: `flow config unset <key> --user|--local|--project`.
7. Reply with one line and the command output as it is. A refusal is the reply. Never retry it with another layer or flag.
