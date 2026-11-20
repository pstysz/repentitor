import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} branch
 * @param {string} mainRoot
 * @returns {{ issue: number, path: string }}
 */
export function parseBranch(branch, mainRoot) {
  const match = /^[a-z]+\/(\d+)-[a-z0-9]+(-[a-z0-9]+)*$/.exec(branch);
  if (!match) throw new Error(`branch ${branch} does not match <type>/<issue>-<slug>`);
  return { issue: Number(match[1]), path: join(mainRoot, '.claude/worktrees', branch.replace('/', '+')) };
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
 * @returns {string | null}
 */
export function branchProblem(issue, { worktrees, local, remote }) {
  const carries = (/** @type {string} */ name) => new RegExp(`^[a-z]+/${issue}-`).test(name.replace(/^origin\//, ''));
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
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

/**
 * @param {string[]} command
 * @returns {any}
 */
function readJson(command) {
  return JSON.parse(read(command));
}

/**
 * @param {boolean} dryRun
 * @param {string[]} command
 * @param {string} [cwd]
 */
function write(dryRun, command, cwd) {
  if (dryRun) {
    console.error(`would run: ${command.join(' ')}${cwd ? ` (in ${cwd})` : ''}`);
    return;
  }
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  execFileSync(file, args, { cwd, stdio: ['ignore', 2, 'inherit'] });
}

/**
 * @param {boolean} dryRun
 * @param {number} issue
 * @param {string} repository
 * @param {string} owner
 * @param {string} title
 */
function setInProgress(dryRun, issue, repository, owner, title) {
  const project = findProject(readJson(['gh', 'project', 'list', '--owner', owner, '--format', 'json']), title);
  const number = String(project.number);
  const items = readJson(['gh', 'project', 'item-list', number, '--owner', owner, '--format', 'json', '--limit', '1000']);
  const { fieldId, optionId } = findStatusOption(readJson(['gh', 'project', 'field-list', number, '--owner', owner, '--format', 'json']));
  const itemId = findItemId(items, issue, repository);
  write(dryRun, [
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
 * @param {string[]} argv
 */
function main(argv) {
  const dryRun = argv.includes('--dry-run');
  const branch = argv.find((arg) => arg !== '--dry-run');
  if (!branch) throw new Error('usage: node tools/start-issue.mjs <type>/<issue>-<slug> [--dry-run]');
  const mainRoot = dirname(read(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir']));
  const { issue, path } = parseBranch(branch, mainRoot);
  const repo = readJson(['gh', 'repo', 'view', '--json', 'nameWithOwner,owner']);
  const state = readJson(['gh', 'issue', 'view', String(issue), '--json', 'state,assignees,labels,url,projectItems']);
  const problem = claimProblem(state, read(['gh', 'api', 'user', '--jq', '.login']));
  if (problem) throw new Error(`${state.url}: ${problem}`);
  const waiting = waitingProblem(state.labels);
  if (waiting) throw new Error(`${state.url}: ${waiting}`);
  const blockers = blockerProblem(readJson(['gh', 'api', `repos/${repo.nameWithOwner}/issues/${issue}/dependencies/blocked_by?per_page=100`]));
  if (blockers) throw new Error(`${state.url}: ${blockers}`);
  write(dryRun, ['git', 'fetch', '--prune', 'origin']);
  const taken = [
    branchProblem(issue, {
      worktrees: read(['git', 'worktree', 'list', '--porcelain']),
      local: read(['git', 'branch', '--format=%(refname:short)']),
      remote: read(['git', 'branch', '-r', '--format=%(refname:short)']),
    }),
    boardProblem(state.projectItems),
  ].filter(Boolean);
  if (taken.length > 0) throw new Error(`${state.url}: ${taken.join('; ')}`);
  write(dryRun, ['git', 'worktree', 'add', '-b', branch, path, 'origin/main']);
  write(dryRun, ['npm', 'ci'], path);
  write(dryRun, ['gh', 'issue', 'edit', String(issue), '--add-assignee', '@me']);
  if (state.projectItems.length === 0) console.error(`note: issue ${issue} is on no project board`);
  for (const { title } of state.projectItems) setInProgress(dryRun, issue, repo.nameWithOwner, repo.owner.login, title);
  console.log(path);
}

/** @returns {boolean} */
function isMainModule() {
  try {
    return realpathSync(/** @type {string} */ (process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
