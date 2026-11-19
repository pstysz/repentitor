# Contributing

The rules and the development process are in [AGENTS.md](AGENTS.md).

## Setup

1. Install the local tools of [Tooling](AGENTS.md#tooling). The Node version is in `engines` of [package.json](package.json).
2. Run `npm install` after a clone. It enables the git hooks. Without it no hook runs and commit-msg cannot run commitlint.
3. Run `npm install` in every new worktree too. `npm run check` needs its tools.
4. Run `npm run check` before you open a pull request.
