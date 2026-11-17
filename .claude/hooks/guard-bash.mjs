// PreToolUse guard for agent shell commands: Bash, Monitor and the context-mode code tools.
// It only denies, and only six things: --no-verify and its abbreviations anywhere in the text,
// git commit -n and git push -f in any short flag cluster, a word that names the hooks path key outside a read,
// a git config call that removes or renames the core section,
// and for the implementer and reviewer agents a git commit, merge, rebase, cherry-pick, revert, am, pull, reset or push
// outside quoted text of a read.
// A read is a git config read form, or grep, rg and git grep without an output redirection.
// It also denies quoted shell code nested too deeply to inspect.
// The scan is static text, so deliberate obfuscation can pass. eval, aliases, shell functions and variables are not followed.
// Any error exits 2, which blocks the call.
import { readFileSync } from 'node:fs';

/** @typedef {{ single: string | undefined, double: string | undefined, escaped: string | undefined, plain: string | undefined }} Piece */
/** @typedef {{ segments: string[][], substitutions: string[] }} Words */
/** @typedef {{ target: string, valued: string, optional: string }} ShortFlags */

const maxDepth = 8;
const messageHint = 'If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const hooksPathKey = /hookspath/i;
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
/** @type {ShortFlags} */
const commitSkip = { target: 'n', valued: 'mFCct', optional: 'Su' };
/** @type {ShortFlags} */
const pushForce = { target: 'f', valued: 'o', optional: '' };
const configOptionsWithValue = new Set(['-f', '--file', '--blob', '--type']);
const configWrites = new Set([
  'set',
  'unset',
  'edit',
  'rename-section',
  'remove-section',
  '--unset',
  '--unset-all',
  '--add',
  '--replace-all',
  '--rename-section',
  '--remove-section',
  '--edit',
  '-e',
]);
const configReads = new Set(['get', 'list', '--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l']);
const historyAgents = new Set(['implementer', 'reviewer']);
const historyWrites = new Set(['commit', 'merge', 'rebase', 'cherry-pick', 'revert', 'am', 'pull', 'reset', 'push']);
const sectionEdits = new Set([...configWrites].filter((name) => name.endsWith('-section')));
const pieces = /'([^']*)'?|(")|\\(\n|[\s\S]?)|(\$\(|`)|(\n|[;|()]|(?<![<>])&(?!>))|([^\S\n]+)|((?:[^\s'"\\;&|()`$]|\$(?!\()|(?<=[<>])&|&(?=>))+)/g;

const parenScan = /'[^']*'?|"(?:\\[\s\S]|[^"\\])*"?|\\[\s\S]?|[()]|[^'"\\()]+/g;
const backtickScan = /\\[\s\S]?|`|[^\\`]+/g;
const nestedCode = /\s|\$\((?!\))|`/;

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
 * @param {string[]} substitutions
 * @returns {string}
 */
function readSubstitution(command, opener, substitutions) {
  const from = pieces.lastIndex;
  const end = substitutionEnd(command, from, opener);
  const inner = command.slice(from, end);
  substitutions.push(opener === '`' ? inner.replace(/\\([\\`$])/g, '$1') : inner);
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
 * @param {string | null} token
 * @param {string} [separator]
 */
function closeWord(words, token, separator) {
  const current = words.segments.at(-1) ?? [];
  if (token !== null) current.push(token);
  if (separator !== undefined && current.length > 0) words.segments.push([]);
}

/**
 * @param {string} command
 * @param {RegExpExecArray} match
 * @param {Words} words
 * @param {string | null} token
 * @returns {string}
 */
function extendWord(command, match, words, token) {
  const [, single, quote, escaped, opener, , , plain] = match;
  const double = quote === undefined ? undefined : readDouble(command);
  const text = opener === undefined ? pieceText({ single, double, escaped, plain }) : readSubstitution(command, opener, words.substitutions);
  return `${token ?? ''}${text}`;
}

/**
 * @param {string} command
 * @returns {Words}
 */
function tokenize(command) {
  /** @type {Words} */
  const words = { segments: [[]], substitutions: [] };
  /** @type {string | null} */
  let token = null;
  pieces.lastIndex = 0;
  for (let match = pieces.exec(command); match; match = pieces.exec(command)) {
    const [, , , escaped, , separator, space] = match;
    if (escaped === '\n') continue;
    if (separator === undefined && space === undefined) {
      token = extendWord(command, match, words, token);
      continue;
    }
    closeWord(words, token, separator);
    token = null;
  }
  closeWord(words, token);
  return words;
}

/**
 * @param {string[]} segment
 * @param {number} gitAt
 * @returns {number}
 */
function subcommandAt(segment, gitAt) {
  let i = gitAt + 1;
  while (segment[i]?.startsWith('-')) i += globalOptionsWithValue.has(segment[i] ?? '') ? 2 : 1;
  return i;
}

/**
 * @param {string[]} segment
 * @param {number} gitAt
 * @param {string} name
 * @returns {string[] | null}
 */
function subcommandArgs(segment, gitAt, name) {
  const at = subcommandAt(segment, gitAt);
  return segment[at] === name ? segment.slice(at + 1) : null;
}

/**
 * @param {string} cluster
 * @param {ShortFlags} flags
 * @returns {'target' | 'value' | 'none'}
 */
function scanCluster(cluster, { target, valued, optional }) {
  for (let k = 0; k < cluster.length; k++) {
    const flag = cluster.charAt(k);
    if (flag === target) return 'target';
    if (valued.includes(flag)) return k === cluster.length - 1 ? 'value' : 'none';
    if (optional.includes(flag)) return 'none';
  }
  return 'none';
}

/**
 * @param {string[]} args
 * @param {ShortFlags} flags
 * @returns {boolean}
 */
function hasShort(args, flags) {
  for (let j = 0; j < args.length && args[j] !== '--'; j++) {
    const arg = args[j] ?? '';
    if (takesLongValue(arg)) j++;
    if (!/^-[^-]/.test(arg)) continue;
    const found = scanCluster(arg.slice(1), flags);
    if (found === 'target') return true;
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
 * @returns {boolean}
 */
function takesLongValue(token) {
  return token.length >= 5 && longOptionsWithValue.some((name) => name.startsWith(token));
}

/**
 * @param {string[]} segment
 * @param {string} name
 * @param {(args: string[]) => boolean} test
 * @returns {boolean}
 */
function gitWith(segment, name, test) {
  return segment.some((token, at) => {
    if (!isGit(token)) return false;
    const args = subcommandArgs(segment, at, name);
    return args !== null && test(args);
  });
}

/**
 * @param {Set<string>} names
 * @param {string} option
 * @returns {boolean}
 */
function namesOption(names, option) {
  return names.has(option) || (/^--[^-]/.test(option) && [...names].some((name) => name.startsWith(option)));
}

/**
 * @param {string} option
 * @returns {boolean}
 */
function writesConfig(option) {
  return namesOption(configWrites, option);
}

/**
 * @param {string[]} args
 * @returns {boolean}
 */
function editsCoreSection(args) {
  return args.some((arg, at) => namesOption(sectionEdits, arg) && args.slice(at + 1).some((next) => /^core$/i.test(next)));
}

/**
 * @param {string[]} args
 * @returns {boolean}
 */
function readsConfig(args) {
  let read = false;
  let at = 0;
  for (; at < args.length && args[at] !== '-' && args[at]?.startsWith('-'); at++) {
    const arg = args[at] ?? '';
    if (arg === '--') {
      at++;
      break;
    }
    if (configOptionsWithValue.has(arg)) at++;
    else if (writesConfig(arg)) return false;
    else read ||= configReads.has(arg);
  }
  const positionals = args.slice(at);
  const first = positionals[0] ?? '';
  if (configWrites.has(first)) return false;
  return read || configReads.has(first) || positionals.length === 1;
}

/**
 * @param {string[]} segment
 * @returns {boolean}
 */
function redirectsOutput(segment) {
  return segment.some((token, at) => {
    const target = /^[^>]*>>?\|?([\s\S]*)$/.exec(token)?.[1];
    if (target === undefined) return false;
    return !/^(\/dev\/null|&(\d+|-))$/.test(target || (segment[at + 1] ?? ''));
  });
}

/**
 * @param {string[]} segment
 * @param {number} end
 * @returns {boolean}
 */
function keyBefore(segment, end) {
  return segment.slice(0, end).some((token) => hooksPathKey.test(token));
}

/**
 * @param {string[]} segment
 * @returns {boolean}
 */
function isRead(segment) {
  const start = segment.findIndex((token) => !/^[A-Za-z_]\w*=/.test(token));
  const command = segment[start] ?? '';
  if (/^(.*\/)?(grep|rg)$/.test(command)) return !keyBefore(segment, start) && !redirectsOutput(segment);
  if (!isGit(command)) return false;
  const at = subcommandAt(segment, start);
  if (keyBefore(segment, at)) return false;
  if (segment[at] === 'grep') return !redirectsOutput(segment);
  return segment[at] === 'config' && readsConfig(segment.slice(at + 1));
}

/**
 * @param {string[]} segment
 * @returns {boolean}
 */
function changesHooksPath(segment) {
  if (gitWith(segment, 'config', editsCoreSection)) return true;
  return segment.some((token) => !/\s/.test(token) && hooksPathKey.test(token)) && !isRead(segment);
}

/**
 * @param {string[]} segment
 * @returns {string | undefined}
 */
function historyWrite(segment) {
  return segment.map((token, at) => (isGit(token) ? segment[subcommandAt(segment, at)] : undefined)).find((sub) => historyWrites.has(sub ?? ''));
}

/**
 * Quoted text of a read is not scanned for the history rule, unless it holds a substitution.
 * @param {string[][]} segments
 * @param {string[]} substitutions
 * @param {unknown} agent
 * @returns {[string, unknown][]}
 */
function nestedTexts(segments, substitutions, agent) {
  /** @type {[string, unknown][]} */
  const nested = substitutions.map((text) => [text, agent]);
  for (const segment of segments) {
    for (const token of segment.filter((text) => nestedCode.test(text))) {
      nested.push([token, isRead(segment) && !/\$\(|`/.test(token) ? undefined : agent]);
    }
  }
  return nested;
}

/**
 * @param {string} command
 * @param {unknown} agent
 * @param {number} [depth]
 * @returns {string | null}
 */
function decide(command, agent, depth = 0) {
  if (depth > maxDepth) return 'The command nests quoted shell code too deeply to inspect.';
  const { segments, substitutions } = tokenize(command);
  const views = [command, segments.map((segment) => segment.join(' ')).join('\n')];
  if (segments.some(changesHooksPath)) return `Changing the git hooks path is blocked. ${messageHint}`;
  if (views.some((view) => view.includes('--no-veri'))) return `Skipping git hooks is blocked. ${messageHint}`;
  if (segments.some((segment) => gitWith(segment, 'commit', (args) => hasShort(args, commitSkip))))
    return `git commit -n skips the hooks and is blocked. ${messageHint}`;
  if (segments.some((segment) => gitWith(segment, 'push', (args) => hasShort(args, pushForce))))
    return `git push -f force-pushes and is blocked. ${messageHint}`;
  const blocked = historyAgents.has(String(agent)) ? segments.map(historyWrite).find(Boolean) : undefined;
  if (blocked) return `git ${blocked} is blocked for the ${agent} agent. The main session commits.`;
  for (const [text, inner] of nestedTexts(segments, substitutions, agent)) {
    const reason = decide(text, inner, depth + 1);
    if (reason !== null) return reason;
  }
  return null;
}

/**
 * @param {{ command?: unknown, code?: unknown, commands?: unknown } | null | undefined} input
 * @returns {string[]}
 */
function texts(input) {
  const { command, code, commands } = input ?? {};
  const entries = Array.isArray(commands) ? commands.map((entry) => entry?.command ?? entry) : [];
  return [command, code, ...entries].filter((text) => typeof text === 'string');
}

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const reason = texts(event?.tool_input)
    .map((text) => decide(text, event?.agent_type))
    .find((found) => found !== null);
  if (reason) {
    const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  }
} catch (error) {
  console.error(`guard-bash: ${/** @type {Error} */ (error).message}`);
  process.exit(2);
}
