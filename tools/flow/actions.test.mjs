import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendLog as hookAppendLog } from '../../.claude/skills/flow/hooks/slot.mjs';
import { actions } from './actions.mjs';
import { createGithubTracker } from './adapters/github.mjs';
import { createPrintRunner } from './adapters/print.mjs';
import { keyDescription, parseConfig } from './config.mjs';
import {
  claim,
  cli,
  findWait,
  flowPath,
  listSlots,
  listTabs,
  pausePath,
  RunnerError,
  slotsDir,
  stateHome,
  stopPath,
  tabsDir,
  worktreePath,
  writePause,
  writeStop,
  writeTab,
  writeWait,
} from './flow.mjs';

/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>} SessionList */

const fixture = {
  slotCap: 4,
  stateDir: 'state',
  cost: { timeZone: 'Europe/Berlin' },
  labels: { parked: 'paused', question: 'asks', priority: 'urgent' },
  board: { statusField: 'Phase', inProgress: 'Doing' },
  baseRef: 'upstream/trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  startCommand: 'make start',
  gateCommand: 'make gate',
  installCommand: 'make install',
  mainCheckCommand: 'make check',
  lockfile: 'deps.lock',
  planDir: '.plans',
  questionSkill: 'ask',
  commitSkill: 'commit',
  flowDir: 'lib/flow',
};
const config = parseConfig(JSON.stringify(fixture), 'fixture.json');
const modelConfig = parseConfig(JSON.stringify({ ...fixture, workerModel: 'm-1' }), 'fixture.json');
const minute = 60 * 1000;
const ownEnv = { CLAUDE_CODE_SESSION_ID: 'own', XDG_STATE_HOME: process.env.XDG_STATE_HOME };
const rolesRead =
  'gh api --paginate repos/o/r/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv';

function deadPid() {
  return spawnSync(process.execPath, ['-e', '']).pid;
}

/**
 * @param {string} repo
 * @returns {string}
 */
function ownerLine(repo) {
  /** @type {string[]} */
  const printedLines = [];
  createPrintRunner((line) => printedLines.push(line)).start({ name: 'owner', folder: repo, argv: [process.execPath, flowPath, 'owner'] });
  return printedLines.join('\n');
}

/**
 * @param {string} repo
 * @returns {string}
 */
function loopLine(repo) {
  /** @type {string[]} */
  const printedLines = [];
  createPrintRunner((line) => printedLines.push(line)).start({ name: 'loop', folder: repo, argv: [process.execPath, flowPath, 'loop'] });
  return printedLines.join('\n');
}

/**
 * @param {Record<string, string | (() => string)>} [answers]
 * @param {(command: string[]) => string} [write]
 */
function flowRepo(answers = {}, write = undefined) {
  const repo = mkdtempSync(join(tmpdir(), 'flow-actions-'));
  const configPath = join(mkdtempSync(join(tmpdir(), 'flow-actions-config-')), 'flow.json');
  writeFileSync(configPath, JSON.stringify(fixture));
  const commonDir = join(repo, '.git');
  const dir = slotsDir(commonDir, fixture.stateDir);
  mkdirSync(dir, { recursive: true });
  const stateRoot = join(commonDir, fixture.stateDir);
  /** @type {SessionList} */
  const sessions = [{ pid: 2, cwd: repo, sessionId: 'own', status: 'busy' }];
  /** @type {Record<string, string | (() => string)>} */
  const table = {
    'git rev-parse --path-format=absolute --git-common-dir': commonDir,
    'claude agents --json': () => JSON.stringify(sessions),
    'gh pr list -R o/r --state open --limit 100 --json number,title,headRefName,createdAt,statusCheckRollup,isCrossRepository': '[]',
    'git worktree list --porcelain': '',
    'git remote': 'upstream\n',
    'git remote get-url upstream': 'git@github-personal:o/r.git',
    ...answers,
  };
  /** @type {string[]} */
  const reads = [];
  const read = (/** @type {string[]} */ command) => {
    const key = command.join(' ');
    reads.push(key);
    const answer = table[key] ?? fallback(key);
    if (answer === undefined) throw new Error(`unexpected read: ${key}`);
    return typeof answer === 'function' ? answer() : answer;
  };
  const flow = (/** @type {string[]} */ args, /** @type {Record<string, string | undefined>} */ env = ownEnv) =>
    cli([...args, '--root', repo, '--config', configPath], env, read, undefined, write);
  /**
   * @param {number} issue
   * @param {Partial<Slot>} [fields]
   */
  const hold = (issue, fields = {}) =>
    writeFileSync(
      join(dir, `${issue}.json`),
      JSON.stringify({ issue, branch: `chore/${issue}-x`, claimedAt: new Date().toISOString(), ready: true, pid: deadPid(), ...fields }),
    );
  const slot = (/** @type {number} */ issue) => listSlots(dir).find((held) => held.issue === issue);
  const log = () =>
    existsSync(join(stateRoot, 'log.jsonl'))
      ? readFileSync(join(stateRoot, 'log.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : [];
  return {
    repo,
    commonDir,
    dir,
    home: stateHome(commonDir, ownEnv),
    stateRoot,
    sessions,
    table,
    reads,
    read,
    flow,
    hold,
    slot,
    log,
    stopFile: stopPath(commonDir, fixture.stateDir),
  };
}

/**
 * @param {string} key
 * @returns {string | undefined}
 */
function fallback(key) {
  if (/^gh issue view -R o\/r \d+ --json state --jq \.state$/.test(key)) return 'OPEN';
  if (/^gh issue view -R o\/r \d+ --json title,state,assignees,labels,url,projectItems,parent$/.test(key)) {
    return JSON.stringify({ title: 'Task', state: 'OPEN', assignees: [], labels: [], url: '', projectItems: [] });
  }
  if (key === rolesRead) return '12\tOWNER\tfalse\t1\tUser\n77\tOWNER\tfalse\t1\tUser';
  return undefined;
}

/**
 * @param {number} issue
 * @param {string} state
 * @param {string[]} labels
 * @returns {Record<string, string>}
 */
function issueView(issue, state, labels) {
  return {
    [`gh issue view -R o/r ${issue} --json title,state,assignees,labels,url,projectItems,parent`]: JSON.stringify({
      title: 'Task',
      state,
      assignees: [],
      labels: labels.map((name) => ({ name })),
      url: '',
      projectItems: [],
      parent: null,
    }),
  };
}

/** @type {import('vitest').MockInstance<typeof console.log>} */
let printed;
beforeEach(() => {
  printed = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  printed.mockRestore();
});

const lines = () => printed.mock.calls.map(([line]) => String(line));

/**
 * @param {ReturnType<typeof flowRepo>} repo
 * @param {Partial<import('./actions.mjs').Deps>} fields
 * @returns {import('./actions.mjs').Deps}
 */
function deps({ commonDir, dir, read, sessions }, fields) {
  return {
    config,
    commonDir,
    dir,
    read,
    env: ownEnv,
    runner: fakeRunner(),
    tracker: createGithubTracker({ read, write: () => '' }, config.board, config.baseRef),
    sessions: { list: () => sessions, loginExpiresAt: () => undefined },
    now: Date.now(),
    dryRun: false,
    usage: 'usage',
    ...fields,
  };
}

/**
 * @param {Partial<import('./adapters/index.mjs').Runner>} [fields]
 * @returns {import('./adapters/index.mjs').Runner}
 */
function fakeRunner(fields = {}) {
  return {
    start: () => undefined,
    send() {},
    kill() {},
    foreground: () => undefined,
    self: () => undefined,
    disableRevive() {},
    rename() {},
    ...fields,
  };
}

const REFUSED = 'issue 7: terminal t-7 does not run its session';

/**
 * @param {number | undefined} foreground
 * @param {boolean} [worktree]
 */
function workerTab(foreground, worktree = true) {
  const repo = flowRepo({ 'ps -o ppid= -p 106': '   1', 'ps -o ppid= -p 107': '   55', 'ps -o ppid= -p 109': '   1' });
  const path = worktreePath(repo.repo, 'chore/7-x');
  if (worktree) repo.table['git worktree list --porcelain'] = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/7-x\n`;
  repo.sessions.push({ pid: 107, cwd: worktree ? path : repo.repo, name: '7-x', status: 'idle' });
  /** @type {string[][]} */
  const sent = [];
  const runner = fakeRunner({ foreground: () => foreground, send: (terminal, text) => sent.push([terminal, text]) });
  return { repo, path, sent, runner };
}

/** @param {number | undefined} foreground */
function secondWorktreeTab(foreground) {
  const tab = workerTab(foreground);
  tab.repo.table['git worktree list --porcelain'] = ['chore/7-a', 'chore/7-x']
    .map((branch) => `worktree ${worktreePath(tab.repo.repo, branch)}\nHEAD abc\nbranch refs/heads/${branch}\n`)
    .join('\n');
  return tab;
}

describe('start', () => {
  it('starts the worker with the model of workerModel', () => {
    const repo = flowRepo();
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, { config: modelConfig, runner: createPrintRunner(console.log) }));
    expect(lines()).toContain(`cd ${repo.repo} && claude --model m-1 -n 12-a-b --settings '{"remoteControlAtStartup":false}' 'make start 12'`);
  });

  it('opens the start tab and leaves a reserved slot, then refuses a second start', () => {
    const { repo, dir, flow, slot, log } = flowRepo();
    flow(['start', '12', 'feat/12-a-b']);
    expect(lines()).toEqual([
      '# group issue:12 Task',
      `cd ${repo} && claude -n 12-a-b --settings '{"remoteControlAtStartup":false}' 'make start 12'`,
    ]);
    expect(slot(12)).toMatchObject({ branch: 'feat/12-a-b', reserved: true, ready: false });
    expect(log().map((entry) => [entry.action, entry.issue])).toEqual([['start', 12]]);
    writeFileSync(join(dir, '12.json'), JSON.stringify({ ...slot(12), pid: deadPid() }));
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('issue 12');
    expect(lines()).toHaveLength(2);
  });

  it('passes the group of the issue to the runner', () => {
    const repo = flowRepo({
      'gh issue view -R o/r 12 --json title,state,assignees,labels,url,projectItems,parent': JSON.stringify({
        title: 'Task',
        state: 'OPEN',
        assignees: [],
        labels: [],
        url: '',
        projectItems: [],
        parent: { number: 5, title: 'Feature' },
      }),
    });
    const start = vi.fn();
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, { runner: fakeRunner({ start }) }));
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ group: { key: 'parent:5', name: 'Feature' } }));
  });

  it('records the group of the issue on the slot and in groups.json', () => {
    const { flow, slot, stateRoot } = flowRepo({
      'gh issue view -R o/r 12 --json title,state,assignees,labels,url,projectItems,parent': JSON.stringify({
        title: 'Task',
        state: 'OPEN',
        assignees: [],
        labels: [],
        url: '',
        projectItems: [],
        parent: { number: 5, title: 'Feature' },
      }),
    });
    flow(['start', '12', 'feat/12-a-b']);
    expect(slot(12)).toMatchObject({ number: 1, group: 'parent:5' });
    expect(JSON.parse(readFileSync(join(stateRoot, 'groups.json'), 'utf8'))).toEqual({ 'parent:5': { name: 'Feature', home: 1 } });
  });

  describe.each([
    ['a priority issue', (/** @type {string} */ _stateRoot) => [{ name: 'urgent' }]],
    [
      'a queued issue',
      (/** @type {string} */ stateRoot) => {
        mkdirSync(stateRoot, { recursive: true });
        writeFileSync(join(stateRoot, 'QUEUE'), JSON.stringify({ issues: [12] }));
        return [];
      },
    ],
  ])('a start of %s', (_name, prepare) => {
    function reservedStart() {
      const repo = flowRepo();
      const labels = prepare(repo.stateRoot);
      repo.table['gh issue view -R o/r 12 --json title,state,assignees,labels,url,projectItems,parent'] = JSON.stringify({
        title: 'Task',
        state: 'OPEN',
        assignees: [],
        labels,
        url: '',
        projectItems: [],
        parent: { number: 5, title: 'Feature' },
      });
      repo.flow(['start', '12', 'feat/12-a-b']);
      return repo;
    }

    it('writes no group and no groups.json entry', () => {
      const { slot, stateRoot } = reservedStart();
      expect(slot(12)).toMatchObject({ reserved: true });
      expect(slot(12)).not.toHaveProperty('group');
      expect(existsSync(join(stateRoot, 'groups.json'))).toBe(false);
    });

    it('adds no group at the worker claim on the reserved record', () => {
      const { dir, slot, stateRoot } = reservedStart();
      claim(dir, 12, 'feat/12-a-b', () => false, fixture.slotCap, false, undefined, false, { key: 'parent:5', name: 'Feature' });
      expect(slot(12)).not.toHaveProperty('group');
      expect(existsSync(join(stateRoot, 'groups.json'))).toBe(false);
    });
  });

  it('reads no issue on a dry run', () => {
    const { flow, reads } = flowRepo();
    flow(['start', '12', 'feat/12-a-b', '--dry-run']);
    expect(reads.filter((key) => key.startsWith('gh issue view -R o/r 12 --json title'))).toEqual([]);
    expect(reads.filter((key) => key.startsWith('gh api --paginate'))).toEqual([]);
  });

  it('refuses a start of an issue whose author is no collaborator', () => {
    const { flow, slot, log } = flowRepo({ [rolesRead]: '12\tNONE\tfalse\t9\tUser' });
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('issue 12: author NONE');
    expect(slot(12)).toBeUndefined();
    expect(lines()).toEqual([]);
    expect(log()).toEqual([]);
  });

  it('refuses a start of an open issue with no role', () => {
    const { flow, slot } = flowRepo({ [rolesRead]: '77\tOWNER\tfalse\t1\tUser' });
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('issue 12: author unknown');
    expect(slot(12)).toBeUndefined();
  });

  it('names the state of a closed issue and reads no role', () => {
    const { flow, slot, reads, log } = flowRepo({ ...issueView(12, 'CLOSED', []), [rolesRead]: '77\tOWNER\tfalse\t1\tUser' });
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('issue 12 is CLOSED');
    expect(reads.filter((key) => key === rolesRead)).toEqual([]);
    expect(slot(12)).toBeUndefined();
    expect(lines()).toEqual([]);
    expect(log()).toEqual([]);
  });

  it('starts an issue of the trusted bot', () => {
    const repo = flowRepo({ [rolesRead]: '12\tNONE\tfalse\t700\tBot' });
    const tracker = createGithubTracker({ read: repo.read, write: () => '' }, config.board, config.baseRef, 700);
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, { tracker }));
    expect(repo.slot(12)).toMatchObject({ branch: 'feat/12-a-b', reserved: true });
  });

  it('refuses a start while the slots are full', () => {
    const { flow, hold, slot } = flowRepo();
    for (const issue of [1, 2, 3, 4]) hold(issue, { ready: false, reserved: true });
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('4 of 4 slots are held');
    expect(lines()).toEqual([]);
    expect(slot(12)).toBeUndefined();
  });

  it('refuses a start and a milestone tab under STOP', () => {
    const { commonDir, flow, slot, stopFile } = flowRepo();
    writeStop(stopFile);
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('stopped since');
    expect(() => flow(['open-milestone', '3', 'Stage', 'three'])).toThrow('stopped since');
    expect(lines()).toEqual([]);
    expect(slot(12)).toBeUndefined();
    expect(listTabs(tabsDir(commonDir, fixture.stateDir))).toEqual([]);
  });

  it('start refuses while paused', () => {
    const { commonDir, flow, slot } = flowRepo();
    const pause = writePause(pausePath(commonDir, fixture.stateDir), 'main red');
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow(`paused since ${pause.at}: main red`);
    expect(lines()).toEqual([]);
    expect(slot(12)).toBeUndefined();
  });

  it('start refuses a dry run while paused', () => {
    const { commonDir, flow, slot, log } = flowRepo();
    const pause = writePause(pausePath(commonDir, fixture.stateDir), 'main red');
    expect(() => flow(['start', '12', 'feat/12-a-b', '--dry-run'])).toThrow(`paused since ${pause.at}: main red`);
    expect(lines()).toEqual([]);
    expect(slot(12)).toBeUndefined();
    expect(log()).toEqual([]);
  });

  it('start plans a dry run for the issue the pause allows', () => {
    const { commonDir, flow } = flowRepo();
    const file = pausePath(commonDir, fixture.stateDir);
    writeFileSync(file, JSON.stringify({ ...writePause(file, 'main red'), allow: 12 }));
    expect(flow(['start', '12', 'feat/12-a-b', '--dry-run'])).toContain('would run: ');
  });

  it('releases the claim without a tab record when the runner fails', () => {
    const repo = flowRepo();
    const runner = fakeRunner({
      start: () => {
        throw new Error('no tab');
      },
    });
    const run = () => actions.start?.(['12', 'feat/12-a-b'], deps(repo, { runner }));
    expect(run).toThrow(RunnerError);
    expect(run).toThrow('no tab');
    expect(repo.slot(12)).toBeUndefined();
    expect(listTabs(tabsDir(repo.commonDir, fixture.stateDir))).toEqual([]);
    expect(repo.log().filter((entry) => entry.action === 'release')).toEqual([]);
  });

  it('stores the terminal of the start tab in the slot', () => {
    const repo = flowRepo();
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, { runner: fakeRunner({ start: () => 't-12' }) }));
    expect(repo.slot(12)?.terminal).toBe('t-12');
  });

  /**
   * @param {string} state
   * @returns {string[][]}
   */
  function startOverReaped(state) {
    const repo = flowRepo(issueView(7, state, ['asks']));
    repo.hold(7);
    /** @type {string[][]} */
    const writes = [];
    const write = (/** @type {string[]} */ command) => {
      writes.push(command);
      return '';
    };
    const tracker = createGithubTracker({ read: repo.read, write }, config.board, config.baseRef);
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, { tracker }));
    expect(repo.slot(7)).toBeUndefined();
    return writes;
  }

  it('removes the question label of a reaped closed issue', () => {
    expect(startOverReaped('CLOSED')).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--remove-label', 'asks']]);
  });

  it('keeps the question label of a reaped open issue', () => {
    expect(startOverReaped('OPEN')).toEqual([]);
  });

  it('starts although the label read of a reaped closed issue fails', () => {
    const repo = flowRepo({
      'gh issue view -R o/r 7 --json title,state,assignees,labels,url,projectItems,parent': () => {
        throw new Error('gh down');
      },
    });
    repo.hold(7);
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, {}));
    expect(repo.slot(7)).toBeUndefined();
    expect(repo.slot(12)).toMatchObject({ branch: 'feat/12-a-b' });
  });

  it('prints the start on a dry run and claims nothing', () => {
    const { repo, flow, slot, log } = flowRepo();
    expect(flow(['start', '12', 'feat/12-a-b', '--dry-run'])).toContain(
      `would run: cd ${repo} && claude -n 12-a-b --settings '{"remoteControlAtStartup":false}' 'make start 12'`,
    );
    expect(slot(12)).toBeUndefined();
    expect(log()).toEqual([]);
  });
});

describe('nudge', () => {
  it('fails without a terminal', () => {
    const { flow, hold } = flowRepo();
    hold(7);
    expect(() => flow(['nudge', '7'])).toThrow('issue 7 has no terminal');
  });

  it('sends the resume prompt and counts the nudge when the foreground of the terminal is the session of the worktree or its parent', () => {
    for (const foreground of [107, 55]) {
      const { repo, sent, runner } = workerTab(foreground);
      repo.hold(7, { terminal: 't-7' });
      actions.nudge?.(['7'], deps(repo, { runner }));
      expect(sent).toEqual([['t-7', 'Continue issue 7: run /flow:flow-resume 7.']]);
      expect(repo.slot(7)).toMatchObject({ nudges: 1, nudgedAt: expect.any(String) });
      expect(repo.log()).toMatchObject([{ action: 'nudge', issue: 7, reason: 'nudge 1', evidence: 't-7' }]);
    }
  });

  it('sends when a second session of the worktree is the foreground', () => {
    const { repo, path, sent, runner } = workerTab(107);
    repo.sessions.splice(1, 0, { pid: 106, cwd: path, status: 'idle' });
    repo.hold(7, { terminal: 't-7' });
    actions.nudge?.(['7'], deps(repo, { runner }));
    expect(sent).toHaveLength(1);
  });

  it('sends when the session works in the second of two worktrees of the issue', () => {
    const { repo, sent, runner } = secondWorktreeTab(107);
    repo.hold(7, { terminal: 't-7' });
    actions.nudge?.(['7'], deps(repo, { runner }));
    expect(sent).toHaveLength(1);
    expect(repo.log().map((entry) => entry.action)).toEqual(['nudge']);
  });

  it('sends nothing, counts the nudge and logs nudge-refused when the foreground is another process or missing', () => {
    for (const foreground of [99, undefined]) {
      const { repo, sent, runner } = workerTab(foreground);
      repo.hold(7, { terminal: 't-7' });
      const now = Date.parse('2026-12-02T13:00:00+01:00');
      expect(actions.nudge?.(['7'], deps(repo, { runner, now }))).toContain('nudge-refused #7');
      expect(sent).toEqual([]);
      expect(repo.slot(7)).toMatchObject({ nudges: 1, nudgedAt: new Date(now).toISOString() });
      expect(repo.log()).toMatchObject([{ action: 'nudge-refused', issue: 7, reason: 'terminal t-7 does not run its session', evidence: 'nudge 1' }]);
    }
  });

  it('takes the worktree of the issue from git, so a slot record that names another live session sends nothing', () => {
    const { repo, sent, runner } = workerTab(109);
    repo.sessions.push({ pid: 109, cwd: worktreePath(repo.repo, 'chore/9-y'), sessionId: 's-9', name: '9-y', status: 'idle' });
    repo.hold(7, { terminal: 't-7', sessionId: 's-9', branch: 'chore/9-y' });
    actions.nudge?.(['7'], deps(repo, { runner }));
    expect(sent).toEqual([]);
    expect(repo.log().map((entry) => entry.action)).toEqual(['nudge-refused']);
  });

  it('matches an issue with no worktree by the tab name of the slot branch', () => {
    const { repo, sent, runner } = workerTab(107, false);
    repo.hold(7, { terminal: 't-7' });
    actions.nudge?.(['7'], deps(repo, { runner }));
    expect(sent).toHaveLength(1);
    repo.hold(7, { terminal: 't-7', branch: 'chore/7-other' });
    actions.nudge?.(['7'], deps(repo, { runner }));
    expect(sent).toHaveLength(1);
    expect(repo.log().map((entry) => entry.action)).toEqual(['nudge', 'nudge-refused']);
  });

  it('fails and counts nothing while the session state is unknown', () => {
    const { repo, sent, runner } = workerTab(107);
    repo.hold(7, { terminal: 't-7' });
    expect(() => actions.nudge?.(['7'], deps(repo, { runner, sessions: { list: () => [], loginExpiresAt: () => undefined } }))).toThrow(
      'session state unknown: run outside the sandbox',
    );
    expect(sent).toEqual([]);
    expect(repo.slot(7)).not.toHaveProperty('nudges');
  });

  it('a dry run of a refused nudge changes no slot record', () => {
    const { repo, sent, runner } = workerTab(99);
    repo.hold(7, { terminal: 't-7' });
    expect(actions.nudge?.(['7'], deps(repo, { runner, dryRun: true }))).toContain('would log:');
    expect(sent).toEqual([]);
    expect(repo.slot(7)).not.toHaveProperty('nudges');
  });

  it('the tick prints no second nudge line after a refused nudge', () => {
    const { repo, sessions, table, flow, hold, slot, log } = flowRepo({
      'claude auth status --json': JSON.stringify({}),
      'make order --json': JSON.stringify({ issues: [], closable: [] }),
      'gh issue list -R o/r --state open --limit 500 --json number,title,subIssuesSummary,subIssues': '[]',
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems': '[]',
      'git branch --format=%(refname:short)': '',
      'git branch -r --format=%(refname:short)': '',
    });
    const path = worktreePath(repo, 'chore/7-x');
    table['git worktree list --porcelain'] = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/7-x\n`;
    sessions.push({ pid: 107, cwd: path, name: '7-x', status: 'idle' });
    const old = new Date(Date.now() - 40 * minute).toISOString();
    hold(7, { terminal: 't-7', phase: 'planned', claimedAt: old, phaseAt: old, heartbeat: old });
    const nudges = () =>
      flow(['tick'])
        .split('\n')
        .filter((line) => line.startsWith('nudge '));
    expect(nudges()).toEqual(['nudge 7 idle 40m']);
    flow(['nudge', '7']);
    expect(lines()).toEqual([]);
    expect(slot(7)).toMatchObject({ nudges: 1 });
    expect(log().map((entry) => entry.action)).toContain('nudge-refused');
    expect(nudges()).toEqual([]);
  });
});

describe('ask', () => {
  const input = { questions: [{ question: 'Which one?', header: 'Pick', options: [{ label: 'A', description: 'a' }], multiSelect: false }] };

  /** @param {unknown} json */
  function questionFile(json) {
    const file = join(mkdtempSync(join(tmpdir(), 'flow-ask-')), 'question.json');
    writeFileSync(file, typeof json === 'string' ? json : JSON.stringify(json, null, 2));
    return file;
  }

  /** @param {string} text */
  function answerFile(text) {
    const file = join(mkdtempSync(join(tmpdir(), 'flow-answer-')), 'answer.txt');
    writeFileSync(file, text);
    return file;
  }

  /** @param {ReturnType<typeof flowRepo>} repo */
  function recordingTracker({ read }) {
    /** @type {string[][]} */
    const writes = [];
    const tracker = createGithubTracker(
      {
        read,
        write: (command) => {
          writes.push(command);
          return '';
        },
      },
      config.board,
      config.baseRef,
    );
    return { tracker, writes };
  }

  it('stores the question JSON on one line, adds the label and logs the question', () => {
    const repo = flowRepo();
    repo.hold(7, { questionAskedAt: '2026-12-02T11:00:00.000Z' });
    const { tracker, writes } = recordingTracker(repo);
    actions.ask?.(['7', questionFile(input)], deps(repo, { tracker }));
    expect(repo.slot(7)).toMatchObject({ question: JSON.stringify(input), questionAt: expect.any(String) });
    expect(repo.slot(7)).not.toHaveProperty('questionAskedAt');
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--add-label', 'asks']]);
    expect(repo.log()).toMatchObject([{ action: 'question', issue: 7, reason: 'owner asked', evidence: 'Which one?' }]);
  });

  it('refuses a file without a questions array and stores nothing', () => {
    const repo = flowRepo();
    repo.hold(7);
    const file = questionFile({ question: 'Which one?' });
    expect(() => actions.ask?.(['7', file], deps(repo, {}))).toThrow(`${file} holds no questions`);
    expect(() => actions.ask?.(['7', questionFile('not json')], deps(repo, {}))).toThrow();
    expect(repo.slot(7)).not.toHaveProperty('question');
    expect(repo.log()).toEqual([]);
  });

  it('logs a failed label call and keeps the stored question', () => {
    const repo = flowRepo();
    repo.hold(7);
    const tracker = {
      ...createGithubTracker({ read: repo.read, write: () => '' }, config.board, config.baseRef),
      label: () => {
        throw new Error('no network');
      },
    };
    actions.ask?.(['7', questionFile(input)], deps(repo, { tracker }));
    expect(repo.slot(7)?.question).toBe(JSON.stringify(input));
    expect(repo.log()).toMatchObject([{ action: 'question', issue: 7, evidence: 'label failed: no network' }]);
  });

  const asked = {
    terminal: 't-7',
    question: JSON.stringify(input),
    questionAt: '2026-12-02T11:00:00.000Z',
    questionAskedAt: '2026-12-02T11:01:00.000Z',
  };

  it('answer sends the text to the worker, clears the question, removes the label and logs the answer', () => {
    for (const foreground of [107, 55]) {
      const { repo, sent, runner } = workerTab(foreground);
      repo.hold(7, asked);
      const { tracker, writes } = recordingTracker(repo);
      actions.answer?.(['7', answerFile('Which one?\nA')], deps(repo, { tracker, runner }));
      expect(sent).toEqual([['t-7', 'Which one? A']]);
      expect(repo.slot(7)).not.toHaveProperty('question');
      expect(repo.slot(7)).not.toHaveProperty('questionAt');
      expect(repo.slot(7)).not.toHaveProperty('questionAskedAt');
      expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--remove-label', 'asks']]);
      expect(repo.log()).toMatchObject([{ action: 'answer', issue: 7, reason: 'owner answered', evidence: 'Which one? A' }]);
    }
  });

  it('answer sends when a second session of the worktree is the foreground', () => {
    const { repo, path, sent, runner } = workerTab(107);
    repo.sessions.splice(1, 0, { pid: 106, cwd: path, status: 'idle' });
    repo.hold(7, asked);
    actions.answer?.(['7', answerFile('A')], deps(repo, { runner }));
    expect(sent).toEqual([['t-7', 'A']]);
  });

  it('answer sends when the session works in the second of two worktrees of the issue', () => {
    const { repo, sent, runner } = secondWorktreeTab(107);
    repo.hold(7, asked);
    actions.answer?.(['7', answerFile('A')], deps(repo, { runner }));
    expect(sent).toEqual([['t-7', 'A']]);
    expect(repo.slot(7)).not.toHaveProperty('question');
  });

  /**
   * @param {ReturnType<typeof workerTab>} tab
   * @param {Partial<Slot>} [fields]
   */
  function refusedAnswer({ repo, sent, runner }, fields = {}) {
    repo.hold(7, { ...asked, ...fields });
    const { tracker, writes } = recordingTracker(repo);
    expect(() => actions.answer?.(['7', answerFile('A')], deps(repo, { tracker, runner }))).toThrow(REFUSED);
    expect(sent).toEqual([]);
    expect(repo.slot(7)).toMatchObject(asked);
    expect(writes).toEqual([]);
    expect(repo.log()).toEqual([]);
  }

  it('answer fails, sends nothing and keeps the question and the label when the foreground is another process or missing', () => {
    for (const foreground of [99, undefined]) refusedAnswer(workerTab(foreground));
  });

  it('answer takes the worktree of the issue from git, so a slot record that names another live session fails', () => {
    const tab = workerTab(109);
    tab.repo.sessions.push({ pid: 109, cwd: worktreePath(tab.repo.repo, 'chore/9-y'), sessionId: 's-9', name: '9-y', status: 'idle' });
    refusedAnswer(tab, { sessionId: 's-9', branch: 'chore/9-y' });
  });

  it('answer fails for an issue with no worktree', () => {
    refusedAnswer(workerTab(107, false));
  });

  it('answer fails without a terminal or without a text', () => {
    const repo = flowRepo();
    repo.hold(7, { question: JSON.stringify(input) });
    expect(() => actions.answer?.(['7', answerFile('A')], deps(repo, {}))).toThrow('issue 7 has no terminal');
    expect(() => actions.answer?.(['7'], deps(repo, {}))).toThrow('usage');
    expect(() => actions.answer?.(['7', answerFile(' \n')], deps(repo, {}))).toThrow('usage');
    expect(repo.slot(7)?.question).toBe(JSON.stringify(input));
  });

  it('answered clears a stored question, removes the label and logs the answer', () => {
    const repo = flowRepo();
    repo.hold(7, {
      terminal: 't-7',
      question: JSON.stringify(input),
      questionAt: '2026-12-02T11:00:00.000Z',
      questionAskedAt: '2026-12-02T11:01:00.000Z',
    });
    const { tracker, writes } = recordingTracker(repo);
    /** @type {string[][]} */
    const sent = [];
    const runner = fakeRunner({ send: (terminal, text) => sent.push([terminal, text]) });
    actions.answered?.(['7'], deps(repo, { tracker, runner }));
    expect(sent).toEqual([]);
    expect(repo.slot(7)).not.toHaveProperty('question');
    expect(repo.slot(7)).not.toHaveProperty('questionAt');
    expect(repo.slot(7)).not.toHaveProperty('questionAskedAt');
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--remove-label', 'asks']]);
    expect(repo.log()).toMatchObject([{ action: 'answer', issue: 7, reason: 'answered in the worker tab' }]);
  });

  it('answered after flow answer changes nothing', () => {
    const repo = flowRepo();
    repo.hold(7);
    const { tracker, writes } = recordingTracker(repo);
    expect(actions.answered?.(['7'], deps(repo, { tracker }))).toBe('no stored question #7');
    expect(writes).toEqual([]);
    expect(repo.log()).toEqual([]);
  });

  it('answered fails for a slot that is not held', () => {
    const repo = flowRepo();
    expect(() => actions.answered?.(['7'], deps(repo, {}))).toThrow('slot of issue 7 is not held');
  });

  describe('owner wait', () => {
    const now = Date.parse('2026-12-02T13:00:00+01:00');

    /** @param {ReturnType<typeof flowRepo>} repo */
    function waiting({ dir, home }) {
      writeWait(dir, home, {
        issue: 7,
        branch: 'chore/7-x',
        claimedAt: '2026-12-02T09:00:00.000Z',
        ready: true,
        pid: deadPid(),
        sessionId: 's-7',
        question: JSON.stringify(input),
        questionAt: '2026-12-02T11:00:00.000Z',
        questionAskedAt: '2026-12-02T11:01:00.000Z',
        releasedAt: '2026-12-02T11:30:00.000Z',
      });
    }

    it('answer of a wait record stores the one-line text and answerAt, sends nothing, removes the label and logs the answer', () => {
      const repo = flowRepo();
      waiting(repo);
      const { tracker, writes } = recordingTracker(repo);
      const send = vi.fn();
      actions.answer?.(['7', answerFile('Which one?\nA')], deps(repo, { tracker, runner: fakeRunner({ send }), now }));
      expect(send).not.toHaveBeenCalled();
      expect(findWait(repo.home, 7)).toMatchObject({ answer: 'Which one? A', answerAt: new Date(now).toISOString(), sessionId: 's-7' });
      expect(JSON.parse(readFileSync(join(repo.home ?? '', 'waits', '7.json'), 'utf8')).answer).toBe('Which one? A');
      expect(existsSync(join(repo.stateRoot, 'waits'))).toBe(false);
      expect(repo.slot(7)).toBeUndefined();
      expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--remove-label', 'asks']]);
      expect(repo.log()).toMatchObject([{ action: 'answer', issue: 7, reason: 'owner answered', evidence: 'Which one? A' }]);
    });

    it('answer of a wait record on a dry run writes nothing', () => {
      const repo = flowRepo();
      waiting(repo);
      const { tracker } = recordingTracker(repo);
      actions.answer?.(['7', answerFile('A')], deps(repo, { tracker, now, dryRun: true }));
      expect(findWait(repo.home, 7)).not.toHaveProperty('answer');
      expect(repo.log()).toEqual([]);
    });

    it('answer fails with neither a slot record nor a wait record', () => {
      const repo = flowRepo();
      expect(() => actions.answer?.(['7', answerFile('A')], deps(repo, {}))).toThrow('slot of issue 7 is not held');
    });

    it('answer fails for a wait record under the git common dir and leaves it unchanged', () => {
      const repo = flowRepo();
      waiting(repo);
      const old = join(repo.stateRoot, 'waits', '7.json');
      mkdirSync(join(repo.stateRoot, 'waits'));
      renameSync(join(repo.home ?? '', 'waits', '7.json'), old);
      const stored = readFileSync(old, 'utf8');
      expect(() => actions.answer?.(['7', answerFile('A')], deps(repo, {}))).toThrow('slot of issue 7 is not held');
      expect(readFileSync(old, 'utf8')).toBe(stored);
    });

    it('answer finds no wait record without a state home', () => {
      const repo = flowRepo();
      waiting(repo);
      expect(() => actions.answer?.(['7', answerFile('A')], deps(repo, { env: { CLAUDE_CODE_SESSION_ID: 'own' } }))).toThrow(
        'slot of issue 7 is not held',
      );
      expect(findWait(repo.home, 7)).not.toHaveProperty('answer');
    });

    it('answered of a slot record with an answer field and no question changes nothing', () => {
      const repo = flowRepo();
      const fields = { answer: 'A', answerAt: '2026-12-02T11:40:00.000Z' };
      repo.hold(7, { terminal: 't-7', ...fields });
      const { tracker, writes } = recordingTracker(repo);
      expect(actions.answered?.(['7'], deps(repo, { tracker }))).toBe('no stored question #7');
      expect(repo.slot(7)).toMatchObject(fields);
      expect(writes).toEqual([]);
      expect(repo.log()).toEqual([]);
    });
  });
});

describe('close-tab', () => {
  /**
   * @param {number | undefined} foreground
   */
  function closeTab(foreground) {
    const repo = flowRepo({ 'ps -o ppid= -p 107': '   55' });
    repo.sessions.push({ pid: 107, cwd: worktreePath(repo.repo, 'chore/7-x'), status: 'idle' });
    const tabs = tabsDir(repo.commonDir, fixture.stateDir);
    writeTab(tabs, { name: '7-x', terminal: 't-7', branch: 'chore/7-x', issue: 7, at: new Date().toISOString() });
    /** @type {string[]} */
    const killed = [];
    const runner = fakeRunner({ foreground: () => foreground, kill: (terminal) => killed.push(terminal) });
    actions['close-tab']?.(['7-x'], deps(repo, { runner }));
    return { killed, tabs: listTabs(tabs), log: repo.log() };
  }

  it('kills the tab when its foreground is the session', () => {
    expect(closeTab(107)).toMatchObject({ killed: ['t-7'], tabs: [] });
  });

  it('kills the tab when its foreground is the parent of the session', () => {
    expect(closeTab(55)).toMatchObject({ killed: ['t-7'], tabs: [] });
  });

  it('leaves the tab when its foreground is another process', () => {
    const { killed, tabs, log } = closeTab(99);
    expect(killed).toEqual([]);
    expect(tabs).toEqual([]);
    expect(log.map((entry) => entry.action)).toEqual(['tab-left']);
  });

  it('leaves a tab whose terminal has no foreground', () => {
    expect(closeTab(undefined)).toMatchObject({ killed: [], tabs: [] });
  });

  it('closes a tab next to records whose name is no single path segment and finds no record under such a name', () => {
    const repo = flowRepo({ 'ps -o ppid= -p 107': '   55' });
    repo.sessions.push({ pid: 107, cwd: worktreePath(repo.repo, 'chore/7-x'), status: 'idle' });
    const tabs = tabsDir(repo.commonDir, fixture.stateDir);
    const at = new Date().toISOString();
    writeTab(tabs, { name: '7-x', terminal: 't-7', branch: 'chore/7-x', issue: 7, at });
    const outside = join(repo.commonDir, fixture.stateDir, 'x.json');
    writeFileSync(outside, 'kept');
    writeFileSync(join(tabs, 'other.json'), JSON.stringify({ name: '/../x', terminal: 't-9', at }));
    writeFileSync(join(tabs, 'empty.json'), 'null');
    /** @type {string[]} */
    const killed = [];
    const runner = fakeRunner({ foreground: () => 107, kill: (terminal) => killed.push(terminal) });
    expect(() => actions['close-tab']?.(['/../x'], deps(repo, { runner }))).toThrow('tab /../x has no record');
    actions['close-tab']?.(['7-x'], deps(repo, { runner }));
    expect(killed).toEqual(['t-7']);
    expect(readFileSync(outside, 'utf8')).toBe('kept');
    expect(readdirSync(tabs).sort()).toEqual(['empty.json', 'other.json']);
  });
});

describe('respawn', () => {
  it('stores the terminal of the new tab and opens no second tab inside the grace time', () => {
    const repo = flowRepo();
    repo.hold(7, { terminal: 't-old' });
    const start = vi.fn(() => 't-new');
    const runner = fakeRunner({ start });
    const now = Date.now();
    actions.respawn?.(['7'], deps(repo, { runner, now }));
    expect(repo.slot(7)).toMatchObject({ terminal: 't-new', resumes: 1 });
    actions.respawn?.(['7'], deps(repo, { runner, now: now + minute }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(repo.slot(7)?.resumes).toBe(1);
    expect(repo.log().map((entry) => entry.action)).toEqual(['respawn', 'respawn-skipped']);
  });

  it('a respawn of a slot with a session id resumes it with the model of workerModel', () => {
    const repo = flowRepo();
    repo.hold(7, { terminal: 't-old', sessionId: 's-7' });
    actions.respawn?.(['7'], deps(repo, { config: modelConfig, runner: createPrintRunner(console.log) }));
    expect(lines()).toEqual([
      `cd ${repo.repo} && sh -c 'id="$1"; shift; claude --resume "$id" "$@"; if [ $? -eq 1 ]; then exec claude "$@"; fi' sh s-7 --model m-1 -n 7-x --settings '{"remoteControlAtStartup":false}' '/flow:flow-resume 7'`,
    ]);
  });

  it('a respawn of a slot without a session id starts a fresh session with the model of workerModel', () => {
    const repo = flowRepo();
    repo.hold(7, { terminal: 't-old' });
    actions.respawn?.(['7'], deps(repo, { config: modelConfig, runner: createPrintRunner(console.log) }));
    expect(lines()).toEqual([`cd ${repo.repo} && claude --model m-1 -n 7-x --settings '{"remoteControlAtStartup":false}' '/flow:flow-resume 7'`]);
  });

  it('a respawn of a slot record with an answer field sends no answer in the start prompt', () => {
    const repo = flowRepo();
    const fields = { answer: 'Take A', answerAt: '2026-12-02T11:40:00.000Z' };
    repo.hold(7, { terminal: 't-old', sessionId: 's-7', ...fields });
    const start = vi.fn((/** @type {unknown} */ _options) => 't-new');
    actions.respawn?.(['7'], deps(repo, { runner: fakeRunner({ start }) }));
    expect(start.mock.calls[0]?.[0]).toMatchObject({ resume: 's-7', prompt: '/flow:flow-resume 7' });
  });

  it('a respawn keeps the number', () => {
    const repo = flowRepo();
    repo.hold(7, { terminal: 't-old', number: 2, group: 'parent:5' });
    const start = vi.fn(() => 't-new');
    actions.respawn?.(['7'], deps(repo, { runner: fakeRunner({ start }) }));
    expect(repo.slot(7)).toMatchObject({ terminal: 't-new', number: 2, group: 'parent:5' });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ group: { key: 'parent:5', name: 'parent:5' } }));
  });

  it('counts no resume when the runner fails', () => {
    const repo = flowRepo();
    repo.hold(7, { terminal: 't-old' });
    const runner = fakeRunner({
      start: () => {
        throw new Error('no tab');
      },
    });
    expect(() => actions.respawn?.(['7'], deps(repo, { runner }))).toThrow(RunnerError);
    expect(repo.slot(7)).not.toHaveProperty('resumes');
    expect(repo.slot(7)).not.toHaveProperty('resumedAt');
  });
});

describe('resume-claim', () => {
  /**
   * @param {string} [path]
   * @param {string} [branch]
   */
  function lostClaim(path = mkdtempSync(join(tmpdir(), 'flow-lost-')), branch = 'feat/12-a-b') {
    /** @type {string[]} */
    const cliWrites = [];
    const repo = flowRepo({}, (command) => {
      cliWrites.push(command.join(' '));
      return '';
    });
    repo.table['git worktree list --porcelain'] = [
      `worktree ${repo.repo}`,
      'HEAD 1111111',
      'branch refs/heads/main',
      '',
      `worktree ${path}`,
      'HEAD 2222222',
      `branch refs/heads/${branch}`,
      '',
    ].join('\n');
    /** @type {string[][]} */
    const writes = [];
    const tracker = createGithubTracker(
      {
        read: repo.read,
        write: (command) => {
          writes.push(command);
          return '';
        },
      },
      config.board,
      config.baseRef,
    );
    const start = vi.fn((/** @type {unknown} */ _options) => 't-12');
    const now = Date.now();
    const run = () => actions['resume-claim']?.(['12'], deps(repo, { tracker, runner: fakeRunner({ start }), now }));
    return { ...repo, path, tracker, writes, cliWrites, start, now, run };
  }

  it('asks the stored question again after a release and a resume', () => {
    const lost = lostClaim();
    const { table, path, hold, flow, slot, log, cliWrites, tracker, run } = lost;
    hold(12, { branch: 'feat/12-a-b' });
    const file = join(path, '.plans', '12-question.json');
    mkdirSync(join(path, '.plans'), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ questions: [{ question: 'Which name?', header: 'Name', options: [{ label: 'A', description: 'a' }], multiSelect: false }] }),
    );
    Object.assign(table, issueView(12, 'OPEN', ['asks']));
    actions.ask?.(['12', file], deps(lost, { tracker }));
    const stored = slot(12)?.question;
    expect(stored).toBeDefined();
    expect(flow(['release', '12'])).toBe('released');
    expect(cliWrites.filter((command) => command.includes('--remove-label'))).toEqual([]);
    expect(slot(12)).toBeUndefined();
    run();
    expect(slot(12)).toMatchObject({ resumedClaim: true });
    expect(slot(12)).not.toHaveProperty('question');
    actions.ask?.(['12', file], deps(lost, { tracker }));
    expect(slot(12)?.question).toBe(stored);
    expect(log().filter((entry) => entry.action === 'question' && entry.issue === 12)).toHaveLength(2);
  });

  it('starts the claim with /flow:flow-resume, with no group and no resume id', () => {
    const { repo, start, run } = lostClaim();
    run();
    expect(start.mock.calls).toEqual([[{ name: '12-a-b', folder: repo, prompt: '/flow:flow-resume 12', args: [] }]]);
  });

  it('writes a ready resumed record with no phase and no group, and makes no tracker write', () => {
    const { slot, writes, now, run } = lostClaim();
    run();
    expect(slot(12)).toMatchObject({
      issue: 12,
      branch: 'feat/12-a-b',
      ready: true,
      resumedClaim: true,
      resumedAt: new Date(now).toISOString(),
      terminal: 't-12',
    });
    expect(slot(12)).not.toHaveProperty('phase');
    expect(slot(12)).not.toHaveProperty('group');
    expect(writes).toEqual([]);
  });

  it('removes the question label of a reaped closed issue', () => {
    const { table, hold, writes, run } = lostClaim();
    Object.assign(table, issueView(7, 'CLOSED', ['asks']));
    hold(7);
    run();
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--remove-label', 'asks']]);
  });

  it('keeps the question label of a reaped open issue', () => {
    const { table, hold, writes, run } = lostClaim();
    Object.assign(table, issueView(7, 'OPEN', ['asks']));
    hold(7);
    run();
    expect(writes).toEqual([]);
  });

  it('logs resume-claim with the branch and the terminal', () => {
    const { log, run } = lostClaim();
    expect(run()).toMatch(/ resume-claim #12 feat\/12-a-b t-12$/);
    expect(log()).toMatchObject([{ action: 'resume-claim', issue: 12, reason: 'feat/12-a-b', evidence: 't-12' }]);
  });

  it('prints the resume tab through the CLI', () => {
    const { repo, flow } = lostClaim();
    flow(['resume-claim', '12']);
    expect(lines()).toEqual([`cd ${repo} && claude -n 12-a-b --settings '{"remoteControlAtStartup":false}' '/flow:flow-resume 12'`]);
  });

  it('starts the claim with the model of workerModel', () => {
    const lost = lostClaim();
    const runner = createPrintRunner(console.log);
    actions['resume-claim']?.(['12'], deps(lost, { tracker: lost.tracker, config: modelConfig, runner, now: lost.now }));
    expect(lines()).toEqual([`cd ${lost.repo} && claude --model m-1 -n 12-a-b --settings '{"remoteControlAtStartup":false}' '/flow:flow-resume 12'`]);
  });

  it('prints the resume on a dry run and claims nothing', () => {
    const { flow, slot, log } = lostClaim();
    expect(flow(['resume-claim', '12', '--dry-run'])).toBe('would resume #12 feat/12-a-b');
    expect(slot(12)).toBeUndefined();
    expect(log()).toEqual([]);
  });

  it('refuses an issue without a worktree', () => {
    const { slot, start, run } = lostClaim(undefined, 'feat/13-a-b');
    expect(run).toThrow('issue 12 has no worktree');
    expect(start).not.toHaveBeenCalled();
    expect(slot(12)).toBeUndefined();
  });

  it('refuses a worktree whose folder is missing', () => {
    const missing = join(tmpdir(), 'flow-lost-gone');
    const { slot, start, run } = lostClaim(missing);
    expect(run).toThrow(`worktree ${missing} of issue 12 is missing`);
    expect(start).not.toHaveBeenCalled();
    expect(slot(12)).toBeUndefined();
  });

  it('refuses an issue that holds a slot record', () => {
    const { hold, slot, start, run } = lostClaim();
    hold(12, { branch: 'feat/12-a-b', ready: false });
    expect(run).toThrow('issue 12 holds a slot record');
    expect(start).not.toHaveBeenCalled();
    expect(slot(12)).not.toHaveProperty('resumedClaim');
  });

  it('refuses a worktree with a live session', () => {
    const { path, sessions, slot, start, run } = lostClaim();
    sessions.push({ pid: 107, cwd: join(path, 'app'), status: 'idle' });
    expect(run).toThrow(`issue 12 has a live session in ${path}`);
    expect(start).not.toHaveBeenCalled();
    expect(slot(12)).toBeUndefined();
  });

  it('refuses under STOP', () => {
    const { stopFile, slot, start, run } = lostClaim();
    writeStop(stopFile);
    expect(run).toThrow('stopped since');
    expect(start).not.toHaveBeenCalled();
    expect(slot(12)).toBeUndefined();
  });

  it('refuses under a pause, also on a dry run', () => {
    const { commonDir, flow, slot, start, run } = lostClaim();
    const pause = writePause(pausePath(commonDir, fixture.stateDir), 'main red');
    expect(run).toThrow(`paused since ${pause.at}: main red`);
    expect(() => flow(['resume-claim', '12', '--dry-run'])).toThrow(`paused since ${pause.at}: main red`);
    expect(start).not.toHaveBeenCalled();
    expect(slot(12)).toBeUndefined();
  });

  it('leaves no slot record and no tab record when the runner fails', () => {
    const repo = lostClaim();
    const runner = fakeRunner({
      start: () => {
        throw new Error('no tab');
      },
    });
    const run = () => actions['resume-claim']?.(['12'], deps(repo, { tracker: repo.tracker, runner }));
    expect(run).toThrow(RunnerError);
    expect(run).toThrow('no tab');
    expect(repo.slot(12)).toBeUndefined();
    expect(listTabs(tabsDir(repo.commonDir, fixture.stateDir))).toEqual([]);
    expect(repo.log()).toEqual([]);
    expect(repo.writes).toEqual([]);
  });

  describe('of a wait record', () => {
    /** @type {import('./flow.mjs').WaitRecord} */
    const wait = {
      issue: 12,
      number: 3,
      group: 'parent:5',
      branch: 'feat/12-a-b',
      claimedAt: '2026-12-02T09:00:00.000Z',
      ready: true,
      pid: 1,
      sessionId: 's-12',
      phase: 'implemented',
      passed: ['plan', 'implement'],
      head: 'abc1234',
      phaseAt: '2026-12-02T10:00:00.000Z',
      turns: 2,
      queued: true,
      terminal: 't-old',
      resumes: 1,
      nudges: 1,
      question: '{"questions":[]}',
      questionAt: '2026-12-02T11:00:00.000Z',
      questionAskedAt: '2026-12-02T11:01:00.000Z',
      releasedAt: '2026-12-02T11:30:00.000Z',
    };
    const answered = { ...wait, answer: 'Take A', answerAt: '2026-12-02T11:40:00.000Z' };

    it('refuses an unanswered wait record and keeps it', () => {
      const { dir, home, slot, start, run } = lostClaim();
      writeWait(dir, home, wait);
      expect(run).toThrow('issue 12 waits for the owner answer');
      expect(start).not.toHaveBeenCalled();
      expect(slot(12)).toBeUndefined();
      expect(findWait(home, 12)).toEqual(wait);
    });

    it('resumes the recorded session with the answer in the start prompt', () => {
      const { repo, dir, home, start, run } = lostClaim();
      writeWait(dir, home, answered);
      run();
      expect(start.mock.calls).toEqual([
        [{ name: '12-a-b', folder: repo, prompt: '/flow:flow-resume 12 Owner answer to the stored question: Take A', args: [], resume: 's-12' }],
      ]);
    });

    it('writes a ready slot record with the restored fields and no group, and removes the wait record', () => {
      const { dir, home, slot, log, writes, run } = lostClaim();
      writeWait(dir, home, answered);
      run();
      expect(slot(12)).toMatchObject({
        issue: 12,
        branch: 'feat/12-a-b',
        ready: true,
        sessionId: 's-12',
        phase: 'implemented',
        passed: ['plan', 'implement'],
        head: 'abc1234',
        phaseAt: '2026-12-02T10:00:00.000Z',
        turns: 2,
        queued: true,
        terminal: 't-12',
      });
      for (const key of [
        'group',
        'resumedClaim',
        'question',
        'questionAt',
        'questionAskedAt',
        'releasedAt',
        'resumes',
        'nudges',
        'answer',
        'answerAt',
      ])
        expect(slot(12)).not.toHaveProperty(key);
      expect(slot(12)?.number).not.toBe(3);
      expect(findWait(home, 12)).toBeUndefined();
      expect(log()).toMatchObject([{ action: 'resume-claim', issue: 12, reason: 'feat/12-a-b', evidence: 't-12' }]);
      expect(writes).toEqual([]);
    });

    it('restores the resumedClaim mark of the wait record', () => {
      const { dir, home, slot, run } = lostClaim();
      writeWait(dir, home, { ...answered, resumedClaim: true });
      run();
      expect(slot(12)).toMatchObject({ resumedClaim: true });
    });

    it('refuses a live session of the recorded session id', () => {
      const { dir, home, sessions, slot, start, run } = lostClaim();
      writeWait(dir, home, answered);
      sessions.push({ pid: 107, cwd: '/elsewhere', sessionId: 's-12', status: 'idle' });
      expect(run).toThrow('issue 12 has a live session in');
      expect(start).not.toHaveBeenCalled();
      expect(slot(12)).toBeUndefined();
    });

    it('leaves no slot record and keeps the wait record with its answer when the runner fails', () => {
      const repo = lostClaim();
      writeWait(repo.dir, repo.home, answered);
      const runner = fakeRunner({
        start: () => {
          throw new Error('no tab');
        },
      });
      const run = () => actions['resume-claim']?.(['12'], deps(repo, { tracker: repo.tracker, runner }));
      expect(run).toThrow(RunnerError);
      expect(run).toThrow('no tab');
      expect(repo.slot(12)).toBeUndefined();
      expect(findWait(repo.home, 12)).toEqual(answered);
      expect(repo.log()).toEqual([]);
    });

    it('prints the question of a second ask and no answer in flow next after a resume with an answer', () => {
      const lost = lostClaim();
      const { table, dir, home, flow, tracker, run } = lost;
      writeWait(dir, home, answered);
      run();
      const input = { questions: [{ question: 'Which colour?', header: 'Colour', options: [{ label: 'B', description: 'b' }], multiSelect: false }] };
      const file = join(mkdtempSync(join(tmpdir(), 'flow-ask-')), 'question.json');
      writeFileSync(file, JSON.stringify(input));
      actions.ask?.(['12', file], deps(lost, { tracker }));
      table['gh pr list -R o/r --head feat/12-a-b --state all --json state,isCrossRepository --limit 100'] = '[]';
      const printedLines = flow(['next', '12']).split('\n');
      expect(printedLines).toContain(`question ${JSON.stringify(input)}`);
      expect(printedLines.some((line) => line.startsWith('answer '))).toBe(false);
    });

    it('starts a plain resumed claim for an answered wait record under the git common dir and leaves that file', () => {
      const { repo, stateRoot, slot, start, run } = lostClaim();
      const old = join(stateRoot, 'waits', '12.json');
      mkdirSync(join(stateRoot, 'waits'));
      writeFileSync(old, JSON.stringify(answered));
      run();
      expect(start.mock.calls).toEqual([[{ name: '12-a-b', folder: repo, prompt: '/flow:flow-resume 12', args: [] }]]);
      expect(slot(12)).toMatchObject({ resumedClaim: true });
      expect(slot(12)).not.toHaveProperty('answer');
      expect(JSON.parse(readFileSync(old, 'utf8'))).toEqual(answered);
    });
  });
});

describe('ask of a resumed claim', () => {
  const input = { questions: [{ question: 'Which one?', header: 'Pick', options: [{ label: 'A', description: 'a' }], multiSelect: false }] };
  const deferred = 'deferred #7: #5 stores the owner question of a resumed claim. The slot record is gone. End the turn.';

  function asked(dryRun = false) {
    const repo = flowRepo();
    const file = join(mkdtempSync(join(tmpdir(), 'flow-ask-')), 'question.json');
    writeFileSync(file, JSON.stringify(input));
    /** @type {string[][]} */
    const writes = [];
    const tracker = createGithubTracker(
      {
        read: repo.read,
        write: (command) => {
          writes.push(command);
          return '';
        },
      },
      config.board,
      config.baseRef,
    );
    const run = () => actions.ask?.(['7', file], deps(repo, { tracker, dryRun }));
    return { ...repo, writes, run };
  }

  it('defers while another resumed claim stores a question', () => {
    const { hold, slot, writes, log, run } = asked();
    hold(5, { resumedClaim: true, question: '{}' });
    hold(7, { resumedClaim: true });
    expect(run()?.split('\n')[0]).toBe(deferred);
    expect(slot(7)).toBeUndefined();
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '7', '--add-label', 'asks']]);
    expect(log()).toMatchObject([{ action: 'ask-deferred', issue: 7, evidence: '#5' }]);
  });

  it('defers a later question of a resumed record with a phase and removes the slot record', () => {
    const { hold, slot, writes, log, run } = asked();
    hold(5, { resumedClaim: true, question: '{}' });
    hold(7, { resumedClaim: true, phase: 'implemented' });
    expect(run()?.split('\n')[0]).toBe(deferred);
    expect(slot(7)).toBeUndefined();
    expect(log().map((entry) => entry.action)).toEqual(['ask-deferred']);
    expect(writes).toHaveLength(1);
  });

  it('prints the deferral on a dry run and keeps the slot record', () => {
    const { hold, slot, log, run } = asked(true);
    hold(5, { resumedClaim: true, question: '{}' });
    hold(7, { resumedClaim: true });
    expect(run()?.split('\n')[0]).toBe('deferred #7: #5 stores the owner question of a resumed claim');
    expect(slot(7)).toBeDefined();
    expect(log()).toEqual([]);
  });

  it('defers beside a resumed claim wait record without an answer and stores beside an answered one or one under the git common dir', () => {
    const record = {
      issue: 5,
      branch: 'chore/5-x',
      claimedAt: '2026-12-02T10:00:00.000Z',
      ready: true,
      pid: 1,
      resumedClaim: true,
      question: '{}',
      questionAt: '2026-12-02T11:00:00.000Z',
      releasedAt: '2026-12-02T11:30:00.000Z',
    };
    const waiting = asked();
    writeWait(waiting.dir, waiting.home, record);
    waiting.hold(7, { resumedClaim: true });
    expect(waiting.run()?.split('\n')[0]).toBe(deferred);
    expect(waiting.slot(7)).toBeUndefined();
    const answered = asked();
    writeWait(answered.dir, answered.home, { ...record, answer: 'Take A', answerAt: '2026-12-02T11:40:00.000Z' });
    answered.hold(7, { resumedClaim: true });
    answered.run();
    expect(answered.slot(7)?.question).toBe(JSON.stringify(input));
    const old = asked();
    mkdirSync(join(old.stateRoot, 'waits'));
    writeFileSync(join(old.stateRoot, 'waits', '5.json'), JSON.stringify(record));
    old.hold(7, { resumedClaim: true });
    old.run();
    expect(old.slot(7)?.question).toBe(JSON.stringify(input));
  });

  it('stores the question when no other resumed claim stores one', () => {
    const { hold, slot, log, run } = asked();
    hold(5, { resumedClaim: true });
    hold(7, { resumedClaim: true });
    run();
    expect(slot(7)?.question).toBe(JSON.stringify(input));
    expect(log()).toMatchObject([{ action: 'question', issue: 7 }]);
  });

  it('stores the question of an ordinary record while a resumed claim stores one', () => {
    const { hold, slot, log, run } = asked();
    hold(5, { resumedClaim: true, question: '{}' });
    hold(7);
    run();
    expect(slot(7)?.question).toBe(JSON.stringify(input));
    expect(log()).toMatchObject([{ action: 'question', issue: 7 }]);
  });
});

describe('close-parent', () => {
  it('closes the parent issue with a comment', () => {
    const repo = flowRepo();
    /** @type {string[][]} */
    const writes = [];
    const tracker = createGithubTracker(
      {
        read: repo.read,
        write: (command) => {
          writes.push(command);
          return '';
        },
      },
      config.board,
      config.baseRef,
    );
    actions['close-parent']?.(['4'], deps(repo, { tracker }));
    expect(writes).toEqual([['gh', 'issue', 'close', '-R', 'o/r', '4', '--comment', 'All sub-issues are closed.']]);
    expect(repo.log().map((entry) => [entry.action, entry.issue])).toEqual([['close-parent', 4]]);
  });

  it('prints the close command on a dry run', () => {
    const { flow, log } = flowRepo();
    expect(flow(['close-parent', '4', '--dry-run']).split('\n')[0]).toBe('would run: gh issue close -R o/r 4 --comment All sub-issues are closed.');
    expect(log()).toEqual([]);
  });
});

describe('open-milestone', () => {
  it('opens the milestone tab and records its full title', () => {
    const { repo, commonDir, flow } = flowRepo();
    flow(['open-milestone', '3', 'Stage', '3:', 'Lessons']);
    expect(lines()).toEqual([`cd ${repo} && claude -n close-3 --remote-control close-3 'make milestone 3'`]);
    expect(listTabs(tabsDir(commonDir, fixture.stateDir))).toMatchObject([{ name: 'close-3', milestone: 'Stage 3: Lessons' }]);
  });

  it('open-milestone refuses while paused', () => {
    const { commonDir, flow } = flowRepo();
    const pause = writePause(pausePath(commonDir, fixture.stateDir), 'main red');
    expect(() => flow(['open-milestone', '3', 'Stage', 'three'])).toThrow(`paused since ${pause.at}: main red`);
    expect(lines()).toEqual([]);
    expect(listTabs(tabsDir(commonDir, fixture.stateDir))).toEqual([]);
  });

  it('writes no tab record when the runner fails', () => {
    const repo = flowRepo();
    const runner = fakeRunner({
      start: () => {
        throw new Error('no tab');
      },
    });
    expect(() => actions['open-milestone']?.(['3', 'Stage'], deps(repo, { runner }))).toThrow(RunnerError);
    expect(listTabs(tabsDir(repo.commonDir, fixture.stateDir))).toEqual([]);
  });
});

describe('plan', () => {
  const planConfig = parseConfig(JSON.stringify({ ...fixture, labels: { ...fixture.labels, planning: 'plan-label' } }), 'fixture.json');
  const openIssuesRead = 'gh issue list -R o/r --state open --limit 500 --json number,title,labels,milestone';
  const labelsRead = 'gh label list -R o/r --limit 1000 --json name';

  /**
   * @param {{ title: string, labels?: string[], milestone?: string }[]} issues
   */
  const openIssues = (issues) =>
    JSON.stringify(
      issues.map(({ title, labels = [], milestone }, index) => ({
        number: 40 + index,
        title,
        labels: labels.map((name) => ({ name })),
        milestone: milestone ? { title: milestone } : null,
      })),
    );

  /**
   * @param {{ issues?: { title: string, labels?: string[], milestone?: string }[], labels?: string[], created?: string }} [options]
   */
  function planRepo({ issues = [], labels = ['plan-label'], created = 'https://example.test/o/r/issues/77\n' } = {}) {
    const repo = flowRepo({ [openIssuesRead]: openIssues(issues), [labelsRead]: JSON.stringify(labels.map((name) => ({ name }))) });
    /** @type {string[][]} */
    const writes = [];
    const tracker = createGithubTracker(
      {
        read: repo.read,
        write: (command) => {
          writes.push(command);
          return command[1] === 'issue' ? created : '';
        },
      },
      config.board,
      config.baseRef,
    );
    return { ...repo, writes, tracker };
  }

  const body = [
    '## Context',
    'The spec of the milestone Stage 3: Lessons needs a draft. The planning session drafts it and asks the owner for the approval.',
    '',
    '## Done when',
    '- [ ] The owner approves the draft.',
    '- [ ] The approved draft lands.',
  ].join('\n');

  it('creates one planning issue in the milestone with the label', () => {
    const repo = planRepo();
    const line = actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }));
    expect(repo.writes).toEqual([
      [
        'gh',
        'issue',
        'create',
        '-R',
        'o/r',
        '--title',
        'Draft the spec of Stage 3: Lessons',
        '--body',
        body,
        '--milestone',
        'Stage 3: Lessons',
        '--label',
        'plan-label',
      ],
    ]);
    expect(line).toMatch(/ plan #77 spec Stage 3: Lessons$/);
    expect(repo.log().map((entry) => [entry.action, entry.issue, entry.reason, entry.evidence])).toEqual([['plan', 77, 'spec', 'Stage 3: Lessons']]);
  });

  it('creates nothing when the planning issue is already open', () => {
    const repo = planRepo({
      issues: [{ title: 'Other' }, { title: 'Draft the issues of Stage 3: Lessons', labels: ['plan-label'], milestone: 'Stage 3: Lessons' }],
    });
    const line = actions.plan?.(['issues', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }));
    expect(repo.writes).toEqual([]);
    expect(line).toMatch(/ plan #41 exists Draft the issues of Stage 3: Lessons$/);
    expect(repo.log().map((entry) => [entry.action, entry.issue, entry.reason])).toEqual([['plan', 41, 'exists']]);
  });

  it('skips a same-title decoy before the planning issue', () => {
    const title = 'Draft the issues of Stage 3: Lessons';
    const repo = planRepo({ issues: [{ title }, { title, labels: ['plan-label'], milestone: 'Stage 3: Lessons' }] });
    const line = actions.plan?.(['issues', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }));
    expect(repo.writes).toEqual([]);
    expect(line).toMatch(/ plan #41 exists /);
  });

  it.each([
    ['no label', { labels: [], milestone: 'Stage 3: Lessons' }],
    ['another milestone', { labels: ['plan-label'], milestone: 'Stage 4: Other' }],
    ['no milestone', { labels: ['plan-label'] }],
  ])('creates the planning issue beside a same-title decoy with %s', (_name, decoy) => {
    const repo = planRepo({ issues: [{ title: 'Draft the spec of Stage 3: Lessons', ...decoy }] });
    const line = actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }));
    expect(repo.writes.map((command) => command.slice(0, 3))).toEqual([['gh', 'issue', 'create']]);
    expect(line).toMatch(/ plan #77 spec Stage 3: Lessons$/);
  });

  it('creates a missing label first', () => {
    const repo = planRepo({ labels: ['other'] });
    actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }));
    expect(repo.writes.map((command) => command.slice(0, 3))).toEqual([
      ['gh', 'label', 'create'],
      ['gh', 'issue', 'create'],
    ]);
    expect(repo.writes[0]).toEqual(['gh', 'label', 'create', '-R', 'o/r', 'plan-label', '--description', keyDescription('labels.planning')]);
  });

  it('skips the issue create and the log on a dry run', () => {
    const repo = planRepo({ labels: [], created: '' });
    const line = actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker, dryRun: true }));
    expect(line).toMatch(/^would log: .* plan - spec Stage 3: Lessons$/);
    expect(repo.writes).toEqual([['gh', 'label', 'create', '-R', 'o/r', 'plan-label', '--description', keyDescription('labels.planning')]]);
    expect(repo.log()).toEqual([]);
  });

  it('refuses without the planning label key', () => {
    const repo = planRepo();
    expect(() => actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { tracker: repo.tracker }))).toThrow('labels.planning is not set');
    expect(repo.writes).toEqual([]);
    expect(repo.log()).toEqual([]);
  });

  it('refuses under STOP', () => {
    const repo = planRepo();
    writeStop(repo.stopFile);
    expect(() => actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }))).toThrow(
      'stopped since',
    );
    expect(repo.writes).toEqual([]);
    expect(repo.log()).toEqual([]);
  });

  it('refuses while paused', () => {
    const repo = planRepo();
    const pause = writePause(pausePath(repo.commonDir, fixture.stateDir), 'main red');
    expect(() => actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker }))).toThrow(
      `paused since ${pause.at}: main red`,
    );
    expect(repo.writes).toEqual([]);
    expect(repo.log()).toEqual([]);
  });

  it('refuses a missing milestone title', () => {
    const repo = planRepo();
    expect(() => actions.plan?.(['spec'], deps(repo, { config: planConfig, tracker: repo.tracker }))).toThrow('usage');
  });

  it('lets a later start claim a slot for the planning issue', () => {
    const repo = planRepo();
    const line = actions.plan?.(['spec', 'Stage', '3:', 'Lessons'], deps(repo, { config: planConfig, tracker: repo.tracker })) ?? '';
    const issue = /plan #(\d+) /.exec(line)?.[1] ?? '';
    const start = vi.fn();
    actions.start?.([issue, `chore/${issue}-plan`], deps(repo, { config: planConfig, runner: fakeRunner({ start }) }));
    expect(repo.slot(77)).toMatchObject({ branch: 'chore/77-plan', reserved: true });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'make start 77' }));
  });
});

describe('orchestrate', () => {
  it('resumes the orphans and opens no orchestrator tab while a session named flow-orchestrator runs', () => {
    const { repo, sessions, stopFile, flow, log } = flowRepo();
    sessions.push({ pid: 9, cwd: repo, name: 'flow-orchestrator', status: 'idle' });
    writeStop(stopFile);
    expect(flow(['orchestrate']).split('\n').at(-1)).toBe('resumed, tabs opened: 0');
    expect(existsSync(stopFile)).toBe(false);
    expect(lines()).toEqual([loopLine(repo)]);
    expect(log().map((entry) => [entry.action, entry.reason])).toEqual([
      ['loop-tab', 'opened'],
      ['resume', 'tabs opened: 0'],
    ]);
  });

  it('opens no loop tab while the pid of loop.json runs, also with a running flow-orchestrator', () => {
    const { repo, sessions, stateRoot, flow, log } = flowRepo();
    sessions.push({ pid: 9, cwd: repo, name: 'flow-orchestrator', status: 'idle' });
    mkdirSync(stateRoot, { recursive: true });
    writeFileSync(join(stateRoot, 'loop.json'), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    flow(['orchestrate']);
    expect(lines()).toEqual([]);
    expect(log().map((entry) => [entry.action, entry.reason])).toEqual([
      ['loop-tab', 'already runs'],
      ['resume', 'tabs opened: 0'],
    ]);
  });

  it('is refused and keeps STOP when the own session is not listed', () => {
    const { stopFile, flow } = flowRepo();
    writeStop(stopFile);
    expect(() => flow(['orchestrate'], { CLAUDE_CODE_SESSION_ID: 'other' })).toThrow('session state unknown: run outside the sandbox');
    expect(existsSync(stopFile)).toBe(true);
    expect(lines()).toEqual([]);
  });

  it('removes STOP and opens the orchestrator tab and the owner tab', () => {
    const { repo, commonDir, stopFile, flow, log } = flowRepo();
    writeStop(stopFile);
    flow(['orchestrate']);
    expect(existsSync(stopFile)).toBe(false);
    expect(lines()).toEqual([
      loopLine(repo),
      `cd ${repo} && claude --autocompact 150000 -n flow-orchestrator --remote-control flow-orchestrator /flow:flow-orchestrate`,
      ownerLine(repo),
    ]);
    expect(log().map((entry) => [entry.action, entry.reason])).toEqual([
      ['loop-tab', 'opened'],
      ['orchestrate', expect.stringMatching(/^STOP at .+ removed$/)],
      ['owner-tab', 'opened'],
    ]);
    expect(listTabs(tabsDir(commonDir, fixture.stateDir))).toEqual([]);
  });

  it('starts the loop tab before the channel session, then the owner tab, with the flow argv of each', () => {
    const repo = flowRepo();
    const start = vi.fn();
    actions.orchestrate?.([], deps(repo, { runner: fakeRunner({ start }) }));
    expect(start.mock.calls.map(([worker]) => worker.name)).toEqual(['loop', 'flow-orchestrator', 'owner']);
    expect(start).toHaveBeenNthCalledWith(1, { name: 'loop', folder: repo.repo, argv: [process.execPath, flowPath, 'loop'] });
    expect(start).toHaveBeenLastCalledWith({ name: 'owner', folder: repo.repo, argv: [process.execPath, flowPath, 'owner'] });
  });

  it('stores the terminal of the channel session in orchestrator.json', () => {
    const repo = flowRepo();
    const start = (/** @type {Parameters<import('./adapters/index.mjs').Runner['start']>[0]} */ worker) => ('argv' in worker ? 't-9' : 't-1');
    actions.orchestrate?.([], deps(repo, { runner: fakeRunner({ start }), now: Date.parse('2026-12-21T12:00:00+01:00') }));
    expect(JSON.parse(readFileSync(join(repo.stateRoot, 'orchestrator.json'), 'utf8'))).toEqual({ terminal: 't-1', at: '2026-12-21T11:00:00.000Z' });
  });

  it('stores no orchestrator.json when the runner gives no terminal or in a dry run', () => {
    const quiet = flowRepo();
    actions.orchestrate?.([], deps(quiet, {}));
    expect(existsSync(join(quiet.stateRoot, 'orchestrator.json'))).toBe(false);
    const dry = flowRepo();
    actions.orchestrate?.([], deps(dry, { runner: fakeRunner({ start: () => 't-1' }), dryRun: true }));
    expect(existsSync(join(dry.stateRoot, 'orchestrator.json'))).toBe(false);
  });

  it('stores the terminal of the own session in orchestrator.json when the own session is flow-orchestrator', () => {
    const repo = flowRepo();
    repo.sessions.push({ pid: 9, cwd: repo.repo, sessionId: 'own', name: 'flow-orchestrator', status: 'idle' });
    const output = actions.orchestrate?.([], deps(repo, { runner: fakeRunner({ self: () => 't-5' }), now: Date.parse('2026-12-21T12:00:00+01:00') }));
    expect(JSON.parse(readFileSync(join(repo.stateRoot, 'orchestrator.json'), 'utf8'))).toEqual({ terminal: 't-5', at: '2026-12-21T11:00:00.000Z' });
    expect(output).not.toContain('channel has no terminal');
  });

  it('prints that the channel has no terminal when orchestrator.json stays missing', () => {
    const noSelf = flowRepo();
    noSelf.sessions.push({ pid: 9, cwd: noSelf.repo, sessionId: 'own', name: 'flow-orchestrator', status: 'idle' });
    expect(actions.orchestrate?.([], deps(noSelf, {}))).toContain('channel has no terminal: run flow orchestrate in the flow-orchestrator tab');
    expect(existsSync(join(noSelf.stateRoot, 'orchestrator.json'))).toBe(false);
    const other = flowRepo();
    other.sessions.push({ pid: 9, cwd: other.repo, sessionId: 'channel', name: 'flow-orchestrator', status: 'idle' });
    const output = actions.orchestrate?.([], deps(other, { runner: fakeRunner({ self: () => 't-5' }) }));
    expect(output).toContain('channel has no terminal: run flow orchestrate in the flow-orchestrator tab');
    expect(existsSync(join(other.stateRoot, 'orchestrator.json'))).toBe(false);
  });

  it('opens the loop tab when the pid of loop.json is dead', () => {
    const { stateRoot, flow, log } = flowRepo();
    mkdirSync(stateRoot, { recursive: true });
    writeFileSync(join(stateRoot, 'loop.json'), JSON.stringify({ pid: deadPid(), at: new Date().toISOString() }));
    flow(['orchestrate']);
    expect(log().map((entry) => `${entry.action} ${entry.reason}`)).toContain('loop-tab opened');
  });

  it('logs a failed loop tab start and still opens the channel session and the owner tab', () => {
    const repo = flowRepo();
    const start = (/** @type {Parameters<import('./adapters/index.mjs').Runner['start']>[0]} */ worker) => {
      if ('argv' in worker && worker.argv.includes('loop')) throw new Error('no loop tab');
      return 't-1';
    };
    actions.orchestrate?.([], deps(repo, { runner: fakeRunner({ start }) }));
    expect(repo.log().map((entry) => [entry.action, entry.reason, entry.evidence])).toEqual([
      ['loop-tab', 'failed no loop tab', '-'],
      ['orchestrate', 'no STOP', 't-1'],
      ['owner-tab', 'opened', 't-1'],
    ]);
  });

  it('opens no owner tab while the pid of owner-watch.json runs', () => {
    const { repo, stateRoot, flow, log } = flowRepo();
    mkdirSync(stateRoot, { recursive: true });
    writeFileSync(join(stateRoot, 'owner-watch.json'), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    flow(['orchestrate']);
    expect(lines()).not.toContain(ownerLine(repo));
    expect(log().map((entry) => [entry.action, entry.reason])).toEqual([
      ['loop-tab', 'opened'],
      ['orchestrate', 'no STOP'],
      ['owner-tab', 'already runs'],
    ]);
  });

  it('opens the owner tab when the pid of owner-watch.json is dead', () => {
    const { repo, stateRoot, flow, log } = flowRepo();
    mkdirSync(stateRoot, { recursive: true });
    writeFileSync(join(stateRoot, 'owner-watch.json'), JSON.stringify({ pid: deadPid(), at: new Date().toISOString() }));
    flow(['orchestrate']);
    expect(lines()).toContain(ownerLine(repo));
    expect(log().map((entry) => [entry.action, entry.reason])).toEqual([
      ['loop-tab', 'opened'],
      ['orchestrate', 'no STOP'],
      ['owner-tab', 'opened'],
    ]);
  });

  it('logs a failed owner tab start and keeps the orchestrate entry', () => {
    const repo = flowRepo();
    const start = (/** @type {Parameters<import('./adapters/index.mjs').Runner['start']>[0]} */ worker) => {
      if ('argv' in worker && worker.argv.includes('owner')) throw new Error('no tab');
      return 't-1';
    };
    actions.orchestrate?.([], deps(repo, { runner: fakeRunner({ start }) }));
    expect(repo.log().map((entry) => [entry.action, entry.reason, entry.evidence])).toEqual([
      ['loop-tab', 'opened', 't-1'],
      ['orchestrate', 'no STOP', 't-1'],
      ['owner-tab', 'failed no tab', '-'],
    ]);
  });

  it('prints the three start lines in a dry run and writes no log', () => {
    const { repo, flow, log } = flowRepo();
    const output = flow(['orchestrate', '--dry-run']).split('\n');
    expect(output).toContain(`would run: ${loopLine(repo)}`);
    expect(output).toContain(
      `would run: cd ${repo} && claude --autocompact 150000 -n flow-orchestrator --remote-control flow-orchestrator /flow:flow-orchestrate`,
    );
    expect(output).toContain(`would run: ${ownerLine(repo)}`);
    expect(log()).toEqual([]);
  });

  it('orchestrate starts with the autocompact window', () => {
    const { flow } = flowRepo();
    expect(flow(['orchestrate', '--dry-run'])).toContain('--autocompact 150000');
  });

  it('leaves no tab record for the owner tab, so a tick prints no close-tab line', () => {
    const { repo, commonDir, flow } = flowRepo({
      'claude auth status --json': JSON.stringify({}),
      'make order --json': JSON.stringify({ issues: [], closable: [] }),
      'gh issue list -R o/r --state open --limit 500 --json number,title,subIssuesSummary,subIssues': '[]',
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems': '[]',
      'gh api --paginate repos/o/r/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv':
        '',
      'git branch --format=%(refname:short)': '',
      'git branch -r --format=%(refname:short)': '',
    });
    flow(['orchestrate']);
    expect(lines()).toContain(ownerLine(repo));
    expect(listTabs(tabsDir(commonDir, fixture.stateDir))).toEqual([]);
    expect(
      flow(['tick'])
        .split('\n')
        .filter((line) => line.startsWith('close-tab')),
    ).toEqual([]);
  });
});

describe('a tick from no running session', () => {
  it('respawns the orphans and fills the free slots', () => {
    const queue = [9, 10, 11, 12, 13].map((number) => ({ number, title: `Issue ${number}`, labels: [] }));
    const { repo, flow, hold, slot } = flowRepo({
      'claude auth status --json': JSON.stringify({}),
      'make order --json': JSON.stringify({ issues: queue, closable: [] }),
      'gh issue list -R o/r --state open --limit 500 --json number,title,subIssuesSummary,subIssues': '[]',
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems': '[]',
      'git worktree list --porcelain': ['branch refs/heads/chore/3-x', 'branch refs/heads/chore/4-x'].join('\n'),
      [rolesRead]: queue.map(({ number }) => `${number}\tOWNER\tfalse\t1\tUser`).join('\n'),
      'git branch --format=%(refname:short)': '',
      'git branch -r --format=%(refname:short)': '',
    });
    const claimedAt = new Date(Date.now() - 60 * minute).toISOString();
    hold(3, { claimedAt, heartbeat: claimedAt });
    hold(4, { claimedAt, heartbeat: claimedAt });
    const tick = flow(['tick']).split('\n');
    const respawns = tick.filter((line) => line.startsWith('respawn '));
    const candidates = tick.filter((line) => line.startsWith('candidate ')).map((line) => Number(line.split(' ')[1]));
    expect(respawns).toEqual(['respawn 3 orphan', 'respawn 4 orphan']);
    expect(candidates).toEqual([9, 10, 11, 12]);
    for (const line of respawns) flow(['respawn', String(line.split(' ')[1])]);
    for (const number of candidates.slice(0, fixture.slotCap - 2)) flow(['start', String(number), `feat/${number}-c`]);
    expect(lines()).toEqual([
      `cd ${repo} && claude -n 3-x --settings '{"remoteControlAtStartup":false}' '/flow:flow-resume 3'`,
      `cd ${repo} && claude -n 4-x --settings '{"remoteControlAtStartup":false}' '/flow:flow-resume 4'`,
      '# group issue:9 Task',
      `cd ${repo} && claude -n 9-c --settings '{"remoteControlAtStartup":false}' 'make start 9'`,
      '# group issue:10 Task',
      `cd ${repo} && claude -n 10-c --settings '{"remoteControlAtStartup":false}' 'make start 10'`,
    ]);
    expect([3, 4, 9, 10].map((issue) => slot(issue)?.issue)).toEqual([3, 4, 9, 10]);
    expect([slot(3)?.resumes, slot(4)?.resumes]).toEqual([1, 1]);
  });
});

describe('note and log', () => {
  it('writes one log line with the keys of the hook log', () => {
    const { stateRoot, flow, log } = flowRepo();
    flow(['note', 'answer', '7', 'owner said go', 'chat']);
    const hookRoot = mkdtempSync(join(tmpdir(), 'flow-hook-log-'));
    hookAppendLog(hookRoot, { action: 'block', issue: 7, reason: 'r', evidence: 'e' });
    const hookKeys = Object.keys(JSON.parse(readFileSync(join(hookRoot, 'log.jsonl'), 'utf8'))).sort();
    expect(log()).toMatchObject([{ action: 'answer', issue: 7, reason: 'owner said go', evidence: 'chat' }]);
    expect(Object.keys(log()[0]).sort()).toEqual(hookKeys);
    expect(hookKeys).toEqual(['action', 'evidence', 'issue', 'reason', 'time']);
    expect(existsSync(join(stateRoot, 'log.jsonl'))).toBe(true);
  });

  it('writes a note without an issue', () => {
    const { flow, log } = flowRepo();
    flow(['note', 'push', '-', 'queue empty']);
    expect(log()).toMatchObject([{ action: 'push', issue: null, reason: 'queue empty' }]);
  });

  it('writes one log line per triple', () => {
    const { flow, log } = flowRepo();
    const output = flow(['note', 'skip', '7', 'blocked', 'PR 3', '-', 'queue empty', 'none']);
    expect(log()).toMatchObject([
      { action: 'skip', issue: 7, reason: 'blocked', evidence: 'PR 3' },
      { action: 'skip', issue: null, reason: 'queue empty', evidence: 'none' },
    ]);
    expect(output.split('\n')).toHaveLength(2);
  });

  it('refuses a broken triple', () => {
    const { flow, log } = flowRepo();
    expect(() => flow(['note', 'skip', '7', 'blocked', 'PR 3', '8'])).toThrow('usage');
    expect(() => flow(['note', 'skip', '7', 'blocked', 'PR 3', '8', 'late'])).toThrow('usage');
    expect(log()).toEqual([]);
  });

  it('refuses a bad issue in a later triple before writing any', () => {
    const { flow, log } = flowRepo();
    expect(() => flow(['note', 'skip', '7', 'a', 'b', 'x', 'c', 'd'])).toThrow('usage');
    expect(log()).toEqual([]);
  });
});
