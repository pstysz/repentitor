import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendLog as hookAppendLog } from '../../.claude/skills/flow/hooks/slot.mjs';
import { actions } from './actions.mjs';
import { createGithubTracker } from './adapters/github.mjs';
import { parseConfig } from './config.mjs';
import { cli, listSlots, listTabs, pausePath, slotsDir, stopPath, tabsDir, worktreePath, writePause, writeStop, writeTab } from './flow.mjs';

/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>} SessionList */

const fixture = {
  slotCap: 4,
  stateDir: 'state',
  cost: { timeZone: 'Europe/Berlin' },
  labels: { waiting: 'paused', needsOwner: 'asks', priority: 'urgent' },
  board: { statusField: 'Phase', inProgress: 'Doing' },
  baseRef: 'upstream/trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  startCommand: 'make start',
  checkWorkflow: 'Build',
  gateCommand: 'make gate',
};
const config = parseConfig(JSON.stringify(fixture), 'fixture.json');
const minute = 60 * 1000;

function deadPid() {
  return spawnSync(process.execPath, ['-e', '']).pid;
}

/**
 * @param {Record<string, string | (() => string)>} [answers]
 */
function flowRepo(answers = {}) {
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
    'git worktree list --porcelain': '',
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
  const flow = (/** @type {string[]} */ args, /** @type {Record<string, string>} */ env = { CLAUDE_CODE_SESSION_ID: 'own' }) =>
    cli([...args, '--root', repo, '--config', configPath], env, read);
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
  return { repo, commonDir, dir, stateRoot, sessions, table, reads, read, flow, hold, slot, log, stopFile: stopPath(commonDir, fixture.stateDir) };
}

/**
 * @param {string} key
 * @returns {string | undefined}
 */
function fallback(key) {
  if (/^gh issue view \d+ --json state --jq \.state$/.test(key)) return 'OPEN';
  if (/^gh issue view \d+ --json state,assignees,labels,url,projectItems$/.test(key)) {
    return JSON.stringify({ state: 'OPEN', assignees: [], labels: [], url: '', projectItems: [] });
  }
  return undefined;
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
    env: { CLAUDE_CODE_SESSION_ID: 'own' },
    runner: fakeRunner(),
    tracker: createGithubTracker({ read, write: () => '' }, config.board),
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
  return { start: () => undefined, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, ...fields };
}

describe('start', () => {
  it('opens the start tab and leaves a reserved slot, then refuses a second start', () => {
    const { repo, dir, flow, slot, log } = flowRepo();
    flow(['start', '12', 'feat/12-a-b']);
    expect(lines()).toEqual([`cd ${repo} && claude -n 12-a-b --remote-control 12-a-b 'make start 12'`]);
    expect(slot(12)).toMatchObject({ branch: 'feat/12-a-b', reserved: true, ready: false });
    expect(log().map((entry) => [entry.action, entry.issue])).toEqual([['start', 12]]);
    writeFileSync(join(dir, '12.json'), JSON.stringify({ ...slot(12), pid: deadPid() }));
    expect(() => flow(['start', '12', 'feat/12-a-b'])).toThrow('issue 12');
    expect(lines()).toHaveLength(1);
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
    expect(() => actions.start?.(['12', 'feat/12-a-b'], deps(repo, { runner }))).toThrow('no tab');
    expect(repo.slot(12)).toBeUndefined();
    expect(listTabs(tabsDir(repo.commonDir, fixture.stateDir))).toEqual([]);
  });

  it('stores the terminal of the start tab in the slot', () => {
    const repo = flowRepo();
    actions.start?.(['12', 'feat/12-a-b'], deps(repo, { runner: fakeRunner({ start: () => 't-12' }) }));
    expect(repo.slot(12)?.terminal).toBe('t-12');
  });

  it('prints the start on a dry run and claims nothing', () => {
    const { repo, flow, slot, log } = flowRepo();
    expect(flow(['start', '12', 'feat/12-a-b', '--dry-run'])).toContain(
      `would run: cd ${repo} && claude -n 12-a-b --remote-control 12-a-b 'make start 12'`,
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

  it('sends the resume prompt and counts the nudge', () => {
    const { flow, hold, slot, log } = flowRepo();
    hold(7, { terminal: 't-7' });
    flow(['nudge', '7']);
    expect(lines()).toEqual(["hc send t-7 'Continue issue 7: run /flow:flow-resume 7.'"]);
    expect(slot(7)).toMatchObject({ nudges: 1, nudgedAt: expect.any(String) });
    expect(log().map((entry) => entry.action)).toEqual(['nudge']);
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
    );
    actions['close-parent']?.(['4'], deps(repo, { tracker }));
    expect(writes).toEqual([['gh', 'issue', 'close', '4', '--comment', 'All sub-issues are closed.']]);
    expect(repo.log().map((entry) => [entry.action, entry.issue])).toEqual([['close-parent', 4]]);
  });

  it('prints the close command on a dry run', () => {
    const { flow, log } = flowRepo();
    expect(flow(['close-parent', '4', '--dry-run']).split('\n')[0]).toBe('would run: gh issue close 4 --comment All sub-issues are closed.');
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
});

describe('orchestrate', () => {
  it('is refused while a session named flow-orchestrator runs', () => {
    const { repo, sessions, stopFile, flow } = flowRepo();
    sessions.push({ pid: 9, cwd: repo, name: 'flow-orchestrator', status: 'idle' });
    writeStop(stopFile);
    expect(() => flow(['orchestrate'])).toThrow('orchestrator already runs');
    expect(existsSync(stopFile)).toBe(true);
    expect(lines()).toEqual([]);
  });

  it('is refused and keeps STOP when the own session is not listed', () => {
    const { stopFile, flow } = flowRepo();
    writeStop(stopFile);
    expect(() => flow(['orchestrate'], { CLAUDE_CODE_SESSION_ID: 'other' })).toThrow('session state unknown: run outside the sandbox');
    expect(existsSync(stopFile)).toBe(true);
    expect(lines()).toEqual([]);
  });

  it('removes STOP and opens the orchestrator tab', () => {
    const { repo, stopFile, flow } = flowRepo();
    writeStop(stopFile);
    flow(['orchestrate']);
    expect(existsSync(stopFile)).toBe(false);
    expect(lines()).toEqual([
      `cd ${repo} && claude --autocompact 150000 -n flow-orchestrator --remote-control flow-orchestrator /flow:flow-orchestrate`,
    ]);
  });

  it('orchestrate starts with the autocompact window', () => {
    const { flow } = flowRepo();
    expect(flow(['orchestrate', '--dry-run'])).toContain('--autocompact 150000');
  });
});

describe('a tick from no running session', () => {
  it('respawns the orphans and fills the free slots', () => {
    const queue = [9, 10, 11, 12, 13].map((number) => ({ number, title: `Issue ${number}`, labels: [] }));
    const { repo, flow, hold, slot } = flowRepo({
      'claude auth status --json': JSON.stringify({}),
      'make order --json': JSON.stringify({ issues: queue, closable: [] }),
      'gh issue list --state open --limit 500 --json number,subIssuesSummary': '[]',
      'gh run list --branch trunk --workflow Build --limit 5 --json headSha,status,conclusion': '[]',
      'gh issue list --state open --limit 500 --json number,body,comments,assignees,labels': '[]',
      'git worktree list --porcelain': ['branch refs/heads/chore/3-x', 'branch refs/heads/chore/4-x'].join('\n'),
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
      `cd ${repo} && claude -n 3-x --remote-control 3-x '/flow:flow-resume 3'`,
      `cd ${repo} && claude -n 4-x --remote-control 4-x '/flow:flow-resume 4'`,
      `cd ${repo} && claude -n 9-c --remote-control 9-c 'make start 9'`,
      `cd ${repo} && claude -n 10-c --remote-control 10-c 'make start 10'`,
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

  it('prints the lines of one day in the configured time zone', () => {
    const { stateRoot, flow } = flowRepo();
    mkdirSync(stateRoot, { recursive: true });
    const entries = [
      { time: '2026-12-01T12:00:00.000Z', action: 'start', issue: 9, reason: 'feat/9-c', evidence: '-' },
      { time: '2026-12-01T23:30:00.000Z', action: 'push', issue: null, reason: 'queue', evidence: 'empty' },
      { time: '2026-12-02T12:00:00.000Z', action: 'nudge', issue: 4, reason: 'nudge', evidence: 't-4' },
    ];
    writeFileSync(join(stateRoot, 'log.jsonl'), entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
    expect(flow(['log', '2026-12-02']).split('\n')).toEqual([
      '2026-12-01T23:30:00.000Z push - queue empty',
      '2026-12-02T12:00:00.000Z nudge #4 nudge t-4',
    ]);
    expect(flow(['log', '2026-12-01'])).toBe('2026-12-01T12:00:00.000Z start #9 feat/9-c -');
  });

  it('prints the lines of today by default', () => {
    const { flow } = flowRepo();
    flow(['note', 'answer', '7', 'go']);
    expect(flow(['log'])).toMatch(/ answer #7 go -$/);
  });
});
