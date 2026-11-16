import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const globalOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
const pieces = /'([^']*)'?|"((?:\\[\s\S]|[^"\\])*)"?|\\(\n|[\s\S]?)|(\n|[;&|()])|([^\S\n]+)|([^\s'"\\;&|()]+)/g;

function pieceText({ single, double, escaped, plain }) {
  if (single !== undefined) return single;
  if (double !== undefined) return double.replace(/\\([\s\S])/g, '$1');
  if (escaped !== undefined) return escaped === '\n' ? '' : escaped;
  return plain;
}

function tokenize(command) {
  const segments = [[]];
  let token = null;
  for (const [, single, double, escaped, separator, space, plain] of command.matchAll(pieces)) {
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

function decide(command) {
  if (/core\.hookspath/i.test(command)) return { decision: 'deny', reason: 'Changing the git hooks path is blocked.' };
  if (command.includes('--no-veri')) return { decision: 'deny', reason: 'Skipping git hooks is blocked.' };
  if (tokenize(command).some(commitSkippingHooks)) return { decision: 'deny', reason: 'git commit -n skips the hooks and is blocked.' };
  if (/\.githooks|\.gitleaks\.toml/.test(command)) return { decision: 'ask', reason: 'The command names .githooks or .gitleaks.toml.' };
  return null;
}

function texts(input) {
  const { command, code, path, commands } = input ?? {};
  const entries = Array.isArray(commands) ? commands.map((entry) => entry?.command) : [];
  return [command, code, path, ...entries].filter((text) => typeof text === 'string');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'))?.tool_input;
  } catch (error) {
    console.error(`guard-bash: unparsable input: ${error.message}`);
    process.exit(2);
  }
  const decisions = texts(input).map(decide).filter(Boolean);
  const chosen = decisions.find(({ decision }) => decision === 'deny') ?? decisions[0];
  if (chosen) {
    const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: chosen.decision, permissionDecisionReason: chosen.reason };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  }
}
