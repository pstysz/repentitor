import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const maxDepth = 8;
const globalOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--attr-source', '--config-env']);
const pieces = /'([^']*)'?|"((?:\\[\s\S]|[^"\\])*)"?|\\(\n|[\s\S]?)|(\n|[;&|()`])|([^\S\n]+)|([^\s'"\\;&|()`]+)/g;

function pieceText({ single, double, escaped, plain }) {
  if (single !== undefined) return single;
  if (double !== undefined) return double.replace(/\\\n|\\([\s\S])/g, '$1');
  return escaped ?? plain;
}

function tokenize(command) {
  const segments = [[]];
  let token = null;
  for (const [, single, double, escaped, separator, space, plain] of command.matchAll(pieces)) {
    if (escaped === '\n') continue;
    if (separator === undefined && space === undefined) {
      token = (token ?? '') + pieceText({ single, double, escaped, plain });
      continue;
    }
    if (token !== null) segments.at(-1).push(token);
    token = null;
    if (separator !== undefined && segments.at(-1).length > 0) segments.push([]);
  }
  if (token !== null) segments.at(-1).push(token);
  return segments;
}

function commitArgs(segment) {
  const gitAt = segment.findIndex((token) => token === 'git' || token.endsWith('/git'));
  if (gitAt === -1) return null;
  let i = gitAt + 1;
  while (segment[i]?.startsWith('-')) i += globalOptionsWithValue.has(segment[i]) ? 2 : 1;
  return segment[i] === 'commit' ? segment.slice(i + 1) : null;
}

function scanCluster(cluster) {
  for (let k = 0; k < cluster.length; k++) {
    if (cluster[k] === 'n') return 'n';
    if ('mFCct'.includes(cluster[k])) return k === cluster.length - 1 ? 'value' : 'none';
    if ('Su'.includes(cluster[k])) return 'none';
  }
  return 'none';
}

function hasShortN(args) {
  for (let j = 0; j < args.length && args[j] !== '--'; j++) {
    if (!/^-[^-]/.test(args[j])) continue;
    const found = scanCluster(args[j].slice(1));
    if (found === 'n') return true;
    if (found === 'value') j++;
  }
  return false;
}

function commitSkippingHooks(segment) {
  const args = commitArgs(segment);
  return args !== null && hasShortN(args);
}

function ownDecision(views, segments) {
  if (views.some((view) => /hookspath/i.test(view))) return { decision: 'deny', reason: 'Changing the git hooks path is blocked.' };
  if (views.some((view) => view.includes('--no-veri'))) return { decision: 'deny', reason: 'Skipping git hooks is blocked.' };
  if (segments.some(commitSkippingHooks)) return { decision: 'deny', reason: 'git commit -n skips the hooks and is blocked.' };
  if (views.some((view) => /\.githooks|\.gitleaks\.toml/.test(view)))
    return { decision: 'ask', reason: 'The command names .githooks or .gitleaks.toml.' };
  return null;
}

function decide(command, depth = 0) {
  if (depth > maxDepth) return { decision: 'deny', reason: 'The command nests quoted shell code too deeply to inspect.' };
  const segments = tokenize(command);
  const views = [command, segments.map((segment) => segment.join(' ')).join('\n')];
  const nested = segments
    .flat()
    .filter((token) => /\s/.test(token))
    .map((token) => decide(token, depth + 1));
  const found = [ownDecision(views, segments), ...nested].filter(Boolean);
  return found.find(({ decision }) => decision === 'deny') ?? found[0] ?? null;
}

function texts(input) {
  const { command, code, path, file, commands } = input ?? {};
  const entries = Array.isArray(commands) ? commands.map((entry) => entry?.command ?? entry) : [];
  return [command, code, path, file, ...entries].filter((text) => typeof text === 'string');
}

try {
  if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    const input = JSON.parse(readFileSync(0, 'utf8'))?.tool_input;
    const decisions = texts(input)
      .map((text) => decide(text))
      .filter(Boolean);
    const chosen = decisions.find(({ decision }) => decision === 'deny') ?? decisions[0];
    if (chosen) {
      const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: chosen.decision, permissionDecisionReason: chosen.reason };
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
    }
  }
} catch (error) {
  console.error(`guard-bash: ${error.message}`);
  process.exit(2);
}
