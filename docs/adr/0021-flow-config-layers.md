# 0021. Task flow config layers

## Status
Proposed

Date: 2026-12-04

## Context
The task flow reads one file, `flow.config.json`, committed in the repository. Every key lives there, also personal values: the slot cap, the cost limits, the wait times and the runner. A change of such a value needs a PR, and it then applies to everyone.

The flow is meant for other projects, per #526. A new project copies `flow.config.json` from a template and fills it by hand.

The flow CLI runs inside and outside Claude Code. Sessions and the orchestrator call it, and a terminal status panel runs `flow status --json` as a plain process. Hooks read the file themselves.

A Claude Code plugin can declare `userConfig`. Claude Code asks for the values at enable time and stores them only in user scope, with no per-project store. Hooks get the values as environment variables. How a `bin/` executable reads them is not documented.

## Options

### Option A: Own layered config, modelled on git config
- Cost: a schema in code, a loader for four layers, a `flow config` command, a generated JSON Schema file and its stale check.
- Gain: one source that the CLI, the hooks, the orchestrator and any other view read the same way, also outside Claude Code. A person or a clone overrides a personal value without a PR. A per-project value stays in the reviewed project file.
- Loss: the flow keys do not show in the Claude Code `/config` dialog. The flow keeps its own config code.
- Loss: a capacity value no longer changes only by a reviewed file. A command that can write the git common dir, also inside the sandbox, can raise `slotCap` in the local file. The day limit still caps the spend of a caller that follows the flow.

### Option B: Claude Code `userConfig`, copied by a hook into the plugin data folder
- Cost: a `userConfig` block in the plugin manifest and a hook that writes the values to `${CLAUDE_PLUGIN_DATA}` for the CLI.
- Gain: Claude Code prompts for the values at enable time and offers them in `/plugin` and `/config`.
- Loss: the values exist only in user scope, so a value per project or per clone has no store. A plain process sees the values only after a hook has run. How `bin/` reads the values is not documented, so the CLI depends on the copy hook having run.

### Option C: The project file only
- Cost: none beyond today.
- Gain: one file and no loader code.
- Loss: a personal value needs a PR and applies to everyone. A new project still fills the file by hand.

## Decision
Use option A. The owner chose it on 2026-12-04.

A is the only option where every reader gets the same values, inside and outside Claude Code. Personal values leave the reviewed file, and team policy stays in it. The [Config](../specs/task-flow.md#config) section of the task flow spec holds the mechanisms.

### Invariants
- One schema in code is the only list of keys with their type, default, range, description and config scope.
- The layers apply lowest first: defaults, the project file, the user file, the local file. A higher layer wins per key.
- A user or local file never sets a project-scope key. The load refuses it. A command, a skill, a path, a tracker label or a ref changes only by a reviewed PR, because these values run code or decide an unattended merge.
- No `cost` key is read from the local file. A `cost` key changes in the project file by a PR or in the user file. The caller's env sets the user file path, also inside the sandbox. So the cost guard binds only a caller that follows the flow. The console spend limit of [ADR 0008](0008-claude-api-cost-guards.md) stays the backstop for guard error.
- Every key a hook reads has project scope. A hook reads the project file of the main checkout alone and still gets the effective value.
- A hook reads the project file. `tools/worktree-ports.mjs` imports the loader and reads its own non-schema key `emulatorPortStep` from the project file. A skill reads `flowDir` from the project file to find the CLI. Every other reader outside the CLI reads the effective config only through `flow config show --json`.
- A rule that spans keys runs on the effective config, after the merge.
- The generated JSON Schema file matches the schema in code. A check fails when it is stale.

### Bounds
- The user file applies to every project of that user. A value for one clone goes to the local file.
- The local file lies in the git common dir. It is lost with the clone.
- The user and local files are not reviewed. A user-scope limit there is as safe as the machine account that writes it.
- The flow keys do not appear in the Claude Code settings dialogs.

## Consequences
- Positive: a person changes the slot cap, the limits or the runner without a PR.
- Positive: `/flow:setup` detects most project keys, so a new project no longer copies the file from a template.
- Positive: `flow doctor` reports a config that the environment cannot run, with its fix.
- Negative: the flow keeps a loader, a schema generator and a stale check.
- Negative: a value can come from four files. `flow config show` names the layer of each key.
- Negative: a key that a hook reads stays project scope. A user override of it would need a second loader in the hooks.
- Follow-up: #383 ships the template without a project config file and uses `/yaao:setup`, which writes `yaao.config.json`.

## Sources
- https://code.claude.com/docs/en/plugins/manifest-reference.md#user-configuration (the `userConfig` fields and types, checked on 2026-12-04)
- https://code.claude.com/docs/en/plugins/components.md#ask-the-user-for-configuration-values (the prompt at enable time and the commands to change a value)
- https://code.claude.com/docs/en/plugins/manifest-reference.md#where-values-are-stored (values only in user scope)
- https://code.claude.com/docs/en/plugins/manifest-reference.md#environment-variables (`CLAUDE_PLUGIN_OPTION_<KEY>` for hooks, `${user_config.KEY}` substitution, no documented `bin/` read path)
- https://code.claude.com/docs/en/plugins/components.md#executables (`bin/` on the Bash tool PATH, `${CLAUDE_PLUGIN_DATA}` kept across updates)
