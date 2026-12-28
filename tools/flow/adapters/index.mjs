import { createClaudeAgentsSessions } from './claude-agents.mjs';
import { createGithubTracker } from './github.mjs';
import { createHerdrRunner } from './herdr.mjs';
import { createPrintRunner } from './print.mjs';
import { createTmuxRunner } from './tmux.mjs';

/**
 * @typedef {{ read: (command: string[], maxBuffer?: number) => string, write: (command: string[], cwd?: string) => string }} Exec
 * @typedef {{ key: string, name: string }} Group
 * @typedef {{ project: number, owner: string, field?: { id: string, options?: { id: string, name: string }[] }, singleSelect?: false }} BoardGap
 * @typedef {{ number: number, title: string, headRefName: string, createdAt: string, failedChecks: string[], unfinished: boolean, isCrossRepository: boolean }} PullRequest
 * @typedef {{ id: number, attempt: number, status: string, createdAt: string, workflowName: string }} WorkflowRun
 * @typedef {{
 *   repository: () => { nameWithOwner: string, owner: string },
 *   issue: (number: number) => { state: string, assignees: { login: string }[], labels: { name: string }[], url: string, projectItems: { title: string, status?: { name: string } | null }[], group: Group },
 *   history: (number: number) => { createdAt: string, milestone: string | null, labels: string[], body: string, comments: { body: string, createdAt: string }[] },
 *   laterIssues: (milestone: string | null, since: string) => { number: number, title: string, state: string, labels: string[] }[],
 *   authorRole: (number: number) => string,
 *   authorRoles: () => Record<number, string>,
 *   issueState: (number: number) => string,
 *   login: () => string,
 *   pullRequestState: (branch: string) => 'none' | 'OPEN' | 'MERGED' | 'CLOSED',
 *   openPullRequests: () => PullRequest[],
 *   workflowRuns: (workflow: string, branch: string) => WorkflowRun[],
 *   runJobs: (id: number) => { attempt: number, jobs: { name: string, conclusion: string }[] },
 *   blockers: (number: number) => { state: string, html_url: string }[],
 *   assign: (number: number) => void,
 *   unassign: (number: number) => void,
 *   setInProgress: (number: number, projectTitle: string) => void,
 *   clearStatus: (number: number, projectTitle: string) => void,
 *   label: (number: number, name: string, add: boolean) => void,
 *   labels: () => string[],
 *   createLabel: (name: string, description: string) => void,
 *   boardGaps: () => BoardGap[],
 *   fixBoard: (gap: BoardGap) => void,
 *   closeIssue: (number: number, comment: string) => void,
 *   createIssue: (issue: { title: string, body: string, milestone: string, labels: string[] }) => number,
 *   openParents: () => { number: number, title: string, total: number, completed: number, subIssues: { number: number, title: string, state: string }[] }[],
 *   openIssues: () => { number: number, title: string, labels: string[], milestone: string | null }[],
 *   addBlocker: (number: number, blocker: number) => void,
 *   comment: (number: number, body: string) => void,
 *   scopes: () => { number: number, title: string, scope: string, assigned: boolean, labels: string[], group: Group, body: string, parent: { number: number, state: string } | null, blockedBy: number[], projectItems: { title: string, status?: { name: string } | null }[] }[],
 * }} Tracker
 * @typedef {{
 *   start: (worker: { name: string, folder: string, prompt: string, resume?: string, args?: string[], remoteControl?: boolean, group?: Group } | { name: string, folder: string, argv: string[] }) => string | undefined,
 *   send: (terminal: string, text: string) => void,
 *   rename: (terminal: string, name: string) => void,
 *   kill: (terminal: string) => void,
 *   foreground: (terminal: string) => number | undefined,
 *   self: (env: Record<string, string | undefined>) => string | undefined,
 *   disableRevive: (terminal: string) => void,
 * }} Runner
 * @typedef {{
 *   list: () => { pid: number, cwd: string, sessionId?: string, name?: string, status: string, waitingFor?: string }[],
 *   loginExpiresAt: () => string | undefined,
 * }} Sessions
 */

/**
 * @param {string} kind
 * @param {string} name
 * @returns {never}
 */
function unknown(kind, name) {
  throw new Error(`flow config: unknown ${kind} backend ${name}`);
}

/**
 * @param {import('../config.mjs').FlowConfig} config
 * @param {Exec} exec
 * @param {Record<string, string | undefined>} env
 * @returns {{ tracker: Tracker, runner: Runner, sessions: Sessions }}
 */
export function createAdapters(config, exec, env) {
  const { tracker, runner, sessions } = config.adapters;
  return {
    tracker: tracker === 'github' ? createGithubTracker(exec, config.board, config.baseRef, config.trustedBotId) : unknown('tracker', tracker),
    runner:
      runner === 'herdr'
        ? createHerdrRunner(exec, config.herdr?.spaceLabel ?? '', env.HC_TERMINAL_ID)
        : runner === 'tmux'
          ? createTmuxRunner(exec)
          : runner === 'print'
            ? createPrintRunner((line) => console.log(line))
            : unknown('runner', runner),
    sessions: sessions === 'claude-agents' ? createClaudeAgentsSessions(exec) : unknown('sessions', sessions),
  };
}
