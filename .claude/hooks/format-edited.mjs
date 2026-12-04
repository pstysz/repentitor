// PostToolUse: runs `biome check --write` on the file an agent just edited, from the checkout that holds the file.
// Only this repository and its worktrees qualify, judged by the git common dir of CLAUDE_PROJECT_DIR.
// Biome comes only from the main checkout's node_modules, because an agent can plant a binary in any other place.
// A checkout whose own Biome has another version stays unformatted, since the formatting would differ from its lint.
// A file outside this repository, a missing file, an unsupported extension or a file that biome.json ignores stays unchanged.
// Always exits 0, so a failed format never breaks an edit. An error with a signal or a string error code, or a Biome exit status above 1, prints one stderr line, for example a timeout, a killed child, a Biome crash, a spawn error or a missing node_modules in the main checkout.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';

/** @typedef {(file: string, args: string[], options: import('node:child_process').ExecFileSyncOptionsWithStringEncoding) => string} Exec */
/** @typedef {{ input: string, env: NodeJS.ProcessEnv, exec: Exec }} Context */

const extensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.jsonc']);

/**
 * @param {Context} ctx
 * @param {string} cwd
 * @param {...string} args
 * @returns {string}
 */
function git({ env, exec }, cwd, ...args) {
  const gitEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
  return exec('git', args, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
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
 * @param {Context} ctx
 * @param {string} cwd
 * @returns {string}
 */
function commonDir(ctx, cwd) {
  return realpathSync(git(ctx, cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
}

/**
 * @param {Context} ctx
 * @param {string} project
 * @param {string} file
 * @returns {{ root: string, biome: string } | null}
 */
function target(ctx, project, file) {
  const common = commonDir(ctx, dirname(file));
  if (common !== commonDir(ctx, project)) return null;
  const root = git(ctx, dirname(file), 'rev-parse', '--show-toplevel');
  const modules = realpathSync(resolve(common, '..', 'node_modules'));
  const biome = realpathSync(resolve(modules, '.bin/biome'));
  const own = biomeVersion(join(root, 'node_modules'));
  return biome.startsWith(modules + sep) && (own === null || own === biomeVersion(modules)) ? { root, biome } : null;
}

/**
 * @param {unknown} error
 * @param {boolean} biomeRan
 * @returns {string}
 */
function failure(error, biomeRan) {
  const { message, signal, code, status } = /** @type {NodeJS.ErrnoException & { signal?: string, status?: number | null }} */ (error);
  const reason = signal ?? (typeof code === 'string' ? code : biomeRan && (status ?? 0) > 1 ? `exit ${status}` : null);
  return reason ? `format-edited: ${String(message).split('\n')[0]} (${reason})\n` : '';
}

/**
 * @public
 * @param {Context} ctx
 * @returns {string}
 */
export function formatEdited(ctx) {
  let biomeRan = false;
  try {
    const project = ctx.env.CLAUDE_PROJECT_DIR;
    const file = JSON.parse(ctx.input)?.tool_input?.file_path;
    if (!project || typeof file !== 'string' || !extensions.has(extname(file)) || !existsSync(file)) return '';
    const found = target(ctx, project, file);
    if (!found) return '';
    // Biome gets no token or other secret from the environment.
    const env = { PATH: ctx.env.PATH, HOME: ctx.env.HOME };
    biomeRan = true;
    ctx.exec(found.biome, ['check', '--write', '--no-errors-on-unmatched', '--', file], {
      cwd: found.root,
      env,
      encoding: 'utf8',
      stdio: 'ignore',
      timeout: 20_000,
    });
    return '';
  } catch (error) {
    // A hook that cannot run leaves the file as the agent wrote it.
    return failure(error, biomeRan);
  }
}

if (import.meta.main) {
  let text = '';
  try {
    text = formatEdited({ input: readFileSync(0, 'utf8'), env: process.env, exec: execFileSync });
  } catch (error) {
    text = failure(error, false);
  }
  process.stderr.write(text, () => process.exit(0));
}
