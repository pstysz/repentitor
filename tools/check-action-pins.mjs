import { execFileSync } from 'node:child_process';
import { isMainModule } from './main-module.mjs';

const USAGE = 'usage: node tools/check-action-pins.mjs <repo> <PR>';
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const COMMIT = /^[0-9a-f]{40}$/;
const NAME = /^[A-Za-z0-9._-]+$/;
const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const KEY = 'uses:';

/**
 * @typedef {(command: string, args: string[]) => string} Run
 */

/** @type {Run} */
function runCommand(command, args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: MAX_OUTPUT_BYTES,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
}

/**
 * @param {string} repo
 * @param {string} pr
 * @param {Run} run
 * @returns {string}
 */
function readHead(repo, pr, run) {
  const head = JSON.parse(run('gh', ['pr', 'view', pr, '-R', repo, '--json', 'headRefOid'])).headRefOid;
  if (typeof head !== 'string' || !COMMIT.test(head)) throw new Error(`PR ${pr} of ${repo} has no head commit`);
  return head;
}

/**
 * @param {string} diff
 * @returns {{ file: string, text: string }[]} the text after `uses:` of each added line of a file under `.github/`
 */
function addedActions(diff) {
  const actions = [];
  let file = '';
  let inFileHeader = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = '';
      inFileHeader = true;
    } else if (line.startsWith('@@')) {
      inFileHeader = false;
    } else if (inFileHeader) {
      file = /^\+\+\+ "?b\/(.*?)"?\s*$/.exec(line)?.[1] ?? file;
    } else if (file.startsWith('.github/') && line.startsWith('+') && line.includes(KEY)) {
      actions.push({ file, text: line.slice(line.indexOf(KEY) + KEY.length).trim() });
    }
  }
  return actions;
}

/**
 * @param {string} owner
 * @param {string} name
 * @param {string} version
 * @param {Run} run
 * @returns {string | undefined} the commit that the version tag names
 */
function tagCommit(owner, name, version, run) {
  const ref = `refs/tags/${version}`;
  const peeled = `${ref}^{}`;
  const lines = run('git', ['ls-remote', `https://github.com/${owner}/${name}`, ref, peeled])
    .split('\n')
    .map((line) => line.split('\t'));
  return (lines.find((line) => line[1] === peeled) ?? lines.find((line) => line[1] === ref))?.[0];
}

/**
 * @param {string} value the action with its commit, as `<owner>/<name>[/<path>]@<commit>`
 * @param {string | undefined} version
 * @param {Run} run
 * @returns {string | undefined} the problem of the action
 */
function pinProblem(value, version, run) {
  const at = value.lastIndexOf('@');
  const commit = value.slice(at + 1);
  if (at < 0 || !COMMIT.test(commit)) return 'the action has no full commit';
  if (version === undefined) return 'the action has no version comment';
  const [owner = '', name = ''] = value.slice(0, at).split('/');
  if (![owner, name, version].every((part) => NAME.test(part))) {
    return 'the owner, name or version is empty or holds a character outside letters, digits, ".", "_" and "-"';
  }
  const tagged = tagCommit(owner, name, version, run);
  if (tagged === undefined) return `${owner}/${name} has no tag ${version}`;
  return tagged === commit ? undefined : `the tag ${version} of ${owner}/${name} names the commit ${tagged}`;
}

/**
 * Checks each action that a PR adds under `.github/`: its commit is the one that its version comment names.
 * @param {string} repo
 * @param {string} pr
 * @param {Run} run
 * @returns {{ head: string, count: number, problems: string[] }}
 */
export function checkActionPins(repo, pr, run) {
  const head = readHead(repo, pr, run);
  const diff = run('gh', ['pr', 'diff', pr, '-R', repo]);
  if (readHead(repo, pr, run) !== head) throw new Error(`the head of PR ${pr} of ${repo} changed during the check`);

  const problems = [];
  let count = 0;
  for (const { file, text } of addedActions(diff)) {
    const [, quoted = '', version] = /** @type {RegExpExecArray} */ (/^(\S*)(?:\s+#\s*(\S+))?/.exec(text));
    const value = quoted.replace(/^["']|["']$/g, '');
    if (value.startsWith('./') || value.startsWith('docker://')) continue;
    count += 1;
    const problem = pinProblem(value, version, run);
    if (problem !== undefined) problems.push(`${file}: ${text}: ${problem}`);
  }
  return { head, count, problems };
}

/**
 * @param {string[]} args
 * @param {Run} run
 * @param {{ log: (line: string) => void, error: (line: string) => void }} out
 * @returns {number} the exit code
 */
export function main(args, run, out) {
  const [repo = '', pr = ''] = args;
  if (args.length !== 2 || !REPO.test(repo) || !/^\d+$/.test(pr)) {
    out.error(USAGE);
    return 2;
  }
  try {
    const { head, count, problems } = checkActionPins(repo, pr, run);
    for (const problem of problems) out.error(problem);
    if (problems.length > 0) return 1;
    out.log(`checked ${count} pins at ${head}`);
    return 0;
  } catch (error) {
    out.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (isMainModule(import.meta.url)) process.exit(main(process.argv.slice(2), runCommand, console));
