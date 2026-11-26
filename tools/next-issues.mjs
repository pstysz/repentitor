import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { blockerProblem, boardProblem, branchProblem, claimProblem, waitingProblem } from './start-issue.mjs';

/**
 * @typedef {{
 *   number: number,
 *   title: string,
 *   state: string,
 *   milestone: { title: string } | null,
 *   assignees: { login: string }[],
 *   labels: { name: string }[],
 *   blockedBy: { nodes: { state: string, url: string }[] },
 *   projectItems: { title: string, status?: { name: string } | null }[],
 *   subIssuesSummary: { total: number },
 * }} Issue
 */

/**
 * @param {Issue[]} issues
 * @param {{ worktrees: string, local: string, remote: string }} refs
 * @returns {Issue[]}
 */
export function startable(issues, refs) {
  return issues.filter(
    (issue) =>
      issue.subIssuesSummary.total === 0 &&
      claimProblem(issue, '') === null &&
      waitingProblem(issue.labels) === null &&
      blockerProblem(issue.blockedBy.nodes.map((node) => ({ state: node.state.toLowerCase(), html_url: node.url }))) === null &&
      branchProblem(issue.number, refs) === null &&
      boardProblem(issue.projectItems) === null,
  );
}

/**
 * @param {Issue[]} issues
 * @returns {Issue[]}
 */
export function waitingIssues(issues) {
  return issues.filter((issue) => waitingProblem(issue.labels) !== null);
}

/**
 * @param {Issue[]} issues
 * @returns {{ stage: Issue[], backlog: Issue[] }}
 */
export function byPlan(issues) {
  const sorted = issues.toSorted((a, b) => a.number - b.number);
  const planned = (/** @type {Issue} */ issue) => issue.milestone !== null || issue.labels.some((label) => label.name === 'harness');
  return {
    stage: sorted.filter(planned),
    backlog: sorted.filter((issue) => !planned(issue)),
  };
}

/**
 * @param {Issue} issue
 * @returns {string}
 */
export function formatIssue(issue) {
  return `#${issue.number} [${issue.milestone?.title ?? 'no milestone'}] ${issue.title}`;
}

/**
 * @param {string[]} command
 * @returns {string}
 */
function read(command) {
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

function main() {
  execFileSync('git', ['fetch', '--prune', 'origin'], { stdio: ['ignore', 2, 'inherit'] });
  const issues = JSON.parse(
    read([
      'gh',
      'issue',
      'list',
      '--state',
      'open',
      '--limit',
      '500',
      '--json',
      'number,title,state,milestone,assignees,labels,blockedBy,projectItems,subIssuesSummary',
    ]),
  );
  const refs = {
    worktrees: read(['git', 'worktree', 'list', '--porcelain']),
    local: read(['git', 'branch', '--format=%(refname:short)']),
    remote: read(['git', 'branch', '-r', '--format=%(refname:short)']),
  };
  const { stage, backlog } = byPlan(startable(issues, refs));
  for (const issue of stage) console.log(formatIssue(issue));
  if (backlog.length > 0) {
    console.log('backlog:');
    for (const issue of backlog) console.log(formatIssue(issue));
  }
  const waiting = waitingIssues(issues);
  if (waiting.length > 0) {
    console.log('waiting:');
    for (const issue of waiting) console.log(formatIssue(issue));
  }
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
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
