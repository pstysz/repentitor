// PreToolUse guard for agent shell commands: Bash, Monitor and the context-mode code tools.
// It denies commands that would skip the git hooks: git commit -n in any flag cluster,
// --no-verify and its abbreviations, and any change of the hooks path key.
// It asks the owner before a command that names the .claude directory itself or a guard file: .githooks,
// .gitleaks.toml, .claude/settings, .claude/hooks, .claude/marketplace or commitlint.config.
// The scan is static text, so deliberate obfuscation can pass. The owner prompt stays the main control.
// Any error exits 2, which blocks the call.
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const maxDepth = 8;
const protectedFile = /\.githooks|\.gitleaks\.toml|\.claude\/(settings|hooks|marketplace)\b|commitlint\.config/;
const messageHint = 'If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const globalOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--attr-source', '--config-env']);
const pieces = /'([^']*)'?|"((?:\\[\s\S]|[^"\\])*)"?|\\(\n|[\s\S]?)|(\$\(|`)|(\n|[;&|()])|([^\S\n]+)|((?:[^\s'"\\;&|()`$]|\$(?!\())+)/g;

const parenScan = /'[^']*'?|"(?:\\[\s\S]|[^"\\])*"?|\\[\s\S]?|[()]|[^'"\\()]+/g;
const backtickScan = /\\[\s\S]?|`|[^\\`]+/g;

function pieceText({ single, double, escaped, plain }) {
  if (single !== undefined) return single;
  if (double !== undefined) return double.replace(/\\\n|\\([\s\S])/g, '$1');
  return escaped ?? plain;
}

function substitutionEnd(text, from, opener) {
  const backtick = opener === '`';
  const scan = backtick ? backtickScan : parenScan;
  let depth = 1;
  scan.lastIndex = from;
  for (let match = scan.exec(text); match; match = scan.exec(text)) {
    if (!backtick && match[0] === '(') depth++;
    else if (match[0] === (backtick ? '`' : ')') && --depth === 0) return match.index;
  }
  return text.length;
}

function readSubstitution(command, opener, substitutions) {
  const from = pieces.lastIndex;
  const end = substitutionEnd(command, from, opener);
  const inner = command.slice(from, end);
  substitutions.push(opener === '`' ? inner.replace(/\\([\\`$])/g, '$1') : inner);
  pieces.lastIndex = end + 1;
  return '$()';
}

function closeWord(segments, token, separator) {
  if (token !== null) segments.at(-1).push(token);
  if (separator !== undefined && segments.at(-1).length > 0) segments.push([]);
}

function tokenize(command) {
  const segments = [[]];
  const substitutions = [];
  let token = null;
  pieces.lastIndex = 0;
  for (let match = pieces.exec(command); match; match = pieces.exec(command)) {
    const [, single, double, escaped, opener, separator, space, plain] = match;
    if (escaped === '\n') continue;
    if (separator === undefined && space === undefined) {
      const text = opener === undefined ? pieceText({ single, double, escaped, plain }) : readSubstitution(command, opener, substitutions);
      token = `${token ?? ''}${text}`;
      continue;
    }
    closeWord(segments, token, separator);
    token = null;
  }
  if (token !== null) segments.at(-1).push(token);
  return { segments, substitutions };
}

function commitArgs(segment, gitAt) {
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
  return segment.some((token, at) => {
    if (token !== 'git' && !token.endsWith('/git')) return false;
    const args = commitArgs(segment, at);
    return args !== null && hasShortN(args);
  });
}

function namesClaudeDirectory(segments) {
  return segments.flat().some((token) => {
    const path = posix.normalize(token);
    return /(^|\/)\.claude\/?$|(^|\/)\.claude\/[^/]*[*?[{]/.test(path) || protectedFile.test(path);
  });
}

function ownDecision(views, segments) {
  if (views.some((view) => /hookspath/i.test(view))) return { decision: 'deny', reason: `Changing the git hooks path is blocked. ${messageHint}` };
  if (views.some((view) => view.includes('--no-veri'))) return { decision: 'deny', reason: `Skipping git hooks is blocked. ${messageHint}` };
  if (segments.some(commitSkippingHooks)) return { decision: 'deny', reason: 'git commit -n skips the hooks and is blocked.' };
  if (views.some((view) => protectedFile.test(view)) || namesClaudeDirectory(segments))
    return { decision: 'ask', reason: 'The command names a protected harness file.' };
  return null;
}

function decide(command, depth = 0) {
  if (depth > maxDepth) return { decision: 'deny', reason: 'The command nests quoted shell code too deeply to inspect.' };
  const { segments, substitutions } = tokenize(command);
  const views = [command, segments.map((segment) => segment.join(' ')).join('\n')];
  const nested = [...segments.flat().filter((token) => /\s/.test(token)), ...substitutions].map((text) => decide(text, depth + 1));
  const found = [ownDecision(views, segments), ...nested].filter(Boolean);
  return found.find(({ decision }) => decision === 'deny') ?? found[0] ?? null;
}

function texts(input) {
  const { command, code, path, file, commands } = input ?? {};
  const entries = Array.isArray(commands) ? commands.map((entry) => entry?.command ?? entry) : [];
  return [command, code, path, file, ...entries].filter((text) => typeof text === 'string');
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8'))?.tool_input;
  const decisions = texts(input)
    .map((text) => decide(text))
    .filter(Boolean);
  const chosen = decisions.find(({ decision }) => decision === 'deny') ?? decisions[0];
  if (chosen) {
    const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: chosen.decision, permissionDecisionReason: chosen.reason };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  }
} catch (error) {
  console.error(`guard-bash: ${error.message}`);
  process.exit(2);
}
