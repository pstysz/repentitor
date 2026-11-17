// PreToolUse guard for agent shell commands: Bash and Monitor.
// It only denies, and only three things: --no-verify and its abbreviations anywhere in the text,
// git commit -n in a short flag cluster, and for the implementer and reviewer agents
// a git commit, merge, rebase, cherry-pick, revert, am, pull, reset or push.
// The checks are literal regular expressions over the raw text, so they have false positives and misses.
// The Bash sandbox protects the hooks and the settings. This guard is feedback, not a boundary.
// The scan is static text, so deliberate obfuscation can pass.
// Any error exits 2, which blocks the call.
import { readFileSync } from 'node:fs';

const messageHint = 'If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const gitPrefix = String.raw`(?:^|[^\w./-])(?:[\w./-]*/)?git(?:\s+(?:(?:-[Cc]|--(?:git-dir|work-tree|namespace|attr-source|config-env))\s+(?:"[^"]*"|'[^']*'|\S+)|-\S+))*\s+`;
const gitCommit = new RegExp(String.raw`${gitPrefix}commit(?![\w-])`, 'g');
const historyWrite = new RegExp(String.raw`${gitPrefix}(commit|merge|rebase|cherry-pick|revert|am|pull|reset|push)(?![\w-])`);
const commandEnd = /;|\||\n|&&|(?<![<>])&(?!>)/;
const shortFlags = /(?:^|\s)-([^\s-]\S*)/g;
const flagsWithValue = 'mFCctSu';
const historyAgents = new Set(['implementer', 'reviewer']);

/**
 * @param {string} cluster
 * @returns {boolean}
 */
function skipsHooks(cluster) {
  for (const flag of cluster) {
    if (flag === 'n') return true;
    if (flagsWithValue.includes(flag)) return false;
  }
  return false;
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function commitSkipsHooks(text) {
  for (const match of text.matchAll(gitCommit)) {
    const args = text.slice(match.index + match[0].length).split(commandEnd)[0] ?? '';
    for (const [, cluster] of args.matchAll(shortFlags)) if (skipsHooks(cluster ?? '')) return true;
  }
  return false;
}

/**
 * @param {string} command
 * @param {unknown} agent
 * @returns {string | null}
 */
function decide(command, agent) {
  const text = command.replace(/\\\n/g, '');
  if ([text, text.replace(/['"\\]/g, '')].some((view) => view.includes('--no-veri'))) return `Skipping git hooks is blocked. ${messageHint}`;
  if (commitSkipsHooks(text)) return `git commit -n skips the hooks and is blocked. ${messageHint}`;
  const blocked = historyAgents.has(String(agent)) ? historyWrite.exec(text)?.[1] : undefined;
  if (blocked) return `git ${blocked} is blocked for the ${agent} agent. The main session commits.`;
  return null;
}

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const command = event?.tool_input?.command;
  const reason = typeof command === 'string' ? decide(command, event?.agent_type) : null;
  if (reason) {
    const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  }
} catch (error) {
  console.error(`guard-bash: ${/** @type {Error} */ (error).message}`);
  process.exit(2);
}
