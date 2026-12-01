import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliOptions, loadConfig } from './config.mjs';
import { claim, decide, gitCommonDir, listSlots, markReady, readCommand, release, slotsDir, staleLookup, worktreeFolder } from './flow.mjs';

/** @typedef {{ read: (command: string[]) => string, write: (command: string[], cwd?: string) => void, exists: (path: string) => boolean }} Io */

/**
 * @param {string} branch
 * @param {string} mainRoot
 * @returns {{ issue: number, path: string }}
 */
export function parseBranch(branch, mainRoot) {
  const match = /^[a-z]+\/(\d+)-[a-z0-9]+(-[a-z0-9]+)*$/.exec(branch);
  if (!match) throw new Error(`branch ${branch} does not match <type>/<issue>-<slug>`);
  return { issue: Number(match[1]), path: join(mainRoot, '.claude/worktrees', worktreeFolder(branch)) };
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
 * @returns {string | null}
 */
export function waitingProblem(labels) {
  return labels.some((label) => label.name === 'waiting') ? 'issue waits: label waiting' : null;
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
 * @returns {string | null}
 */
export function boardProblem(projectItems) {
  const boards = projectItems.filter((item) => item.status?.name === 'In Progress').map((item) => item.title);
  return boards.length > 0 ? `already In Progress on board ${boards.join(', ')}` : null;
}

/**
 * @param {{ projects: { number: number, id: string, title: string }[] }} list
 * @param {string} title
 * @returns {{ number: number, id: string }}
 */
export function findProject(list, title) {
  const project = list.projects.find((candidate) => candidate.title === title);
  if (!project) throw new Error(`project ${title} not found`);
  return { number: project.number, id: project.id };
}

/**
 * @param {{ items: { id: string, content: { number?: number, repository?: string } }[] }} list
 * @param {number} issue
 * @param {string} repository
 * @returns {string}
 */
export function findItemId(list, issue, repository) {
  const item = list.items.find(({ content }) => content.number === issue && content.repository === repository);
  if (!item) throw new Error(`project item of issue ${issue} not found`);
  return item.id;
}

/**
 * @param {{ fields: { id: string, name: string, options?: { id: string, name: string }[] }[] }} list
 * @returns {{ fieldId: string, optionId: string }}
 */
export function findStatusOption(list) {
  const field = list.fields.find((candidate) => candidate.name === 'Status');
  if (!field) throw new Error('project field Status not found');
  const option = field.options?.find((candidate) => candidate.name === 'In Progress');
  if (!option) throw new Error('Status option In Progress not found');
  return { fieldId: field.id, optionId: option.id };
}

/**
 * @param {string[]} command
 * @returns {string}
 */
function read(command) {
  console.error(`read: ${command.join(' ')}`);
  return readCommand(command);
}

/**
 * @param {string[]} command
 * @param {string} [cwd]
 */
function run(command, cwd) {
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  execFileSync(file, args, { cwd, stdio: ['ignore', 2, 'inherit'] });
}

/**
 * @param {Io} io
 * @param {string[]} command
 * @returns {any}
 */
function readJson(io, command) {
  return JSON.parse(io.read(command));
}

/**
 * @param {Io} io
 * @param {boolean} dryRun
 * @param {string[]} command
 * @param {string} [cwd]
 */
function write(io, dryRun, command, cwd) {
  if (dryRun) {
    console.error(`would run: ${command.join(' ')}${cwd ? ` (in ${cwd})` : ''}`);
    return;
  }
  io.write(command, cwd);
}

/**
 * @param {Io} io
 * @param {boolean} dryRun
 * @param {number} issue
 * @param {string} repository
 * @param {string} owner
 * @param {string} title
 */
function setInProgress(io, dryRun, issue, repository, owner, title) {
  const project = findProject(readJson(io, ['gh', 'project', 'list', '--owner', owner, '--format', 'json']), title);
  const number = String(project.number);
  const items = readJson(io, ['gh', 'project', 'item-list', number, '--owner', owner, '--format', 'json', '--limit', '1000']);
  const { fieldId, optionId } = findStatusOption(readJson(io, ['gh', 'project', 'field-list', number, '--owner', owner, '--format', 'json']));
  const itemId = findItemId(items, issue, repository);
  write(io, dryRun, [
    'gh',
    'project',
    'item-edit',
    '--id',
    itemId,
    '--project-id',
    project.id,
    '--field-id',
    fieldId,
    '--single-select-option-id',
    optionId,
  ]);
}

/**
 * @param {Io} io
 * @param {number} issue
 * @returns {{ repo: any, state: any }}
 */
function readIssue(io, issue) {
  const repo = readJson(io, ['gh', 'repo', 'view', '--json', 'nameWithOwner,owner']);
  const state = readJson(io, ['gh', 'issue', 'view', String(issue), '--json', 'state,assignees,labels,url,projectItems']);
  const problem = claimProblem(state, io.read(['gh', 'api', 'user', '--jq', '.login']));
  if (problem) throw new Error(`${state.url}: ${problem}`);
  const waiting = waitingProblem(state.labels);
  if (waiting) throw new Error(`${state.url}: ${waiting}`);
  const blockers = blockerProblem(readJson(io, ['gh', 'api', `repos/${repo.nameWithOwner}/issues/${issue}/dependencies/blocked_by?per_page=100`]));
  if (blockers) throw new Error(`${state.url}: ${blockers}`);
  return { repo, state };
}

/**
 * @param {Io} io
 * @param {boolean} dryRun
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 * @param {string} url
 * @param {number} slotCap
 * @returns {boolean}
 */
function claimSlot(io, dryRun, dir, issue, branch, url, slotCap) {
  const isStale = staleLookup(io.read, (number) => io.read(['gh', 'issue', 'view', String(number), '--json', 'state', '--jq', '.state']));
  const result = dryRun
    ? decide(
        listSlots(dir).filter((slot) => !isStale(slot)),
        issue,
        branch,
        slotCap,
      )
    : claim(dir, issue, branch, isStale, slotCap);
  if (result.status === 'refused') throw new Error(`${url}: ${result.reason}`);
  if (dryRun) console.error(`would claim ${issue} ${branch}`);
  return result.status === 'rerun';
}

/**
 * @param {string[]} argv
 * @param {Io} io
 * @returns {string}
 */
export function start(argv, io) {
  const { configPath, dryRun, positionals } = cliOptions(argv);
  const [branch] = positionals;
  if (!branch) throw new Error(`usage: node ${fileURLToPath(import.meta.url)} <type>/<issue>-<slug> [--dry-run] [--root <dir>] [--config <file>]`);
  const { slotCap, stateDir } = loadConfig(configPath);
  const commonDir = gitCommonDir(io.read);
  const { issue, path } = parseBranch(branch, dirname(commonDir));
  const { repo, state } = readIssue(io, issue);
  const dir = slotsDir(commonDir, stateDir);
  const rerun = claimSlot(io, dryRun, dir, issue, branch, state.url, slotCap);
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
    rerun ? null : boardProblem(state.projectItems),
  ].filter(Boolean);
  if (taken.length > 0) {
    if (!dryRun && !rerun) release(dir, issue);
    throw new Error(`${state.url}: ${taken.join('; ')}`);
  }
  if (!(rerun && io.exists(path))) write(io, dryRun, ['git', 'worktree', 'add', '-b', branch, path, 'origin/main']);
  write(io, dryRun, ['npm', 'ci'], path);
  write(io, dryRun, ['gh', 'issue', 'edit', String(issue), '--add-assignee', '@me']);
  if (state.projectItems.length === 0) console.error(`note: issue ${issue} is on no project board`);
  for (const { title } of state.projectItems) setInProgress(io, dryRun, issue, repo.nameWithOwner, repo.owner.login, title);
  if (!dryRun) markReady(dir, issue);
  return path;
}

if (import.meta.main) {
  try {
    console.log(start(process.argv.slice(2), { read, write: run, exists: existsSync }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
