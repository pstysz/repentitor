import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { keyDescription, workerArgs } from './config.mjs';
import {
  appendLog,
  CHANNEL,
  changeSlot,
  changeWait,
  claim,
  claimGroup,
  clearReapedLabels,
  clearStop,
  decide,
  findSlot,
  findWait,
  flowPath,
  isRunning,
  issueWorktrees,
  LOOP,
  listSlots,
  listTabs,
  listWaits,
  markReady,
  OWNER_WATCH,
  pauseLine,
  pausePath,
  pauseRefusal,
  readJson,
  readPause,
  readSessions,
  readStop,
  refusalText,
  release,
  removeTab,
  removeWait,
  staleLookup,
  stateHome,
  stopPath,
  tabsDir,
  writeState,
  writeTab,
  writeWait,
} from './flow.mjs';
import { liveSession, openTab, resume, sessionForeground, sessionsKnown, startTab, tabName } from './resume.mjs';
import { authorProblem } from './start-issue.mjs';
import { ORCHESTRATOR, recordSession } from './tick.mjs';

/** @typedef {import('./tick.mjs').LogEntry} LogEntry */
/**
 * @typedef {{
 *   config: import('./config.mjs').FlowConfig,
 *   commonDir: string,
 *   dir: string,
 *   read: (command: string[]) => string,
 *   env: Record<string, string | undefined>,
 *   runner: import('./adapters/index.mjs').Runner,
 *   tracker: import('./adapters/index.mjs').Tracker,
 *   sessions: import('./adapters/index.mjs').Sessions,
 *   now: number,
 *   dryRun: boolean,
 *   usage: string,
 * }} Deps
 * @typedef {(args: string[], deps: Deps) => string} Action
 */

const UNKNOWN = 'session state unknown: run outside the sandbox';

/**
 * @param {Deps} deps
 * @returns {string}
 */
function stateRoot({ commonDir, config }) {
  return join(commonDir, config.stateDir);
}

/**
 * @param {LogEntry} entry
 * @returns {string}
 */
function logLine({ time, action, issue, reason, evidence }) {
  return `${time} ${action} ${issue === null || issue === undefined ? '-' : `#${issue}`} ${reason} ${evidence}`;
}

/**
 * @param {Deps} deps
 * @param {string} action
 * @param {number | null} issue
 * @param {string} reason
 * @param {string} evidence
 * @returns {string}
 */
function finish(deps, action, issue, reason, evidence) {
  const entry = { time: new Date(deps.now).toISOString(), action, issue, reason, evidence };
  if (deps.dryRun) return `would log: ${logLine(entry)}`;
  appendLog(stateRoot(deps), entry);
  return logLine(entry);
}

/**
 * @param {string | undefined} value
 * @param {string} usage
 * @returns {number}
 */
function issueNumber(value, usage) {
  const issue = Number(value);
  if (!Number.isInteger(issue) || issue <= 0) throw new Error(usage);
  return issue;
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {import('./flow.mjs').Slot}
 */
function heldSlot(dir, issue) {
  const slot = listSlots(dir).find((held) => held.issue === issue);
  if (!slot) throw new Error(`slot of issue ${issue} is not held`);
  return slot;
}

/**
 * @param {Deps} deps
 */
function refuseStopped({ commonDir, config }) {
  const stop = readStop(stopPath(commonDir, config.stateDir));
  if (stop) throw new Error(`stopped since ${stop.at}`);
}

/**
 * @param {Deps} deps
 * @returns {ReturnType<import('./adapters/index.mjs').Sessions['list']>}
 */
function knownSessions({ sessions, env }) {
  const list = readSessions(sessions);
  if (list === undefined || !sessionsKnown(list, env.CLAUDE_CODE_SESSION_ID)) throw new Error(UNKNOWN);
  return list;
}

/**
 * @param {Deps} deps
 * @param {number} issue
 * @returns {{ key: string, name: string } | undefined}
 */
function startGroup({ dir, tracker, config }, issue) {
  const { state, labels, group } = tracker.issue(issue);
  if (state !== 'OPEN') throw new Error(`issue ${issue} is ${state}`);
  const author = authorProblem(tracker.authorRoles()[issue]);
  if (author) throw new Error(`issue ${issue}: ${author}`);
  return claimGroup(dir, issue, labels, group, config.labels.priority);
}

/** @type {Action} */
function start([issueArg, branch], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  if (!branch) throw new Error(deps.usage);
  const { config, commonDir, dir, read, env, runner, tracker, sessions, dryRun } = deps;
  refuseStopped(deps);
  const group = dryRun ? undefined : startGroup(deps, issue);
  const result = dryRun
    ? (pauseRefusal(dir, issue) ?? decide(listSlots(dir), issue, branch, config.slotCap, true))
    : claim(dir, issue, branch, staleLookup(read, tracker.issueState), config.slotCap, true, undefined, false, group);
  clearReapedLabels(result, config.labels.question, tracker, () => tracker);
  if (result.status === 'refused') throw new Error(refusalText(result, listSlots(dir), commonDir, sessions, env.CLAUDE_CODE_SESSION_ID));
  if (result.status !== 'claimed') throw new Error(`issue ${issue} is already claimed by ${branch}: ${result.status}`);
  /** @type {string | undefined} */
  let terminal;
  try {
    terminal = startTab(runner, {
      name: tabName(branch),
      folder: dirname(commonDir),
      prompt: `${config.startCommand} ${issue}`,
      args: workerArgs(config),
      ...(group && { group }),
    });
  } catch (error) {
    if (!dryRun) release(dir, issue, false);
    throw error;
  }
  if (terminal && !dryRun) changeSlot(dir, issue, (slot) => ({ ...slot, terminal }));
  return finish(deps, 'start', issue, branch, terminal ?? '-');
}

/** @type {Action} */
function respawn([issueArg], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  const { config, commonDir, dir, runner, now, dryRun } = deps;
  const slot = heldSlot(dir, issue);
  if (dryRun) return `would open #${issue} ${dirname(commonDir)}`;
  if (!openTab({ dir, mainRoot: dirname(commonDir), runner, now, args: workerArgs(config) }, slot)) {
    return finish(deps, 'respawn-skipped', issue, 'resumed inside the grace time', `resumedAt ${slot.resumedAt}`);
  }
  const resumed = changeSlot(dir, issue, (held) => ({ ...held, resumes: (held.resumes ?? 0) + 1 }));
  return finish(deps, 'respawn', issue, `resume ${resumed?.resumes}`, resumed?.terminal ?? '-');
}

/** @type {Action} */
function resumeClaim([issueArg], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  const { config, commonDir, dir, read, env, tracker, sessions, dryRun } = deps;
  refuseStopped(deps);
  const tree = issueWorktrees(read(['git', 'worktree', 'list', '--porcelain'])).find((entry) => entry.issue === issue);
  if (!tree) throw new Error(`issue ${issue} has no worktree`);
  const { branch, path } = tree;
  if (!existsSync(path)) throw new Error(`worktree ${path} of issue ${issue} is missing`);
  if (findSlot(dir, issue)) throw new Error(`issue ${issue} holds a slot record`);
  const wait = findWait(stateHome(commonDir, env), issue);
  if (wait && wait.answer === undefined) throw new Error(`issue ${issue} waits for the owner answer`);
  if (liveSession(wait?.sessionId, branch, path, knownSessions(deps))) throw new Error(`issue ${issue} has a live session in ${path}`);
  const result = dryRun
    ? (pauseRefusal(dir, issue) ?? decide(listSlots(dir), issue, branch, config.slotCap, false, true))
    : claim(dir, issue, branch, staleLookup(read, tracker.issueState), config.slotCap, false, wait?.sessionId, true);
  clearReapedLabels(result, config.labels.question, tracker, () => tracker);
  if (result.status === 'refused') throw new Error(refusalText(result, listSlots(dir), commonDir, sessions, env.CLAUDE_CODE_SESSION_ID));
  if (result.status !== 'continued') throw new Error(`issue ${issue} is already claimed by ${branch}: ${result.status}`);
  if (dryRun) return `would resume #${issue} ${branch}`;
  openClaim(deps, issue, wait);
  return finish(deps, 'resume-claim', issue, branch, findSlot(dir, issue)?.terminal ?? '-');
}

/**
 * @param {Deps} deps
 * @param {number} issue
 * @param {import('./flow.mjs').WaitRecord | undefined} wait
 */
function openClaim({ config, commonDir, dir, env, runner, now }, issue, wait) {
  const home = stateHome(commonDir, env);
  markReady(dir, issue, wait ? restored(wait) : { resumedClaim: true });
  try {
    openTab({ dir, mainRoot: dirname(commonDir), runner, now, args: workerArgs(config) }, heldSlot(dir, issue), wait?.answer);
  } catch (error) {
    release(dir, issue, false);
    if (wait) writeWait(dir, home, wait);
    throw error;
  }
  if (wait) removeWait(dir, home, issue);
}

/** @type {(keyof import('./flow.mjs').Slot)[]} */
const RESTORED = ['phase', 'passed', 'head', 'phaseAt', 'turns', 'queued', 'resumedClaim'];

/**
 * @param {import('./flow.mjs').WaitRecord} wait
 * @returns {Partial<import('./flow.mjs').Slot>}
 */
function restored(wait) {
  return Object.fromEntries(RESTORED.flatMap((key) => (wait[key] === undefined ? [] : [[key, wait[key]]])));
}

/**
 * @param {Deps} deps
 * @param {number} issue
 * @param {string} terminal
 * @param {string} [tabBranch]
 * @returns {boolean}
 */
function runsSession(deps, issue, terminal, tabBranch) {
  const trees = issueWorktrees(deps.read(['git', 'worktree', 'list', '--porcelain'])).filter((entry) => entry.issue === issue);
  const sessions = knownSessions(deps).filter((session) =>
    trees.length > 0
      ? trees.some((tree) => liveSession(undefined, tree.branch, tree.path, [session]))
      : tabBranch !== undefined && session.name === tabName(tabBranch),
  );
  return sessionForeground(deps, terminal, sessions) !== undefined;
}

/** @type {Action} */
function nudge([issueArg], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  const { dir, runner, now, dryRun } = deps;
  const { terminal, branch } = heldSlot(dir, issue);
  if (!terminal) throw new Error(`issue ${issue} has no terminal`);
  const runs = runsSession(deps, issue, terminal, branch);
  if (runs) runner.send(terminal, `Continue issue ${issue}: run /flow:flow-resume ${issue}.`);
  const nudgedAt = new Date(now).toISOString();
  const nudged = dryRun ? undefined : changeSlot(dir, issue, (slot) => ({ ...slot, nudges: (slot.nudges ?? 0) + 1, nudgedAt }));
  const count = `nudge ${nudged?.nudges ?? '-'}`;
  return runs
    ? finish(deps, 'nudge', issue, count, terminal)
    : finish(deps, 'nudge-refused', issue, `terminal ${terminal} does not run its session`, count);
}

/**
 * @param {Deps} deps
 * @param {number} issue
 * @param {boolean} add
 * @returns {string | undefined}
 */
function ownerLabel({ config, tracker }, issue, add) {
  if (!config.labels.question) return undefined;
  try {
    tracker.label(issue, config.labels.question, add);
    return undefined;
  } catch (error) {
    return `label failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** @type {Action} */
function ask([issueArg, file], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  if (!file) throw new Error(deps.usage);
  const { commonDir, dir, env, now, dryRun } = deps;
  const held = heldSlot(dir, issue);
  const input = JSON.parse(readFileSync(resolve(file), 'utf8'));
  if (!Array.isArray(input?.questions) || input.questions.length === 0) throw new Error(`${file} holds no questions`);
  const question = JSON.stringify(input);
  const questionAt = new Date(now).toISOString();
  const asking = (/** @type {import('./flow.mjs').Slot} */ slot) =>
    slot.resumedClaim === true
      ? [...listSlots(dir), ...listWaits(stateHome(commonDir, env)).filter((wait) => wait.answer === undefined)].find(
          (other) => other.issue !== issue && other.resumedClaim === true && other.question !== undefined,
        )?.issue
      : undefined;
  let deferredBy = dryRun ? asking(held) : undefined;
  if (!dryRun)
    changeSlot(dir, issue, ({ questionAskedAt: _asked, ...slot }) => {
      deferredBy = asking(slot);
      return deferredBy === undefined ? { ...slot, question, questionAt } : undefined;
    });
  if (deferredBy !== undefined) {
    if (!dryRun) release(dir, issue);
    const deferred = `deferred #${issue}: #${deferredBy} stores the owner question of a resumed claim${dryRun ? '' : '. The slot record is gone. End the turn.'}`;
    return [deferred, finish(deps, 'ask-deferred', issue, 'resumed claim question', ownerLabel(deps, issue, true) ?? `#${deferredBy}`)].join('\n');
  }
  const texts = input.questions.map((/** @type {{ question: string }} */ item) => item.question).join('\n\n');
  return finish(deps, 'question', issue, 'owner asked', ownerLabel(deps, issue, true) ?? texts);
}

/** @type {Action} */
function answer([issueArg, file], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  if (!file) throw new Error(deps.usage);
  const text = readFileSync(resolve(file), 'utf8')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
  if (text === '') throw new Error(deps.usage);
  const { commonDir, dir, env, runner, now, dryRun } = deps;
  const home = stateHome(commonDir, env);
  const slot = findSlot(dir, issue);
  if (slot) {
    if (!slot.terminal) throw new Error(`issue ${issue} has no terminal`);
    if (!runsSession(deps, issue, slot.terminal)) throw new Error(`issue ${issue}: terminal ${slot.terminal} does not run its session`);
    runner.send(slot.terminal, text);
    if (!dryRun) changeSlot(dir, issue, ({ question: _question, questionAt: _at, questionAskedAt: _asked, ...held }) => held);
  } else if (!findWait(home, issue)) throw new Error(`slot of issue ${issue} is not held`);
  else if (!dryRun) changeWait(dir, home, issue, (wait) => ({ ...wait, answer: text, answerAt: new Date(now).toISOString() }));
  return finish(deps, 'answer', issue, 'owner answered', ownerLabel(deps, issue, false) ?? text);
}

/** @type {Action} */
function answered([issueArg], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  const { dir } = deps;
  const held = heldSlot(dir, issue);
  if (!held.question) return `no stored question #${issue}`;
  changeSlot(dir, issue, ({ question: _question, questionAt: _at, questionAskedAt: _asked, ...slot }) => slot);
  return finish(deps, 'answer', issue, 'answered in the worker tab', ownerLabel(deps, issue, false) ?? '-');
}

/** @type {Action} */
function closeTab([name], deps) {
  if (!name) throw new Error(deps.usage);
  const { config, commonDir, runner, dryRun } = deps;
  const tabs = tabsDir(commonDir, config.stateDir);
  const record = listTabs(tabs).find((tab) => tab.name === name);
  if (!record) throw new Error(`tab ${name} has no record`);
  const session = recordSession(record, knownSessions(deps), dirname(commonDir));
  const foreground = session && record.terminal ? sessionForeground(deps, record.terminal, [session]) : undefined;
  if (record.terminal && foreground !== undefined) runner.kill(record.terminal);
  if (!dryRun) removeTab(tabs, name);
  const issue = record.issue ?? null;
  if (foreground !== undefined) return finish(deps, 'close-tab', issue, name, `foreground ${foreground}`);
  return finish(deps, 'tab-left', issue, name, session ? `session ${session.pid} not in the foreground` : 'no session');
}

/** @type {Action} */
function closeParent([issueArg], deps) {
  const issue = issueNumber(issueArg, deps.usage);
  deps.tracker.closeIssue(issue, 'All sub-issues are closed.');
  return finish(deps, 'close-parent', issue, 'all sub-issues closed', '-');
}

/** @type {Action} */
function openMilestone([argument, ...words], deps) {
  const title = words.join(' ');
  if (!argument || title === '') throw new Error(deps.usage);
  const { config, commonDir, runner, now, dryRun } = deps;
  refuseStopped(deps);
  const paused = readPause(pausePath(commonDir, config.stateDir));
  if (paused) throw new Error(pauseLine(paused));
  const name = `close-${argument}`;
  const terminal = startTab(runner, { name, folder: dirname(commonDir), prompt: `${config.milestoneCommand} ${argument}`, remoteControl: true });
  if (!dryRun)
    writeTab(tabsDir(commonDir, config.stateDir), { name, ...(terminal && { terminal }), milestone: title, at: new Date(now).toISOString() });
  return finish(deps, 'open-milestone', null, title, terminal ?? '-');
}

/**
 * @param {string} step
 * @param {string} milestone
 * @returns {string}
 */
function planBody(step, milestone) {
  return [
    '## Context',
    `The ${step} of the milestone ${milestone} needs a draft. The planning session drafts it and asks the owner for the approval.`,
    '',
    '## Done when',
    '- [ ] The owner approves the draft.',
    '- [ ] The approved draft lands.',
  ].join('\n');
}

/** @type {Action} */
function plan([step, ...words], deps) {
  const milestone = words.join(' ');
  if (!step || milestone === '') throw new Error(deps.usage);
  const { config, commonDir, tracker, dryRun } = deps;
  refuseStopped(deps);
  const paused = readPause(pausePath(commonDir, config.stateDir));
  if (paused) throw new Error(pauseLine(paused));
  const label = config.labels.planning;
  if (!label) throw new Error('labels.planning is not set');
  const title = `Draft the ${step} of ${milestone}`;
  const open = tracker.openIssues().find((issue) => issue.title === title && issue.labels.includes(label) && issue.milestone === milestone);
  if (open) return finish(deps, 'plan', open.number, 'exists', title);
  if (!tracker.labels().includes(label)) tracker.createLabel(label, keyDescription('labels.planning'));
  const issue = dryRun ? null : tracker.createIssue({ title, body: planBody(step, milestone), milestone, labels: [label] });
  return finish(deps, 'plan', issue, step, milestone);
}

/** @type {Action} */
function note([action, ...rest], deps) {
  const fields = rest.length === 2 ? [...rest, '-'] : rest;
  if (!action || rest.length < 2 || fields.length % 3 !== 0) throw new Error(deps.usage);
  /** @type {[number | null, string, string][]} */
  const triples = [];
  for (let at = 0; at < fields.length; at += 3) {
    const [issueArg, reason, evidence = '-'] = fields.slice(at, at + 3);
    if (!issueArg || !reason) throw new Error(deps.usage);
    triples.push([issueArg === '-' ? null : issueNumber(issueArg, deps.usage), reason, evidence]);
  }
  return triples.map(([issue, reason, evidence]) => finish(deps, action, issue, reason, evidence)).join('\n');
}

/**
 * @param {Deps} deps
 * @returns {string}
 */
function resumeTabs(deps) {
  const { config, commonDir, dir, runner, sessions, env, now, dryRun } = deps;
  /** @type {string[]} */
  const lines = [];
  const options = {
    dir,
    stopFile: stopPath(commonDir, config.stateDir),
    mainRoot: dirname(commonDir),
    runner,
    sessions,
    ownId: env.CLAUDE_CODE_SESSION_ID,
    now,
    args: workerArgs(config),
    dryRun,
    print: (/** @type {string} */ line) => lines.push(line),
  };
  /** @param {string} reason */
  const logResume = (reason) =>
    appendLog(stateRoot(deps), { time: new Date(now).toISOString(), action: 'resume', issue: null, reason, evidence: '' });
  try {
    const opened = resume(options);
    if (!dryRun) logResume(`tabs opened: ${opened}`);
    return [...lines, ...(dryRun ? [] : [`resumed, tabs opened: ${opened}`])].join('\n');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith('tabs failed:')) logResume(message);
    throw new Error([...lines, message].join('\n'));
  }
}

/** @type {Action} */
function orchestrate(_args, deps) {
  const { config, commonDir, runner, dryRun } = deps;
  const known = knownSessions(deps);
  const loopLine = openFlowTab(deps, { action: 'loop-tab', name: 'loop', file: LOOP, command: 'loop' });
  const channel = known.find((session) => session.name === ORCHESTRATOR);
  if (channel) {
    const own = runner.self(deps.env);
    if (!dryRun && own !== undefined && channel.sessionId !== undefined && channel.sessionId === deps.env.CLAUDE_CODE_SESSION_ID) {
      writeState(stateRoot(deps), CHANNEL, { terminal: own, at: new Date(deps.now).toISOString() });
    }
    const noTerminal = existsSync(join(stateRoot(deps), `${CHANNEL}.json`))
      ? []
      : ['channel has no terminal: run flow orchestrate in the flow-orchestrator tab'];
    return [loopLine, ...noTerminal, resumeTabs(deps)].join('\n');
  }
  const stopFile = stopPath(commonDir, config.stateDir);
  const stop = readStop(stopFile);
  if (!dryRun) clearStop(stopFile);
  const terminal = runner.start({
    name: ORCHESTRATOR,
    folder: dirname(commonDir),
    prompt: '/flow:flow-orchestrate',
    args: ['--autocompact', String(config.orchestratorWindow)],
    remoteControl: true,
  });
  if (!dryRun && terminal !== undefined) writeState(stateRoot(deps), CHANNEL, { terminal, at: new Date(deps.now).toISOString() });
  const line = finish(deps, 'orchestrate', null, stop ? `STOP at ${stop.at} removed` : 'no STOP', terminal ?? '-');
  return `${loopLine}\n${line}\n${openFlowTab(deps, { action: 'owner-tab', name: 'owner', file: OWNER_WATCH, command: 'owner' })}`;
}

/**
 * @param {Deps} deps
 * @param {{ action: string, name: string, file: string, command: string }} tab
 * @returns {string}
 */
function openFlowTab(deps, { action, name, file, command }) {
  try {
    const watcher = readJson(join(stateRoot(deps), `${file}.json`));
    if (watcher && isRunning(watcher.pid)) return finish(deps, action, null, 'already runs', String(watcher.pid));
    const terminal = deps.runner.start({ name, folder: dirname(deps.commonDir), argv: [process.execPath, flowPath, command] });
    return finish(deps, action, null, 'opened', terminal ?? '-');
  } catch (error) {
    return finish(deps, action, null, `failed ${error instanceof Error ? error.message : String(error)}`, '-');
  }
}

/** @type {Record<string, Action>} */
export const actions = {
  start,
  respawn,
  'resume-claim': resumeClaim,
  nudge,
  ask,
  answer,
  answered,
  'close-tab': closeTab,
  'close-parent': closeParent,
  'open-milestone': openMilestone,
  plan,
  note,
  orchestrate,
};
