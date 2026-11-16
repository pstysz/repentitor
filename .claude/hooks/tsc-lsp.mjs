// LSP launcher: starts the TypeScript language server from tsc in the node_modules of the main checkout.
// The main checkout is the parent of the git common dir of CLAUDE_PROJECT_DIR, so a session in a worktree gets the same tsc.
// An agent can plant a binary in any other node_modules, so the real path of tsc must stay inside the main node_modules.
// Exits 1 without starting anything when a check fails, otherwise exits with the code of tsc.
import { execFileSync, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/**
 * @param {string} cwd
 * @param {...string} args
 * @returns {string}
 */
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
}

/**
 * @param {string} project
 * @returns {string | null}
 */
function trustedTsc(project) {
  const common = realpathSync(git(project, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const modules = realpathSync(resolve(common, '..', 'node_modules'));
  const tsc = realpathSync(join(modules, '.bin/tsc'));
  return tsc.startsWith(modules + sep) ? tsc : null;
}

try {
  const project = process.env.CLAUDE_PROJECT_DIR;
  const tsc = project ? trustedTsc(project) : null;
  if (!tsc) process.exit(1);
  const child = spawn(tsc, ['--lsp', '-stdio'], { stdio: 'inherit' });
  child.on('error', () => process.exit(1));
  child.on('close', (code) => process.exit(code ?? 1));
} catch {
  process.exit(1);
}
