// PreToolUse guard for agent shell commands: Bash, Monitor and the context-mode code tools.
// It denies commands that would skip the git hooks: git commit -n in any flag cluster,
// --no-verify and its abbreviations, and any change of the hooks path key.
// It asks the owner before a command that names a guard file: .githooks, .gitleaks.toml,
// .claude/settings, .claude/hooks, .claude/marketplace or commitlint.config.
// The scan is static text, so deliberate obfuscation can pass. The owner prompt stays the main control.
// Any error exits 2, which blocks the call.
import { readFileSync } from 'node:fs';

/** @typedef {{ decision: 'deny' | 'ask', reason: string }} Decision */

const maxDepth = 8;
const globalOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--attr-source', '--config-env']);
const pieces = /'([^']*)'?|"((?:\\[\s\S]|[^"\\])*)"?|\\(\n|[\s\S]?)|(\n|[;&|()`])|([^\S\n]+)|([^\s'"\\;&|()`]+)/g;

/**
 * @param {{ single: string | undefined, double: string | undefined, escaped: string | undefined, plain: string | undefined }} piece
 * @returns {string | undefined}
 */
function pieceText({ single, double, escaped, plain }) {
  if (single !== undefined) return single;
  if (double !== undefined) return double.replace(/\\\n|\\([\s\S])/g, '$1');
  return escaped ?? plain;
}

/**
 * @param {string} command
 * @returns {string[][]}
 */
function tokenize(command) {
  /** @type {string[]} */
  let current = [];
  const segments = [current];
  /** @type {string | null} */
  let token = null;
  for (const [, single, double, escaped, separator, space, plain] of command.matchAll(pieces)) {
    if (escaped === '\n') continue;
    if (separator === undefined && space === undefined) {
      token = (token ?? '') + pieceText({ single, double, escaped, plain });
      continue;
    }
    if (token !== null) current.push(token);
    token = null;
    if (separator !== undefined && current.length > 0) {
      current = [];
      segments.push(current);
    }
  }
  if (token !== null) current.push(token);
  return segments;
}

/**
 * @param {string[]} segment
 * @param {number} gitAt
 * @returns {string[] | null}
 */
function commitArgs(segment, gitAt) {
  let i = gitAt + 1;
  let arg = segment[i];
  while (arg?.startsWith('-')) {
    i += globalOptionsWithValue.has(arg) ? 2 : 1;
    arg = segment[i];
  }
  return arg === 'commit' ? segment.slice(i + 1) : null;
}

/**
 * @param {string} cluster
 * @returns {'n' | 'value' | 'none'}
 */
function scanCluster(cluster) {
  for (let k = 0; k < cluster.length; k++) {
    const flag = cluster.charAt(k);
    if (flag === 'n') return 'n';
    if ('mFCct'.includes(flag)) return k === cluster.length - 1 ? 'value' : 'none';
    if ('Su'.includes(flag)) return 'none';
  }
  return 'none';
}

/**
 * @param {string[]} args
 * @returns {boolean}
 */
function hasShortN(args) {
  for (let j = 0; j < args.length && args[j] !== '--'; j++) {
    const arg = args[j];
    if (arg === undefined || !/^-[^-]/.test(arg)) continue;
    const found = scanCluster(arg.slice(1));
    if (found === 'n') return true;
    if (found === 'value') j++;
  }
  return false;
}

/**
 * @param {string[]} segment
 * @returns {boolean}
 */
function commitSkippingHooks(segment) {
  return segment.some((token, at) => {
    if (token !== 'git' && !token.endsWith('/git')) return false;
    const args = commitArgs(segment, at);
    return args !== null && hasShortN(args);
  });
}

/**
 * @param {string[]} views
 * @param {string[][]} segments
 * @returns {Decision | null}
 */
function ownDecision(views, segments) {
  if (views.some((view) => /hookspath/i.test(view))) return { decision: 'deny', reason: 'Changing the git hooks path is blocked.' };
  if (views.some((view) => view.includes('--no-veri'))) return { decision: 'deny', reason: 'Skipping git hooks is blocked.' };
  if (segments.some(commitSkippingHooks)) return { decision: 'deny', reason: 'git commit -n skips the hooks and is blocked.' };
  if (views.some((view) => /\.githooks|\.gitleaks\.toml|\.claude\/(settings|hooks|marketplace)\b|commitlint\.config/.test(view)))
    return { decision: 'ask', reason: 'The command names a protected harness file.' };
  return null;
}

/**
 * @param {string} command
 * @param {number} [depth]
 * @returns {Decision | null}
 */
function decide(command, depth = 0) {
  if (depth > maxDepth) return { decision: 'deny', reason: 'The command nests quoted shell code too deeply to inspect.' };
  const segments = tokenize(command);
  const views = [command, segments.map((segment) => segment.join(' ')).join('\n')];
  const nested = segments
    .flat()
    .filter((token) => /\s/.test(token))
    .map((token) => decide(token, depth + 1));
  const found = [ownDecision(views, segments), ...nested].filter((decision) => decision !== null);
  return found.find(({ decision }) => decision === 'deny') ?? found[0] ?? null;
}

/**
 * @param {{ command?: unknown, code?: unknown, path?: unknown, file?: unknown, commands?: unknown } | null | undefined} input
 * @returns {string[]}
 */
function texts(input) {
  const { command, code, path, file, commands } = input ?? {};
  const entries = Array.isArray(commands) ? commands.map((entry) => entry?.command ?? entry) : [];
  return [command, code, path, file, ...entries].filter((text) => typeof text === 'string');
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8'))?.tool_input;
  const decisions = texts(input)
    .map((text) => decide(text))
    .filter((decision) => decision !== null);
  const chosen = decisions.find(({ decision }) => decision === 'deny') ?? decisions[0];
  if (chosen) {
    const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: chosen.decision, permissionDecisionReason: chosen.reason };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  }
} catch (error) {
  console.error(`guard-bash: ${/** @type {Error} */ (error).message}`);
  process.exit(2);
}
