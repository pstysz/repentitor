// PreToolUse: injects the ponytail coding rules into the context of an agent on its first code edit.
// The main session and each subagent get them once, tracked by a marker file in the OS temp dir.
// A marker is named <sha256(session_id)>-<sha256(agent_id or "main")>.
// With --reset the hook reads the SessionStart input and deletes the markers of that session,
// so the rules come back after a context compaction or clear.
// Only files of this repository and its worktrees count, judged by the git common dir of CLAUDE_PROJECT_DIR.
// The plugin code loads only when its real path lies inside the plugins directory of the Claude config dir.
// Without the plugin, the context asks for the ponytail skill instead.
// Never sets a permission decision and always exits 0, so a failed hook never blocks an edit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const fallback = 'Before editing code, invoke the ponytail skill and follow its rules.';
const codeDirs = new Set(['packages', 'functions', 'tools', 'test']);
const rootExtensions = new Set(['.ts', '.mjs', '.cjs']);
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
}

function commonDir(cwd) {
  return realpathSync(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
}

function nearestExisting(path) {
  return existsSync(path) ? path : nearestExisting(dirname(path));
}

function inside(path, parent) {
  const rel = relative(parent, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

// The path of the file relative to its checkout root, or null when the file is not in this repository.
function repoRelative(file, project) {
  const abs = resolve(file);
  const dir = nearestExisting(dirname(abs));
  if (commonDir(dir) !== commonDir(project)) return null;
  const top = realpathSync(git(dir, 'rev-parse', '--show-toplevel'));
  const real = join(realpathSync(dir), relative(dir, dirname(abs)), basename(abs));
  return inside(real, top) ? relative(top, real) : null;
}

function isCode(rel) {
  const [first, ...rest] = rel.split(sep);
  if (rest.length === 0) return rootExtensions.has(extname(first));
  if (first === 'app') return rel !== join('app', 'index.html');
  return codeDirs.has(first);
}

function sha(value) {
  return createHash('sha256').update(value).digest('hex');
}

function markerDir() {
  return join(tmpdir(), 'repentitor-ponytail');
}

// True for the first call of an agent. The exclusive create makes the check atomic.
function firstEdit(input) {
  const agent = typeof input.agent_id === 'string' && input.agent_id ? input.agent_id : 'main';
  const dir = markerDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(join(dir, `${sha(String(input.session_id ?? ''))}-${sha(agent)}`), '', { flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

// Deletes the markers of one session. A session without an id has no markers to find.
function resetMarkers(input) {
  if (typeof input?.session_id !== 'string' || !input.session_id) return;
  const prefix = `${sha(input.session_id)}-`;
  const dir = markerDir();
  for (const name of readdirSync(dir)) {
    if (name.startsWith(prefix)) unlinkSync(join(dir, name));
  }
}

function pluginFile(plugins, config) {
  const installed = JSON.parse(readFileSync(join(config, 'plugins/installed_plugins.json'), 'utf8'));
  const found = (installed?.plugins ?? installed)?.['ponytail@repentitor'];
  const entry = [found].flat().find((candidate) => typeof candidate?.installPath === 'string');
  if (!entry) return null;
  const install = realpathSync(resolve(entry.installPath));
  if (!inside(install, plugins)) return null;
  const file = realpathSync(join(install, 'hooks/ponytail-instructions.js'));
  return inside(file, plugins) ? file : null;
}

function rules() {
  try {
    const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    const file = pluginFile(realpathSync(join(config, 'plugins')), config);
    const text = file ? createRequire(import.meta.url)(file).getPonytailInstructions('full') : null;
    return typeof text === 'string' && text.trim() ? text : fallback;
  } catch {
    return fallback;
  }
}

let output = '';
try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if (process.argv.includes('--reset')) {
    resetMarkers(input);
    process.exit(0);
  }
  const project = process.env.CLAUDE_PROJECT_DIR;
  const file = input?.tool_input?.file_path;
  if (project && typeof file === 'string' && file) {
    const rel = repoRelative(file, project);
    if (rel && isCode(rel) && firstEdit(input)) {
      output = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: rules() } });
    }
  }
} catch {
  // A hook that cannot run adds no context and lets the edit proceed.
}
if (output) process.stdout.write(output, () => process.exit(0));
else process.exit(0);
