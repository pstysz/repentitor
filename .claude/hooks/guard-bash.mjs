// PreToolUse guard for agent shell commands: Bash, Monitor and the context-mode code tools.
// It denies commands that would skip the git hooks: git commit -n in any flag cluster,
// --no-verify and its abbreviations, and any change of the hooks path key.
// It asks the owner before a command that names the .claude directory itself or a guard file: .githooks,
// .gitleaks.toml, .claude/settings, .claude/hooks, .claude/marketplace or commitlint.config.
// The scan is static text, so deliberate obfuscation can pass. eval, aliases, shell functions and variables that hold paths are not followed. The owner prompt stays the main control.
// Any error exits 2, which blocks the call.
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const maxDepth = 8;
const protectedFile = /\.githooks|\.gitleaks\.toml|\.claude\/(settings|hooks|marketplace)\b|commitlint\.config/i;
const messageHint = 'If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const globalOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--attr-source', '--config-env']);
const longOptionsWithValue = new Set(['--message', '--file', '--git-dir', '--work-tree']);
const braceGroup = /\{([^{}]*,[^{}]*)\}/;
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

function readSubstitution(command, opener, substitutions, at) {
  const from = pieces.lastIndex;
  const end = substitutionEnd(command, from, opener);
  const inner = command.slice(from, end);
  substitutions.push({ at, text: opener === '`' ? inner.replace(/\\([\\`$])/g, '$1') : inner });
  pieces.lastIndex = end + 1;
  return '$()';
}

function closeWord(words, word, separator) {
  if (word.token !== null) words.segments.at(-1).push(word.token);
  if (word.glob) words.globbing.add(word.token);
  if (separator !== undefined && words.segments.at(-1).length > 0) words.segments.push([]);
}

function tokenize(command) {
  const words = { segments: [[]], substitutions: [], globbing: new Set() };
  let word = { token: null, glob: false };
  pieces.lastIndex = 0;
  for (let match = pieces.exec(command); match; match = pieces.exec(command)) {
    const [, single, double, escaped, opener, separator, space, plain] = match;
    if (escaped === '\n') continue;
    if (separator === undefined && space === undefined) {
      const at = words.segments.length - 1;
      const text = opener === undefined ? pieceText({ single, double, escaped, plain }) : readSubstitution(command, opener, words.substitutions, at);
      word = { token: `${word.token ?? ''}${text}`, glob: word.glob || /[*?[{]/.test(plain ?? '') };
      continue;
    }
    closeWord(words, word, separator);
    word = { token: null, glob: false };
  }
  closeWord(words, word);
  return words;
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

function isGit(token) {
  return token === 'git' || token.endsWith('/git');
}

function valueLetter(token) {
  return /^-[^-]/.test(token) ? token.search(/[mFCctSu]/) : -1;
}

function nextValue(token) {
  if (longOptionsWithValue.has(token)) return 'exempt';
  const at = valueLetter(token);
  if (at !== token.length - 1 || 'Su'.includes(token[at])) return null;
  return 'mFC'.includes(token[at]) ? 'exempt' : 'checked';
}

function hasExemptValue(token) {
  const dollar = token.indexOf('$');
  const equals = token.indexOf('=');
  if (token.startsWith('--')) return equals !== -1 && equals < dollar && longOptionsWithValue.has(token.slice(0, equals));
  const at = valueLetter(token);
  return at !== -1 && at < dollar && 'mFC'.includes(token[at]);
}

function expandsGitArgument(segment) {
  const gitAt = segment.findIndex(isGit);
  for (let at = gitAt + 1; gitAt !== -1 && at < segment.length; at++) {
    const value = nextValue(segment[at]);
    if (segment[at].includes('$') && !hasExemptValue(segment[at])) return true;
    if (value !== null) at++;
    if (value === 'checked' && segment[at]?.includes('$')) return true;
  }
  return false;
}

function commitWith(segment, test) {
  return segment.some((token, at) => {
    if (!isGit(token)) return false;
    const args = commitArgs(segment, at);
    return args !== null && test(args);
  });
}

function directoryTarget(segment) {
  const [first, second] = segment;
  if (first === 'cd' || first === 'pushd') return segment.slice(1).find((token) => !token.startsWith('-'));
  if ((first === 'builtin' || first === 'command') && second === 'cd') return segment.slice(2).find((token) => !token.startsWith('-'));
  return undefined;
}

function movedDirectories(dirs, segment) {
  const target = directoryTarget(segment);
  return target === undefined ? dirs : [...dirs, posix.isAbsolute(target) ? target : posix.join(dirs.at(-1), target)];
}

function insideHarness(dir) {
  return posix
    .normalize(dir)
    .replace(/\.claude\/worktrees\/[^/]+/gi, '')
    .split('/')
    .some((part) => part.toLowerCase() === '.claude');
}

function walk({ segments, substitutions }, start) {
  const steps = { nested: [], paths: [], moves: [] };
  let dirs = start;
  segments.forEach((segment, at) => {
    const texts = [...segment.filter((token) => /\s/.test(token)), ...substitutions.filter((sub) => sub.at === at).map((sub) => sub.text)];
    steps.nested.push(...texts.map((text) => ({ text, dirs })));
    steps.paths.push(...segment.map((token) => ({ token, dirs })));
    const next = movedDirectories(dirs, segment);
    if (next !== dirs) steps.moves.push(next.at(-1));
    dirs = next;
  });
  return steps;
}

function entersHarness({ nested, moves }) {
  return moves.some((dir, at) => insideHarness(dir) && (nested.length > 0 || at < moves.length - 1));
}

function braceWords(token) {
  const group = braceGroup.exec(token);
  if (!group) return [token];
  return group[1].split(',').map((choice) => `${token.slice(0, group.index)}${choice}${token.slice(group.index + group[0].length)}`);
}

function globsClaudeName(path) {
  return path.split('/').some((part) => {
    const prefix = part.split(/[*?[{]/, 1)[0];
    const suffix = part
      .split(/[*?[\]{}]/)
      .at(-1)
      .split('$', 1)[0];
    return prefix !== part && prefix.startsWith('.') && '.claude'.startsWith(prefix.toLowerCase()) && '.claude'.endsWith(suffix.toLowerCase());
  });
}

function namesClaudePath(token, glob) {
  const path = posix.normalize(token);
  if (/(^|\/)\.claude\/?$/i.test(path) || protectedFile.test(path)) return true;
  return glob && (/(^|\/)\.claude\/[^/]*[*?[{]/i.test(path) || globsClaudeName(path) || braceGroup.test(path));
}

function namesClaudeDirectory(paths, globbing) {
  return paths.some(({ token, dirs }) => {
    const glob = globbing.has(token);
    return (glob ? braceWords(token) : [token]).some((word) => {
      const joined = word.startsWith('-') || posix.isAbsolute(word) ? [] : dirs.map((dir) => posix.join(dir, word));
      return [word, ...joined].some((path) => namesClaudePath(path, glob));
    });
  });
}

function ownDecision(views, { segments, globbing }, steps) {
  if (views.some((view) => /hookspath/i.test(view))) return { decision: 'deny', reason: `Changing the git hooks path is blocked. ${messageHint}` };
  if (views.some((view) => view.includes('--no-veri'))) return { decision: 'deny', reason: `Skipping git hooks is blocked. ${messageHint}` };
  if (segments.some((segment) => commitWith(segment, hasShortN)))
    return { decision: 'deny', reason: 'git commit -n skips the hooks and is blocked.' };
  if (views.some((view) => protectedFile.test(view)) || namesClaudeDirectory(steps.paths, globbing) || entersHarness(steps))
    return { decision: 'ask', reason: 'The command names a protected harness file.' };
  if (segments.some(expandsGitArgument)) return { decision: 'ask', reason: 'A git argument comes from an expansion the guard cannot read.' };
  return null;
}

function decide(command, dirs, depth = 0) {
  if (depth > maxDepth) return { decision: 'deny', reason: 'The command nests quoted shell code too deeply to inspect.' };
  const words = tokenize(command);
  const views = [command, words.segments.map((segment) => segment.join(' ')).join('\n')];
  const steps = walk(words, dirs);
  const nested = steps.nested.map(({ text, dirs: inner }) => decide(text, inner, depth + 1));
  const found = [ownDecision(views, words, steps), ...nested].filter(Boolean);
  return found.find(({ decision }) => decision === 'deny') ?? found[0] ?? null;
}

function texts(input) {
  const { command, code, path, file, commands } = input ?? {};
  const entries = Array.isArray(commands) ? commands.map((entry) => entry?.command ?? entry) : [];
  return [command, code, path, file, ...entries].filter((text) => typeof text === 'string');
}

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const cwd = typeof event?.cwd === 'string' ? event.cwd : '.';
  const decisions = texts(event?.tool_input)
    .map((text) => decide(text, [cwd]))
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
