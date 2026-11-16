// PreToolUse guard for agent shell commands: Bash, Monitor and the context-mode code tools.
// It denies commands that would skip the git hooks: git commit -n in any flag cluster,
// --no-verify and its abbreviations, and any change of the hooks path key.
// It asks the owner before a command that names the .claude directory itself or a guard file: .githooks,
// .gitleaks.toml, .claude/settings, .claude/hooks, .claude/marketplace or commitlint.config.
// The scan is static text, so deliberate obfuscation can pass. eval, aliases, shell functions and variables that hold paths are not followed. The owner prompt stays the main control.
// Any error exits 2, which blocks the call.
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

/** @typedef {{ decision: 'deny' | 'ask', reason: string }} Decision */
/** @typedef {{ single: string | undefined, double: string | undefined, escaped: string | undefined, plain: string | undefined }} Piece */
/** @typedef {{ at: number, text: string }} Substitution */
/** @typedef {{ segments: string[][], substitutions: Substitution[], globbing: Set<string>, expanding: Set<string>, splitting: Set<string> }} Words */
/** @typedef {{ token: string | null, glob: boolean, expands: boolean, splits: boolean }} Word */
/** @typedef {{ text: string, dirs: string[] }} NestedStep */
/** @typedef {{ token: string, dirs: string[] }} PathStep */
/** @typedef {{ nested: NestedStep[], paths: PathStep[], moves: string[] }} Steps */

const maxDepth = 8;
const protectedFile = /\.githooks|\.gitleaks\.toml|\.claude\/(settings|hooks|marketplace)\b|commitlint\.config/i;
const messageHint = 'If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const pathHint = 'If the path is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const globalOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--attr-source', '--config-env']);
const longOptionsWithValue = [
  '--message',
  '--file',
  '--template',
  '--reuse-message',
  '--reedit-message',
  '--author',
  '--date',
  '--cleanup',
  '--trailer',
  '--fixup',
  '--squash',
  '--pathspec-from-file',
  '--git-dir',
  '--work-tree',
];
const braceGroup = /\{([^{}]*,[^{}]*)\}/;
const pieces = /'([^']*)'?|(")|\\(\n|[\s\S]?)|(\$\(|`)|(\n|[;|()]|(?<![<>])&(?!>))|([^\S\n]+)|((?:[^\s'"\\;&|()`$]|\$(?!\()|(?<=[<>])&|&(?=>))+)/g;

const parenScan = /'[^']*'?|"(?:\\[\s\S]|[^"\\])*"?|\\[\s\S]?|[()]|[^'"\\()]+/g;
const backtickScan = /\\[\s\S]?|`|[^\\`]+/g;

/**
 * @param {Piece} piece
 * @returns {string | undefined}
 */
function pieceText({ single, double, escaped, plain }) {
  if (single !== undefined) return single;
  if (double !== undefined) return double.replace(/\\\n|\\([\s\S])/g, '$1');
  return escaped ?? plain;
}

/**
 * @param {string} text
 * @param {number} from
 * @param {string} opener
 * @returns {number}
 */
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

/**
 * @param {string} command
 * @param {string} opener
 * @param {Substitution[]} substitutions
 * @param {number} at
 * @returns {string}
 */
function readSubstitution(command, opener, substitutions, at) {
  const from = pieces.lastIndex;
  const end = substitutionEnd(command, from, opener);
  const inner = command.slice(from, end);
  substitutions.push({ at, text: opener === '`' ? inner.replace(/\\([\\`$])/g, '$1') : inner });
  pieces.lastIndex = end + 1;
  return '$()';
}

/**
 * @param {string} text
 * @param {number} at
 * @returns {number}
 */
function skipSubstitution(text, at) {
  const opener = text.startsWith('$(', at) ? '$(' : '`';
  const end = substitutionEnd(text, at + opener.length, opener);
  return end < text.length ? end : at;
}

/**
 * @param {string} text
 * @param {number} from
 * @returns {number}
 */
function quoteEnd(text, from) {
  for (let at = from; at < text.length; at++) {
    const char = text.charAt(at);
    if (char === '\\') at++;
    else if (char === '"') return at;
    else if (char === '`' || text.startsWith('$(', at)) at = skipSubstitution(text, at);
  }
  return text.length;
}

/**
 * @param {string} command
 * @returns {string}
 */
function readDouble(command) {
  const from = pieces.lastIndex;
  const end = quoteEnd(command, from);
  pieces.lastIndex = end + 1;
  return command.slice(from, end);
}

/**
 * @param {Words} words
 * @param {Word} word
 * @param {string} [separator]
 */
function closeWord(words, word, separator) {
  const current = words.segments.at(-1) ?? [];
  if (word.token !== null) current.push(word.token);
  if (word.glob && word.token !== null) words.globbing.add(word.token);
  if (word.expands && word.token !== null) words.expanding.add(word.token);
  if (word.splits && word.token !== null) words.splitting.add(word.token);
  if (separator !== undefined && current.length > 0) words.segments.push([]);
}

/**
 * @param {string} command
 * @param {RegExpExecArray} match
 * @param {Words} words
 * @param {Word} word
 * @returns {Word}
 */
function extendWord(command, match, words, word) {
  const [, single, quote, escaped, opener, , , plain] = match;
  const at = words.segments.length - 1;
  const double = quote === undefined ? undefined : readDouble(command);
  const text = opener === undefined ? pieceText({ single, double, escaped, plain }) : readSubstitution(command, opener, words.substitutions, at);
  const splits = opener !== undefined || (plain ?? '').includes('$');
  return {
    token: `${word.token ?? ''}${text}`,
    glob: word.glob || /[*?[{]/.test(plain ?? ''),
    expands: word.expands || splits || /[$`]/.test((double ?? '').replace(/\\[\s\S]/g, '')),
    splits: word.splits || splits,
  };
}

/**
 * @param {string} command
 * @returns {Words}
 */
function tokenize(command) {
  /** @type {Words} */
  const words = { segments: [[]], substitutions: [], globbing: new Set(), expanding: new Set(), splitting: new Set() };
  /** @type {Word} */
  let word = { token: null, glob: false, expands: false, splits: false };
  pieces.lastIndex = 0;
  for (let match = pieces.exec(command); match; match = pieces.exec(command)) {
    const [, , , escaped, , separator, space] = match;
    if (escaped === '\n') continue;
    if (separator === undefined && space === undefined) {
      word = extendWord(command, match, words, word);
      continue;
    }
    closeWord(words, word, separator);
    word = { token: null, glob: false, expands: false, splits: false };
  }
  closeWord(words, word);
  return words;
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
    const arg = args[j] ?? '';
    if (takesLongValue(arg)) j++;
    if (!/^-[^-]/.test(arg)) continue;
    const found = scanCluster(arg.slice(1));
    if (found === 'n') return true;
    if (found === 'value') j++;
  }
  return false;
}

/**
 * @param {string} token
 * @returns {boolean}
 */
function isGit(token) {
  return token === 'git' || token.endsWith('/git');
}

/**
 * @param {string} token
 * @returns {number}
 */
function valueLetter(token) {
  return /^-[^-]/.test(token) ? token.search(/[mFCctSu]/) : -1;
}

/**
 * @param {string} token
 * @returns {boolean}
 */
function takesLongValue(token) {
  return token.length >= 5 && longOptionsWithValue.some((name) => name.startsWith(token));
}

/**
 * @param {string} token
 * @returns {'exempt' | 'checked' | null}
 */
function nextValue(token) {
  if (takesLongValue(token)) return 'exempt';
  const at = valueLetter(token);
  const letter = token.charAt(at);
  if (at !== token.length - 1 || /[Su]/.test(letter)) return null;
  return /[mFC]/.test(letter) ? 'exempt' : 'checked';
}

/**
 * @param {string} token
 * @returns {boolean}
 */
function hasExemptValue(token) {
  const dollar = token.indexOf('$');
  const equals = token.indexOf('=');
  if (token.startsWith('--')) return equals !== -1 && equals < dollar && takesLongValue(token.slice(0, equals));
  const at = valueLetter(token);
  return at !== -1 && at < dollar && 'mFC'.includes(token.charAt(at));
}

/**
 * @param {string[]} segment
 * @returns {boolean}
 */
function feedsGit(segment) {
  const xargsAt = segment.findIndex((token) => token === 'xargs' || token.endsWith('/xargs'));
  return xargsAt !== -1 && segment.slice(xargsAt + 1).some(isGit);
}

/**
 * @param {string[]} segment
 * @param {Words} words
 * @returns {boolean}
 */
function expandsGitArgument(segment, { expanding, splitting }) {
  const gitAt = segment.findIndex(isGit);
  for (let at = gitAt + 1; gitAt !== -1 && at < segment.length; at++) {
    const token = segment[at] ?? '';
    const value = nextValue(token);
    if (splitting.has(token) || (expanding.has(token) && !hasExemptValue(token))) return true;
    if (value === null) continue;
    at++;
    if ((value === 'checked' ? expanding : splitting).has(segment[at] ?? '')) return true;
  }
  return false;
}

/**
 * @param {string[]} segment
 * @param {(args: string[]) => boolean} test
 * @returns {boolean}
 */
function commitWith(segment, test) {
  return segment.some((token, at) => {
    if (!isGit(token)) return false;
    const args = commitArgs(segment, at);
    return args !== null && test(args);
  });
}

/**
 * @param {string[]} segment
 * @param {number} gitAt
 * @returns {boolean}
 */
function aliasAt(segment, gitAt) {
  for (let at = gitAt + 1; segment[at]?.startsWith('-'); at++) {
    const token = segment[at] ?? '';
    const value = token === '-c' || token === '--config-env' ? (segment[at + 1] ?? '') : token.replace(/^--config-env=/, '');
    if (value !== token && /^alias\./i.test(value)) return true;
    if (globalOptionsWithValue.has(token)) at++;
  }
  return false;
}

/**
 * @param {string[]} segment
 * @returns {boolean}
 */
function definesAlias(segment) {
  return segment.some((token, at) => isGit(token) && aliasAt(segment, at));
}

/**
 * @param {string[]} segment
 * @returns {string | undefined}
 */
function directoryTarget(segment) {
  const [first, second] = segment;
  if (first === 'cd' || first === 'pushd') return segment.slice(1).find((token) => !token.startsWith('-'));
  if ((first === 'builtin' || first === 'command') && second === 'cd') return segment.slice(2).find((token) => !token.startsWith('-'));
  return undefined;
}

/**
 * @param {string[]} dirs
 * @param {string[]} segment
 * @returns {string | undefined}
 */
function movedDirectory(dirs, segment) {
  const target = directoryTarget(segment);
  if (target === undefined) return undefined;
  return posix.isAbsolute(target) ? target : posix.join(dirs.at(-1) ?? '.', target);
}

/**
 * @param {string} dir
 * @returns {boolean}
 */
function insideHarness(dir) {
  return posix
    .normalize(dir)
    .replace(/\.claude\/worktrees\/[^/]+/gi, '')
    .split('/')
    .some((part) => part.toLowerCase() === '.claude');
}

/**
 * @param {Words} words
 * @param {string[]} start
 * @returns {Steps}
 */
function walk({ segments, substitutions }, start) {
  /** @type {Steps} */
  const steps = { nested: [], paths: [], moves: [] };
  let dirs = start;
  segments.forEach((segment, at) => {
    const texts = [...segment.filter((token) => /\s/.test(token)), ...substitutions.filter((sub) => sub.at === at).map((sub) => sub.text)];
    steps.nested.push(...texts.map((text) => ({ text, dirs })));
    steps.paths.push(...segment.map((token) => ({ token, dirs })));
    const moved = movedDirectory(dirs, segment);
    if (moved === undefined) return;
    steps.moves.push(moved);
    dirs = [...dirs, moved];
  });
  return steps;
}

/**
 * @param {Steps} steps
 * @returns {boolean}
 */
function entersHarness({ nested, moves }) {
  return moves.some((dir, at) => insideHarness(dir) && (nested.length > 0 || at < moves.length - 1));
}

/**
 * @param {string} token
 * @returns {string[]}
 */
function braceWords(token) {
  const group = braceGroup.exec(token);
  const choices = group?.[1];
  if (!group || choices === undefined) return [token];
  return choices.split(',').map((choice) => `${token.slice(0, group.index)}${choice}${token.slice(group.index + group[0].length)}`);
}

/**
 * @param {string} path
 * @param {number} minPrefix
 * @returns {boolean}
 */
function globsClaudeName(path, minPrefix) {
  return path.split('/').some((part) => {
    const prefix = part.split(/[*?[{]/, 1)[0] ?? '';
    const tail = part.split(/[*?[\]{}]/).at(-1) ?? '';
    return (
      prefix !== part &&
      prefix.length >= minPrefix &&
      prefix.startsWith('.') &&
      '.claude'.startsWith(prefix.toLowerCase()) &&
      (tail.includes('$') || '.claude'.endsWith(tail.toLowerCase()))
    );
  });
}

/**
 * @param {string} token
 * @param {boolean} glob
 * @returns {boolean}
 */
function namesClaudePath(token, glob) {
  const path = posix.normalize(token);
  if (/(^|\/)\.claude\/?$/i.test(path) || protectedFile.test(path) || /(^|\/)\.claude\/[^/]*[*?[{]/i.test(path)) return true;
  return glob ? globsClaudeName(path, 1) || braceGroup.test(path) : globsClaudeName(path, 2);
}

/**
 * @param {PathStep[]} paths
 * @param {Set<string>} globbing
 * @returns {boolean}
 */
function namesClaudeDirectory(paths, globbing) {
  return paths.some(({ token, dirs }) => {
    const glob = globbing.has(token);
    return (glob ? braceWords(token) : [token]).some((word) => {
      const joined = word.startsWith('-') || posix.isAbsolute(word) ? [] : dirs.map((dir) => posix.join(dir, word));
      return [word, ...joined].some((path) => namesClaudePath(path, glob));
    });
  });
}

/**
 * @param {string[]} views
 * @param {Words} words
 * @param {Steps} steps
 * @returns {Decision | null}
 */
function ownDecision(views, words, steps) {
  const { segments, globbing } = words;
  if (views.some((view) => /hookspath/i.test(view))) return { decision: 'deny', reason: `Changing the git hooks path is blocked. ${messageHint}` };
  if (views.some((view) => view.includes('--no-veri'))) return { decision: 'deny', reason: `Skipping git hooks is blocked. ${messageHint}` };
  if (segments.some((segment) => commitWith(segment, hasShortN)))
    return { decision: 'deny', reason: `git commit -n skips the hooks and is blocked. ${messageHint}` };
  if (views.some((view) => protectedFile.test(view)) || namesClaudeDirectory(steps.paths, globbing) || entersHarness(steps))
    return { decision: 'ask', reason: `The command names a protected harness file. ${pathHint}` };
  if (segments.some(definesAlias)) return { decision: 'ask', reason: 'A git alias set on the command line can hide the subcommand.' };
  if (segments.some((segment) => feedsGit(segment) || expandsGitArgument(segment, words)))
    return { decision: 'ask', reason: 'A git argument comes from an expansion the guard cannot read.' };
  return null;
}

/**
 * @param {string} command
 * @param {string[]} dirs
 * @param {number} [depth]
 * @returns {Decision | null}
 */
function decide(command, dirs, depth = 0) {
  if (depth > maxDepth) return { decision: 'deny', reason: 'The command nests quoted shell code too deeply to inspect.' };
  const words = tokenize(command);
  const views = [command, words.segments.map((segment) => segment.join(' ')).join('\n')];
  const steps = walk(words, dirs);
  const nested = steps.nested.map(({ text, dirs: inner }) => decide(text, inner, depth + 1));
  const found = [ownDecision(views, words, steps), ...nested].filter((decision) => decision !== null);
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
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const cwd = typeof event?.cwd === 'string' ? event.cwd : '.';
  const decisions = texts(event?.tool_input)
    .map((text) => decide(text, [cwd]))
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
