// PreToolUse guard for agent shell commands: Bash and Monitor.
// It denies --no-verify and its abbreviations anywhere in the text,
// git commit -n in a short flag cluster, and any text that switches off the git hooks through git config.
// For the implementer and reviewer agents it also denies a git commit, merge, rebase, cherry-pick, revert, am, pull, reset or push.
// While the flow is stopped it denies the flow actions: start an issue, open or merge a PR, open a tab.
// It asks the owner before a gh api call that deletes data or changes repository settings.
// The checks are literal regular expressions over the raw text, so they have false positives and misses.
// The Bash sandbox protects the hooks and the settings. This guard is feedback, not a boundary.
// The scan is static text, so deliberate obfuscation can pass.
// Any error exits 2, which blocks the call.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const messageHint = 'If the flag is only text in a message, write the text with the Write tool and pass the file with -F or --body-file.';
const gitPrefix = String.raw`(?:^|[^\w./-])(?:[\w./-]*/)?git(?:\s+(?:(?:-[Cc]|--(?:git-dir|work-tree|namespace|attr-source|config-env))\s+(?:"[^"]*"|'[^']*'|\S+)|-\S+))*\s+`;
const gitCommit = new RegExp(String.raw`${gitPrefix}commit(?![\w-])`, 'g');
const historyWrite = new RegExp(String.raw`${gitPrefix}(commit|merge|rebase|cherry-pick|revert|am|pull|reset|push)(?![\w-])`);
const commandEnd = /;|\||\n|&&|(?<![<>])&(?!>)/;
const shortFlags = /(?:^|\s)-([^\s-]\S*)/g;
const flagsWithValue = 'mFCctSu';
const historyAgents = new Set(['implementer', 'reviewer']);
const hookSkip = /hookspath\s*=|GIT_CONFIG_(?:COUNT|PARAMETERS)/i;
const ghApi = /(?:^|[^\w./-])(?:[\w./-]*\/)?gh\s(?:.*\s)?api\s/;
const method = /(?:\s-[a-zA-Z]*X\s*=?\s*|\s--method[\s=]+)["']?([\w$]+)/i;
const body = /\s(?:-[a-zA-Z]*[fF]|--field|--raw-field|--input)(?:[\s=]|$)/;
const protectedPath =
  /(?:^|[\s"'/])(?:repos\/[^/\s"']+\/[^/\s"'?]+(?:\/(?:transfer|rulesets|actions\/permissions|branches\/\S*\/protection)\S*)?(?=[\s"'?]|$)|repositories\/|\S*\/\.\.(?:[\s/"']|$))/;
const readMethods = new Set(['GET', 'HEAD']);
const flowActions = [/start-issue\.mjs(?![\w.-])/, /\bgh\s+pr\s+create\b/, /\bgh\s+pr\s+merge\b/, /\btab\.new\b/];

/**
 * @param {string} path
 * @returns {any}
 */
function readJsonIfPresent(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * @param {string} text
 * @returns {string | null}
 */
function stoppedFlow(text) {
  if (!flowActions.some((pattern) => pattern.test(text))) return null;
  const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const config = readJsonIfPresent(join(root, 'flow.config.json'));
  if (config === undefined) return null;
  const stateDir = typeof config?.stateDir === 'string' ? config.stateDir : 'flow';
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const stop = readJsonIfPresent(join(gitDir, stateDir, 'STOP'));
  if (stop === undefined) return null;
  return `The flow is stopped since ${stop.at}. Commit your work, run \`npm run --silent flow -- phase <issue>\` to record your step, then end your turn. The owner continues the flow with \`flow orchestrate\`.`;
}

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
 * @param {string} segment
 * @returns {string | null}
 */
function riskyMethod(segment) {
  if (!ghApi.test(segment)) return null;
  const given = method.exec(segment)?.[1]?.toUpperCase();
  const verb = given ?? 'POST';
  if (verb === 'DELETE' || verb.startsWith('$')) return verb;
  const write = given ? !readMethods.has(given) : body.test(segment);
  return write && protectedPath.test(segment) ? verb : null;
}

/**
 * @param {string} text
 * @returns {string | null}
 */
function riskyGhApi(text) {
  for (const segment of text.split(commandEnd)) {
    const verb = riskyMethod(segment);
    if (verb) return `gh api ${verb} can delete data or change repository settings.`;
  }
  return null;
}

/**
 * @param {string} command
 * @param {unknown} agent
 * @returns {{ decision: 'deny' | 'ask', reason: string } | null}
 */
function decide(command, agent) {
  const text = command.replace(/\\\n/g, '');
  const views = [text, text.replace(/['"\\]/g, '')];
  if (views.some((view) => view.includes('--no-veri'))) return { decision: 'deny', reason: `Skipping git hooks is blocked. ${messageHint}` };
  if (views.some((view) => hookSkip.test(view))) {
    return {
      decision: 'deny',
      reason: `Switching off the git hooks is blocked. The secret scan is mandatory. Commit with the hooks on. ${messageHint}`,
    };
  }
  if (commitSkipsHooks(text)) return { decision: 'deny', reason: `git commit -n skips the hooks and is blocked. ${messageHint}` };
  const blocked = historyAgents.has(String(agent)) ? historyWrite.exec(text)?.[1] : undefined;
  if (blocked) return { decision: 'deny', reason: `git ${blocked} is blocked for the ${agent} agent. The main session commits.` };
  const stopped = stoppedFlow(text);
  if (stopped) return { decision: 'deny', reason: stopped };
  const risky = riskyGhApi(text);
  return risky ? { decision: 'ask', reason: risky } : null;
}

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const command = event?.tool_input?.command;
  const result = typeof command === 'string' ? decide(command, event?.agent_type) : null;
  if (result) {
    const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: result.decision, permissionDecisionReason: result.reason };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  }
} catch (error) {
  console.error(`guard-bash: ${/** @type {Error} */ (error).message}`);
  process.exit(2);
}
