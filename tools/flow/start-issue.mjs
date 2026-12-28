import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collaboratorRoles, trustedBotRole } from './adapters/github.mjs';
import { createAdapters } from './adapters/index.mjs';
import { cliOptions, layerPaths, loadLayers } from './config.mjs';
import {
  changeSlot,
  claim,
  claimGroup,
  clearReapedLabels,
  decide,
  gitCommonDir,
  listSlots,
  markReady,
  pauseRefusal,
  readCommand,
  readGroups,
  readSessions,
  refusalText,
  release,
  retryingRead,
  slotNumber,
  slotsDir,
  staleLookup,
  worktreePath,
} from './flow.mjs';
import { liveSession, sessionsKnown } from './resume.mjs';

/** @typedef {{ read: (command: string[]) => string, write:(command: string[], cwd?: string) => string, capture: (command: string[], cwd?: string) => string, exists: (path: string) => boolean }} Io */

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
 * @param {string | undefined} role
 * @returns {string | null}
 */
export function authorProblem(role) {
  if (role !== undefined && (collaboratorRoles.includes(role) || role === trustedBotRole)) return null;
  return `author ${role ?? 'unknown'}`;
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
 * @param {string} parkedLabel
 * @returns {string | null}
 */
export function parkedProblem(labels, parkedLabel) {
  return labels.some((label) => label.name === parkedLabel) ? `issue is parked: label ${parkedLabel}` : null;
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
 * @param {{ number: number, role: string | undefined, labels: string[], blockedBy: number[], assigned: boolean, projectItems?: { title: string, status?: { name: string } | null }[] | undefined }} issue
 * @param {{ worktrees: string, local: string, remote: string }} refs
 * @param {{ parked: string, question: string, inProgress: string }} names
 * @returns {string | null}
 */
export function startProblem({ number, role, labels, blockedBy, assigned, projectItems = [] }, refs, names) {
  const author = authorProblem(role);
  if (author !== null) return author;
  const label = [names.parked, names.question].find((name) => labels.includes(name));
  if (label !== undefined) return `label ${label}`;
  if (blockedBy.length > 0) return `blocked by ${blockedBy.map((blocker) => `#${blocker}`).join(' ')}`;
  if (branchProblem(number, refs) !== null || boardProblem(projectItems, names.inProgress) !== null) return 'claimed';
  return assigned ? 'assigned' : null;
}

/**
 * @param {string} root
 * @returns {Io}
 */
export function rootIo(root) {
  return {
    read: (command) => {
      console.error(`read: ${command.join(' ')}`);
      return retryingRead(command, root);
    },
    write: (command, cwd = root) => {
      const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
      execFileSync(file, args, { cwd, stdio: ['ignore', 2, 'inherit'] });
      return '';
    },
    capture: (command, cwd = root) => readCommand(command, cwd),
    exists: existsSync,
  };
}

/**
 * @param {Io} io
 * @param {boolean} dryRun
 * @param {string[]} command
 * @param {string} [cwd]
 * @param {boolean} [capture]
 * @returns {string}
 */
function write(io, dryRun, command, cwd, capture = false) {
  if (dryRun) {
    console.error(`would run: ${command.join(' ')}${cwd ? ` (in ${cwd})` : ''}`);
    return '';
  }
  return capture ? io.capture(command, cwd) : io.write(command, cwd);
}

/**
 * @param {import('./adapters/index.mjs').Tracker} tracker
 * @param {number} issue
 * @param {string} parkedLabel
 * @returns {ReturnType<import('./adapters/index.mjs').Tracker['issue']>}
 */
function readIssue(tracker, issue, parkedLabel) {
  const state = tracker.issue(issue);
  const problem = claimProblem(state, tracker.login());
  if (problem) throw new Error(`${state.url}: ${problem}`);
  const author = authorProblem(tracker.authorRoles()[issue]);
  if (author) throw new Error(`${state.url}: ${author}`);
  const parked = parkedProblem(state.labels, parkedLabel);
  if (parked) throw new Error(`${state.url}: ${parked}`);
  const blockers = blockerProblem(tracker.blockers(issue));
  if (blockers) throw new Error(`${state.url}: ${blockers}`);
  return state;
}

/**
 * @param {import('./adapters/index.mjs').Sessions} sessions
 * @param {string | undefined} sessionId
 * @param {string} branch
 * @param {string} path
 * @param {string | undefined} ownId
 * @returns {string | null}
 */
function sessionProblem(sessions, sessionId, branch, path, ownId) {
  const list = readSessions(sessions);
  if (list === undefined || !sessionsKnown(list, ownId)) return 'session state unknown: run outside the sandbox';
  const others = list.filter((session) => ownId === undefined || session.sessionId !== ownId);
  return liveSession(sessionId, branch, path, others) ? `a live session works in ${path}` : null;
}

/**
 * @param {Io} io
 * @param {string} path
 * @param {string} branch
 * @returns {boolean}
 */
function hasWorktree(io, path, branch) {
  return io.exists(path) && io.read(['git', 'worktree', 'list', '--porcelain']).split('\n').includes(`branch refs/heads/${branch}`);
}

/**
 * @param {Io} io
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 * @param {string} path
 * @param {string | undefined} ownId
 * @returns {boolean}
 */
function holdsStart(io, dir, issue, branch, path, ownId) {
  const held = listSlots(dir).find((slot) => slot.issue === issue);
  return ownId !== undefined && held?.branch === branch && held.ready === true && held.sessionId === ownId && hasWorktree(io, path, branch);
}

/**
 * @param {boolean} dryRun
 * @param {number} issue
 * @param {string} path
 * @returns {string}
 */
function continueStart(dryRun, issue, path) {
  console.error(dryRun ? 'would continue' : 'continued');
  if (!dryRun) printWorker(issue, path);
  return path;
}

/**
 * @param {number} issue
 * @param {string} path
 */
function printWorker(issue, path) {
  console.error(`This session is the worker of #${issue}. It continues in ${path}.`);
}

/**
 * @typedef {{
 *   io: Io,
 *   tracker: import('./adapters/index.mjs').Tracker,
 *   sessions: import('./adapters/index.mjs').Sessions,
 *   dryRun: boolean,
 *   commonDir: string,
 *   dir: string,
 *   issue: number,
 *   branch: string,
 *   path: string,
 *   url: string,
 *   slotCap: number,
 *   questionLabel: string | undefined,
 *   ownId: string | undefined,
 *   group: import('./adapters/index.mjs').Group | undefined,
 * }} ClaimOptions
 */

/**
 * @param {ClaimOptions} options
 * @returns {{ status: 'claimed' | 'rerun' | 'continued', held: import('./flow.mjs').Slot | undefined, number: number }}
 */
function claimSlot({ io, tracker, sessions, dryRun, commonDir, dir, issue, branch, path, url, slotCap, questionLabel, ownId, group }) {
  const isStale = staleLookup(io.read, tracker.issueState);
  const live = () => listSlots(dir).filter((slot) => !isStale(slot));
  const worktree = hasWorktree(io, path, branch);
  const slots = worktree ? live() : [];
  const held = slots.find((slot) => slot.issue === issue);
  if (worktree && decide(slots, issue, branch, slotCap, false, true).status === 'continued') {
    const problem = sessionProblem(sessions, held?.sessionId, branch, path, ownId);
    if (problem) throw new Error(`${url}: ${problem}`);
  }
  const result = dryRun
    ? (pauseRefusal(dir, issue) ?? decide(live(), issue, branch, slotCap, false, worktree))
    : claim(dir, issue, branch, isStale, slotCap, false, ownId, worktree, group);
  clearReapedLabels(result, questionLabel, tracker, () => tracker);
  if (result.status === 'refused') {
    throw new Error(`${url}: ${refusalText(result, dryRun ? live() : listSlots(dir), commonDir, sessions, ownId)}`);
  }
  if (dryRun) console.error(`would claim ${issue} ${branch}`);
  return { status: result.status, held, number: slotNumber(dryRun ? live() : listSlots(dir), issue, slotCap, group?.key, readGroups(dir)) };
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {'claimed' | 'rerun' | 'continued'} status
 * @param {import('./flow.mjs').Slot | undefined} held
 */
function undoClaim(dir, issue, status, held) {
  if (status === 'rerun') return;
  if (status === 'continued' && held) changeSlot(dir, issue, (slot) => (slot.pid === process.pid ? held : undefined));
  else release(dir, issue, false);
}

/**
 * @param {Io} io
 * @param {number} issue
 * @param {string | undefined} own
 * @param {{ title: string, status?: { name: string } | null }[]} projectItems
 * @param {string} inProgress
 * @returns {string[]}
 */
function takenProblems(io, issue, own, projectItems, inProgress) {
  const refs = {
    worktrees: io.read(['git', 'worktree', 'list', '--porcelain']),
    local: io.read(['git', 'branch', '--format=%(refname:short)']),
    remote: io.read(['git', 'branch', '-r', '--format=%(refname:short)']),
  };
  return [branchProblem(issue, refs, own), boardProblem(projectItems, inProgress)].filter((problem) => problem !== null);
}

/**
 * @param {import('./adapters/index.mjs').Tracker} tracker
 * @param {{ title: string }[]} projectItems
 * @param {boolean} dryRun
 * @param {string} dir
 * @param {number} issue
 * @param {string | undefined} terminal
 */
function markStarted(tracker, projectItems, dryRun, dir, issue, terminal) {
  tracker.assign(issue);
  if (projectItems.length === 0) console.error(`note: issue ${issue} is on no project board`);
  for (const { title } of projectItems) tracker.setInProgress(issue, title);
  if (!dryRun) {
    const phased = listSlots(dir).some((slot) => slot.issue === issue && slot.phase);
    markReady(dir, issue, { ...(!phased && { phase: 'started' }), ...(terminal && { terminal }) });
  }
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
  const commonDir = gitCommonDir(io.read);
  const config = loadLayers(layerPaths({ configPath, commonDir, env }));
  const { slotCap, stateDir, baseRef, worktreeSetup } = config;
  const { tracker, runner, sessions } = createAdapters(
    config,
    { read: io.read, write: (command, cwd) => write(io, dryRun, command, cwd, true) },
    env,
  );
  const { issue, path } = parseBranch(branch, dirname(commonDir));
  const state = readIssue(tracker, issue, config.labels.parked);
  const dir = slotsDir(commonDir, stateDir);
  const ownId = env.CLAUDE_CODE_SESSION_ID;
  if (holdsStart(io, dir, issue, branch, path, ownId)) return continueStart(dryRun, issue, path);
  const { status, held, number } = claimSlot({
    io,
    tracker,
    sessions,
    dryRun,
    commonDir,
    dir,
    issue,
    branch,
    path,
    url: state.url,
    slotCap,
    questionLabel: config.labels.question,
    ownId,
    group: claimGroup(dir, issue, state.labels, state.group, config.labels.priority),
  });
  const terminal = runner.self(env);
  if (terminal && !dryRun) runner.disableRevive(terminal);
  const own = status !== 'claimed';
  write(io, dryRun, ['git', 'fetch', '--prune', 'origin']);
  const taken = takenProblems(io, issue, own ? branch : undefined, own ? [] : state.projectItems, config.board.inProgress);
  if (taken.length > 0) {
    if (!dryRun) undoClaim(dir, issue, status, held);
    throw new Error(`${state.url}: ${taken.join('; ')}`);
  }
  if (!(own && io.exists(path))) write(io, dryRun, ['git', 'worktree', 'add', '-b', branch, path, baseRef]);
  write(io, dryRun, ['env', `FLOW_SLOT=${number}`, 'sh', '-c', worktreeSetup], path);
  markStarted(tracker, state.projectItems, dryRun, dir, issue, terminal);
  if (status === 'continued') console.error(dryRun ? 'would continue' : 'continued');
  if (!dryRun) printWorker(issue, path);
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
