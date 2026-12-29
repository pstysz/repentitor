import { execFileSync } from 'node:child_process';
import { isMainModule } from './main-module.mjs';

const USAGE = 'usage: node tools/check-action-pins.mjs <repo> <PR>';
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const COMMIT = /^[0-9a-f]{40}$/;
const NAME = /^[A-Za-z0-9._-]+$/;
const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const KEY = /uses["']?\s*:/;
const ACTION_LINE = /^\s*(?:-\s+)?uses:\s+([^\s"']+)(?:\s+#\s*(\S+))?\s*$/;
const ACTION_FILE = /(?:^|\/)action\.ya?ml$/;
const LOCAL_ACTION = /^\.\/\.github\/[A-Za-z0-9._/-]*$/;
const DOCKER_ACTION = /^docker:\/\/[A-Za-z0-9._/:-]+@sha256:[0-9a-f]{64}$/;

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
 * @param {string} path
 * @returns {boolean} whether the check reads the file: it is under `.github/` or is an action file
 */
function isRead(path) {
  return path.startsWith('.github/') || ACTION_FILE.test(path);
}

/**
 * @param {string} diff
 * @returns {{ moved: string[], added: { file: string, line: string }[] }} the read files that are renamed or copied, and the added lines of read files that hold the key
 */
function readDiff(diff) {
  const moved = [];
  const added = [];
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
      const target = /^(?:rename|copy) to "?(.*?)"?\s*$/.exec(line)?.[1] ?? '';
      if (isRead(target)) moved.push(target);
    } else if (isRead(file) && line.startsWith('+') && KEY.test(line)) {
      added.push({ file, line: line.slice(1).trim() });
    }
  }
  return { moved, added };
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
 * @param {string} line an added line that holds the key
 * @param {Run} run
 * @returns {{ pin: boolean, problem: string | undefined }} whether the line names a commit of another repository, and its problem
 */
function checkLine(line, run) {
  const [, value, version] = ACTION_LINE.exec(line) ?? [];
  if (value === undefined) return { pin: false, problem: 'the line is not in the form "uses: <value> # <version>"' };
  if (value.startsWith('./')) {
    const local = LOCAL_ACTION.test(value) && !value.split('/').includes('..');
    return { pin: false, problem: local ? undefined : 'the local action is not under ./.github/' };
  }
  if (value.startsWith('docker://')) {
    return { pin: false, problem: DOCKER_ACTION.test(value) ? undefined : 'the docker action has no sha256 digest' };
  }
  return { pin: true, problem: pinProblem(value, version, run) };
}

/**
 * Checks each action that a PR adds under `.github/` or in an action file: its commit is the one that its version comment names.
 * @param {string} repo
 * @param {string} pr
 * @param {Run} run
 * @returns {{ head: string, count: number, problems: string[] }}
 */
export function checkActionPins(repo, pr, run) {
  const head = readHead(repo, pr, run);
  const diff = run('gh', ['pr', 'diff', pr, '-R', repo]);
  if (readHead(repo, pr, run) !== head) throw new Error(`the head of PR ${pr} of ${repo} changed during the check`);

  const { moved, added } = readDiff(diff);
  const problems = moved.map((file) => `${file}: the file is renamed or copied`);
  let count = 0;
  for (const { file, line } of added) {
    const { pin, problem } = checkLine(line, run);
    if (pin) count += 1;
    if (problem !== undefined) problems.push(`${file}: ${line}: ${problem}`);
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
