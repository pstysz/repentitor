import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdapters } from './adapters/index.mjs';
import { cliOptions, loadConfig } from './config.mjs';
import {
  claim,
  decide,
  gitCommonDir,
  listSlots,
  markReady,
  readCommand,
  refusalText,
  release,
  slotsDir,
  staleLookup,
  worktreePath,
} from './flow.mjs';

/** @typedef {{ read: (command: string[]) => string, write: (command: string[], cwd?: string) => string, exists: (path: string) => boolean }} Io */

/**
 * @param {string} branch
 * @param {string} mainRoot
 * @returns {{ issue: number, path: string }}
 */
export function parseBranch(branch, mainRoot) {
  const match = /^[a-z]+\/(\d+)-[a-z0-9]+(-[a-z0-9]+)*$/.exec(branch);
  if (!match) throw new Error(`branch ${branch} does not match <type>/<issue>-<slug>`);
  return { issue: Number(match[1]), path: worktreePath(mainRoot, branch) };
}

/**
 * @param {{ state: string, assignees: { login: string }[] }} issue
 * @param {string} login
 * @returns {string | null}
 */
export function claimProblem(issue, login) {
  if (issue.state !== 'OPEN') return `issue is ${issue.state}`;
  const other = issue.assignees.find((assignee) => assignee.login !== login);
  return other ? `issue is assigned to ${other.login}` : null;
}

/**
 * @param {{ state: string, html_url: string }[]} blockers
 * @returns {string | null}
 */
export function blockerProblem(blockers) {
  const open = blockers.filter((blocker) => blocker.state === 'open');
  return open.length > 0 ? `blocked by open ${open.map((blocker) => blocker.html_url).join(', ')}` : null;
}

/**
 * @param {{ name: string }[]} labels
 * @param {string} waitingLabel
 * @returns {string | null}
 */
export function waitingProblem(labels, waitingLabel) {
  return labels.some((label) => label.name === waitingLabel) ? `issue waits: label ${waitingLabel}` : null;
}

/**
 * @param {number} issue
 * @param {{ worktrees: string, local: string, remote: string }} refs
 * @param {string} [own]
 * @returns {string | null}
 */
export function branchProblem(issue, { worktrees, local, remote }, own) {
  const carries = (/** @type {string} */ name) => {
    const bare = name.replace(/^origin\//, '');
    return bare !== own && new RegExp(`^[a-z]+/${issue}-`).test(bare);
  };
  const prefix = 'branch refs/heads/';
  const places = [
    ...worktrees
      .split('\n')
      .filter((line) => line.startsWith(prefix))
      .map((line) => line.slice(prefix.length))
      .filter(carries)
      .map((name) => `worktree ${name}`),
    ...local
      .split('\n')
      .filter(carries)
      .map((name) => `local branch ${name}`),
    ...remote
      .split('\n')
      .filter(carries)
      .map((name) => `origin branch ${name}`),
  ];
  return places.length > 0 ? `already carried by ${places.join(', ')}` : null;
}

/**
 * @param {{ title: string, status?: { name: string } | null }[]} projectItems
 * @param {string} inProgress
 * @returns {string | null}
 */
export function boardProblem(projectItems, inProgress) {
  const boards = projectItems.filter((item) => item.status?.name === inProgress).map((item) => item.title);
  return boards.length > 0 ? `already ${inProgress} on board ${boards.join(', ')}` : null;
}

/**
 * @param {string} root
 * @returns {Io}
 */
export function rootIo(root) {
  return {
    read: (command) => {
      console.error(`read: ${command.join(' ')}`);
      return readCommand(command, root);
    },
    write: (command, cwd = root) => {
      const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
      execFileSync(file, args, { cwd, stdio: ['ignore', 2, 'inherit'] });
      return '';
    },
    exists: existsSync,
  };
}

/**
 * @param {Io} io
 * @param {boolean} dryRun
 * @param {string[]} command
 * @param {string} [cwd]
 * @returns {string}
 */
function write(io, dryRun, command, cwd) {
  if (dryRun) {
    console.error(`would run: ${command.join(' ')}${cwd ? ` (in ${cwd})` : ''}`);
    return '';
  }
  return io.write(command, cwd);
}

/**
 * @param {import('./adapters/index.mjs').Tracker} tracker
 * @param {number} issue
 * @param {string} waitingLabel
 * @returns {ReturnType<import('./adapters/index.mjs').Tracker['issue']>}
 */
function readIssue(tracker, issue, waitingLabel) {
  const state = tracker.issue(issue);
  const problem = claimProblem(state, tracker.login());
  if (problem) throw new Error(`${state.url}: ${problem}`);
  const waiting = waitingProblem(state.labels, waitingLabel);
  if (waiting) throw new Error(`${state.url}: ${waiting}`);
  const blockers = blockerProblem(tracker.blockers(issue));
  if (blockers) throw new Error(`${state.url}: ${blockers}`);
  return state;
}

/**
 * @param {Io} io
 * @param {import('./adapters/index.mjs').Tracker} tracker
 * @param {import('./adapters/index.mjs').Sessions} sessions
 * @param {boolean} dryRun
 * @param {string} commonDir
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 * @param {string} url
 * @param {number} slotCap
 * @param {string | undefined} sessionId
 * @returns {boolean}
 */
function claimSlot(io, tracker, sessions, dryRun, commonDir, dir, issue, branch, url, slotCap, sessionId) {
  const isStale = staleLookup(io.read, tracker.issueState);
  const live = () => listSlots(dir).filter((slot) => !isStale(slot));
  const result = dryRun ? decide(live(), issue, branch, slotCap) : claim(dir, issue, branch, isStale, slotCap, false, sessionId);
  if (result.status === 'refused') {
    throw new Error(`${url}: ${refusalText(result, dryRun ? live() : listSlots(dir), commonDir, sessions, sessionId)}`);
  }
  if (dryRun) console.error(`would claim ${issue} ${branch}`);
  return result.status === 'rerun';
}

/**
 * @param {string[]} argv
 * @param {Io} io
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function start(argv, io, env = process.env) {
  const { configPath, dryRun, positionals } = cliOptions(argv);
  const [branch] = positionals;
  if (!branch) throw new Error(`usage: node ${fileURLToPath(import.meta.url)} <type>/<issue>-<slug> [--dry-run] [--root <dir>] [--config <file>]`);
  const config = loadConfig(configPath);
  const { slotCap, stateDir, baseRef, worktreeSetup } = config;
  const { tracker, sessions } = createAdapters(config, { read: io.read, write: (command, cwd) => write(io, dryRun, command, cwd) }, env);
  const commonDir = gitCommonDir(io.read);
  const { issue, path } = parseBranch(branch, dirname(commonDir));
  const state = readIssue(tracker, issue, config.labels.waiting);
  const dir = slotsDir(commonDir, stateDir);
  const rerun = claimSlot(io, tracker, sessions, dryRun, commonDir, dir, issue, branch, state.url, slotCap, env.CLAUDE_CODE_SESSION_ID);
  write(io, dryRun, ['git', 'fetch', '--prune', 'origin']);
  const taken = [
    branchProblem(
      issue,
      {
        worktrees: io.read(['git', 'worktree', 'list', '--porcelain']),
        local: io.read(['git', 'branch', '--format=%(refname:short)']),
        remote: io.read(['git', 'branch', '-r', '--format=%(refname:short)']),
      },
      rerun ? branch : undefined,
    ),
    rerun ? null : boardProblem(state.projectItems, config.board.inProgress),
  ].filter(Boolean);
  if (taken.length > 0) {
    if (!dryRun && !rerun) release(dir, issue);
    throw new Error(`${state.url}: ${taken.join('; ')}`);
  }
  if (!(rerun && io.exists(path))) write(io, dryRun, ['git', 'worktree', 'add', '-b', branch, path, baseRef]);
  write(io, dryRun, worktreeSetup.trim().split(/\s+/), path);
  tracker.assign(issue);
  if (state.projectItems.length === 0) console.error(`note: issue ${issue} is on no project board`);
  for (const { title } of state.projectItems) tracker.setInProgress(issue, title);
  if (!dryRun) markReady(dir, issue, listSlots(dir).some((slot) => slot.issue === issue && slot.phase) ? {} : { phase: 'started' });
  return path;
}

if (import.meta.main) {
  try {
    const argv = process.argv.slice(2);
    console.log(start(argv, rootIo(cliOptions(argv).root)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
