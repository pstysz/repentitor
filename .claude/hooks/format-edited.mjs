// PostToolUse: runs `biome check --write` on the file an agent just edited, from the checkout that holds the file.
// Only this repository and its worktrees qualify, judged by the git common dir of CLAUDE_PROJECT_DIR.
// Biome comes only from the main checkout's node_modules, because an agent can plant a binary in any other place.
// A checkout whose own Biome has another version stays unformatted, since the formatting would differ from its lint.
// A file outside this repository, a missing file, an unsupported extension or a file that biome.json ignores stays unchanged.
// Always exits 0, so a failed format never breaks an edit. An error with a signal or a string error code, or a Biome exit status above 1, prints one stderr line, for example a timeout, a killed child, a Biome crash, a spawn error or a missing node_modules in the main checkout.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';

const extensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.jsonc']);
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/**
 * @param {string} cwd
 * @param {...string} args
 * @returns {string}
 */
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
}

// The version field of the installed Biome, or null when the package is absent. Only reads JSON, never runs the package.
/**
 * @param {string} modules
 * @returns {string | null}
 */
function biomeVersion(modules) {
  try {
    return JSON.parse(readFileSync(join(modules, '@biomejs/biome/package.json'), 'utf8')).version ?? null;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * @param {string} cwd
 * @returns {string}
 */
function commonDir(cwd) {
  return realpathSync(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
}

let biomeRan = false;
try {
  const project = process.env.CLAUDE_PROJECT_DIR;
  const file = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.file_path;
  if (project && typeof file === 'string' && extensions.has(extname(file)) && existsSync(file)) {
    const common = commonDir(dirname(file));
    if (common === commonDir(project)) {
      const root = git(dirname(file), 'rev-parse', '--show-toplevel');
      const modules = realpathSync(resolve(common, '..', 'node_modules'));
      const biome = realpathSync(resolve(modules, '.bin/biome'));
      const own = biomeVersion(join(root, 'node_modules'));
      if (biome.startsWith(modules + sep) && (own === null || own === biomeVersion(modules))) {
        // Biome gets no token or other secret from the environment.
        const env = { PATH: process.env.PATH, HOME: process.env.HOME };
        biomeRan = true;
        execFileSync(biome, ['check', '--write', '--no-errors-on-unmatched', '--', file], { cwd: root, env, stdio: 'ignore', timeout: 20_000 });
      }
    }
  }
} catch (error) {
  // A hook that cannot run leaves the file as the agent wrote it.
  const { message, signal, code, status } = /** @type {NodeJS.ErrnoException & { signal?: string, status?: number | null }} */ (error);
  const reason = signal ?? (typeof code === 'string' ? code : biomeRan && (status ?? 0) > 1 ? `exit ${status}` : null);
  if (reason) process.stderr.write(`format-edited: ${String(message).split('\n')[0]} (${reason})\n`);
}
process.exit(0);
