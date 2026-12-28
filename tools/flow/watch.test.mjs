import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from './config.mjs';
import { cli, PrintedError, pausePath, slotsDir, tabsDir, writePause } from './flow.mjs';
import { watchEvent, watchFacts, watchLoop } from './watch.mjs';

/** @typedef {import('./watch.mjs').Facts} Facts */
/** @typedef {import('./flow.mjs').Slot} Slot */

const { status: waitingStatus } = { status: 'waiting' };
const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));
const fixture = {
  slotCap: 5,
  stateDir: 'state',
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
  cost: { timeZone: 'Europe/Berlin' },
  ownerQueue: { digestHour: 23 },
};
const config = parseConfig(JSON.stringify(fixture), 'fixture.json');
const minute = 60 * 1000;
const now = Date.parse('2026-12-02T12:00:00+01:00');
const mainRoot = '/repo';
const own = { pid: 2, cwd: mainRoot, sessionId: 'own', status: 'busy' };

/** @param {number} minutes */
function ago(minutes) {
  return new Date(now - minutes * minute).toISOString();
}

/**
 * @param {number} issue
 * @param {Partial<Slot>} [fields]
 * @returns {Slot}
 */
function slot(issue, fields = {}) {
  return { issue, branch: `chore/${issue}-x`, claimedAt: ago(5), ready: true, pid: 1, sessionId: `s${issue}`, heartbeat: ago(1), ...fields };
}

/**
 * @param {number} issue
 * @param {string} status
 */
function session(issue, status) {
  return { pid: 100 + issue, cwd: `${mainRoot}/.claude/worktrees/chore+${issue}-x`, sessionId: `s${issue}`, name: `${issue}-x`, status };
}

/**
 * @param {Partial<Parameters<typeof watchFacts>[0]>} [fields]
 * @returns {Parameters<typeof watchFacts>[0]}
 */
function state(fields = {}) {
  return {
    slots: [],
    tabs: [],
    stop: undefined,
    pause: undefined,
    hold: undefined,
    queued: [],
    notices: {},
    sessions: [own],
    loginExpiresAt: undefined,
    mainRoot,
    ...fields,
  };
}

/**
 * @param {Partial<Facts>} [fields]
 * @returns {Facts}
 */
function facts(fields = {}) {
  return {
    slots: [],
    waiting: [],
    gone: [],
    idleTabs: [],
    stale: [],
    questions: [],
    busy: [],
    stop: false,
    stopDue: false,
    pause: undefined,
    hold: undefined,
    queue: undefined,
    login: false,
    ...fields,
  };
}

describe('watchFacts', () => {
  it('lists the slots and the waiting sessions', () => {
    const found = watchFacts(state({ slots: [slot(3), slot(4)], sessions: [own, session(3, 'busy'), session(4, waitingStatus)] }), config, now);
    expect(found).toEqual(facts({ slots: [3, 4], waiting: [4], busy: [3] }));
  });

  it('lists a slot and a tab record whose session is not listed as gone', () => {
    const found = watchFacts(
      state({
        slots: [slot(3)],
        tabs: [
          { name: 'close-a', at: ago(1) },
          { name: 'close-b', at: ago(1) },
          { name: '5-x', branch: 'chore/5-x', issue: 5, sessionId: 's5', at: ago(1) },
        ],
        sessions: [own, { pid: 9, cwd: mainRoot, sessionId: 'x', name: 'close-b', status: 'idle' }],
      }),
      config,
      now,
    );
    expect(found.gone).toEqual(['#3', 'close-a', '5-x']);
    expect(found.idleTabs).toEqual(['close-b']);
  });

  it('leaves a starting slot, a resuming slot and a milestone record inside its grace out of gone', () => {
    const found = watchFacts(
      state({
        slots: [slot(3, { ready: false, reserved: true, claimedAt: ago(1) }), slot(4, { resumedAt: ago(1) }), slot(5, { resumedAt: ago(6) })],
        tabs: [
          { name: 'close-10', milestone: 'Stage 10', at: ago(1) },
          { name: 'close-11', milestone: 'Stage 11', at: ago(6) },
        ],
      }),
      config,
      now,
    );
    expect(found.gone).toEqual(['#5', 'close-11']);
  });

  it('lists an idle issue tab record by its worktree session', () => {
    const found = watchFacts(
      state({ tabs: [{ name: '5-x', branch: 'chore/5-x', issue: 5, sessionId: 's5', at: ago(1) }], sessions: [own, session(5, 'idle')] }),
      config,
      now,
    );
    expect(found).toEqual(facts({ idleTabs: ['5-x'] }));
  });

  it('lists a slot whose heartbeat is older than the stall limit as stale', () => {
    const { heartbeat: _heartbeat, ...silent } = slot(5);
    const found = watchFacts(
      state({
        slots: [slot(3, { heartbeat: ago(config.stallMinutes + 1) }), slot(4, { heartbeat: ago(config.stallMinutes - 1) }), silent],
        sessions: [own, session(3, 'busy'), session(4, 'busy'), session(5, 'busy')],
      }),
      config,
      now,
    );
    expect(found.stale).toEqual([3]);
  });

  it('lists each stored question that the orchestrator has not asked yet', () => {
    const question = { question: '{"questions":[]}', questionAt: ago(2) };
    const found = watchFacts(
      state({
        slots: [slot(3, question), slot(4, { ...question, questionAskedAt: ago(1) }), slot(5)],
        sessions: [own, session(3, 'idle'), session(4, 'idle'), session(5, 'busy')],
      }),
      config,
      now,
    );
    expect(found.questions).toEqual([`#3 ${ago(2)}`]);
  });

  it('sets stop when the stop file exists', () => {
    expect(watchFacts(state({ stop: { at: ago(1) } }), config, now).stop).toBe(true);
  });

  it('sets pause to the pause time and its allowed issue', () => {
    expect(watchFacts(state(), config, now).pause).toBeUndefined();
    expect(watchFacts(state({ pause: { at: ago(1), reason: 'main red' } }), config, now).pause).toBe(ago(1));
    expect(watchFacts(state({ pause: { at: ago(1), reason: 'main red', allow: 9 } }), config, now).pause).toBe(`${ago(1)} allows #9`);
  });

  it('sets hold to the hold time and its issues', () => {
    expect(watchFacts(state(), config, now).hold).toBeUndefined();
    expect(watchFacts(state({ hold: { at: ago(1), issues: [5, 6] } }), config, now).hold).toBe(`${ago(1)} #5 #6`);
  });

  it('gives hold changed for a hold with the same at and other issues', () => {
    const before = watchFacts(state({ hold: { at: ago(1), issues: [5] } }), config, now);
    const after = watchFacts(state({ hold: { at: ago(1), issues: [5, 6] } }), config, now);
    expect(watchEvent(before, after)).toBe('hold changed');
  });

  it('sets queue to the queued issues in order', () => {
    expect(watchFacts(state(), config, now).queue).toBeUndefined();
    expect(watchFacts(state({ queued: [7, 5] }), config, now).queue).toBe('#7 #5');
  });

  it('sets stopDue while the stop file exists and its finish is not pushed', () => {
    const stop = { at: ago(1) };
    expect(watchFacts(state({ stop }), config, now).stopDue).toBe(true);
    expect(watchFacts(state({ stop, notices: { stopAt: stop.at } }), config, now).stopDue).toBe(false);
    expect(watchFacts(state({ notices: { stopAt: 'old' } }), config, now).stopDue).toBe(false);
  });

  it('sets login when the login expires within the warning hours', () => {
    const at = (/** @type {number} */ hours) => new Date(now + hours * 60 * minute).toISOString();
    expect(watchFacts(state({ loginExpiresAt: at(config.loginWarnHours - 1) }), config, now).login).toBe(true);
    expect(watchFacts(state({ loginExpiresAt: at(config.loginWarnHours + 1) }), config, now).login).toBe(false);
    expect(watchFacts(state(), config, now).login).toBe(false);
  });
});

describe('watchEvent', () => {
  it('gives released when a number leaves the slots', () => {
    expect(watchEvent(facts({ slots: [3, 4] }), facts({ slots: [4] }))).toBe('released #3');
  });

  it.each([
    ['gone slot', { gone: ['#3'] }, 'gone #3'],
    ['gone tab', { gone: ['close-a'] }, 'gone close-a'],
    ['idle tab', { idleTabs: ['close-a'] }, 'idle close-a'],
    ['stale', { stale: [3] }, 'stale #3'],
    ['question', { questions: [`#3 ${ago(1)}`] }, 'question #3'],
    ['login', { login: true }, 'login expires'],
    ['stop written', { stop: true }, 'stop written'],
  ])('gives %s when it joins its list', (_name, fields, line) => {
    expect(watchEvent(facts({ slots: [3] }), facts({ slots: [3], ...fields }))).toBe(line);
  });

  it('gives waiting under stop when its finish is not pushed and no slot is busy', () => {
    const base = { slots: [3], stop: true, stopDue: true };
    expect(watchEvent(facts(base), facts({ ...base, waiting: [3] }))).toBe('waiting #3');
  });

  it('gives nothing for a second waiting session under a stop whose finish was pushed', () => {
    const base = { slots: [3], stop: true, stopDue: false };
    expect(watchEvent(facts(base), facts({ ...base, waiting: [3] }))).toBeUndefined();
  });

  it('gives nothing for a waiting session without stop', () => {
    expect(watchEvent(facts({ slots: [3] }), facts({ slots: [3], waiting: [3] }))).toBeUndefined();
  });

  it('gives nothing for a waiting session under stop while a slot is busy', () => {
    const base = { slots: [3, 5], stop: true, stopDue: true };
    expect(watchEvent(facts(base), facts({ ...base, waiting: [3], busy: [5] }))).toBeUndefined();
  });

  it('gives stop removed when the stop file goes', () => {
    expect(watchEvent(facts({ stop: true }), facts())).toBe('stop removed');
  });

  it('gives pause written, changed and removed', () => {
    expect(watchEvent(facts(), facts({ pause: 'a' }))).toBe('pause written');
    expect(watchEvent(facts({ pause: 'a' }), facts({ pause: 'a allows #9' }))).toBe('pause changed');
    expect(watchEvent(facts({ pause: 'a' }), facts())).toBe('pause removed');
    expect(watchEvent(facts({ pause: 'a' }), facts({ pause: 'a' }))).toBeUndefined();
  });

  it('gives hold written, changed and removed', () => {
    expect(watchEvent(facts(), facts({ hold: 'a #5' }))).toBe('hold written');
    expect(watchEvent(facts({ hold: 'a #5' }), facts({ hold: 'b #5 #6' }))).toBe('hold changed');
    expect(watchEvent(facts({ hold: 'a #5' }), facts())).toBe('hold removed');
    expect(watchEvent(facts({ hold: 'a #5' }), facts({ hold: 'a #5' }))).toBeUndefined();
  });

  it('gives queue written, changed and removed', () => {
    expect(watchEvent(facts(), facts({ queue: '#5' }))).toBe('queue written');
    expect(watchEvent(facts({ queue: '#5' }), facts({ queue: '#5 #6' }))).toBe('queue changed');
    expect(watchEvent(facts({ queue: '#5' }), facts())).toBe('queue removed');
    expect(watchEvent(facts({ queue: '#5' }), facts({ queue: '#5' }))).toBeUndefined();
  });

  it('gives nothing for equal facts', () => {
    expect(watchEvent(facts({ slots: [3], waiting: [3], stop: true }), facts({ slots: [3], waiting: [3], stop: true }))).toBeUndefined();
  });

  it('gives nothing for a fact that already held at the baseline', () => {
    const held = { slots: [3, 4], waiting: [3], gone: ['#4'], stale: [3], login: true };
    expect(watchEvent(facts(held), facts(held))).toBeUndefined();
  });

  it('gives nothing when a fact that held at the baseline turns false', () => {
    const held = { slots: [3, 4], waiting: [3], gone: ['#4'], stale: [3], login: true };
    expect(watchEvent(facts(held), facts({ ...held, waiting: [], login: false }))).toBeUndefined();
  });

  it('gives nothing when a slot session changes from busy to idle', () => {
    const before = watchFacts(state({ slots: [slot(3)], sessions: [own, session(3, 'busy')] }), config, now);
    const after = watchFacts(state({ slots: [slot(3)], sessions: [own, session(3, 'idle')] }), config, now);
    expect(watchEvent(before, after)).toBeUndefined();
  });
});

describe('watchLoop', () => {
  /**
   * @param {(Facts | undefined)[]} reads
   * @param {number} idleMs
   * @param {Facts} [saved]
   */
  function loop(reads, idleMs, saved) {
    let clock = 0;
    let index = 0;
    return watchLoop({
      read: () => reads[Math.min(index++, reads.length - 1)],
      saved,
      idleMs,
      pollMs: 10,
      sleep: (ms) => {
        clock += ms;
      },
      now: () => clock,
    });
  }

  it('returns the first event', () => {
    expect(loop([facts({ slots: [3] }), facts({ slots: [3] }), facts({ slots: [3], stale: [3] })], 1000)).toBe('stale #3');
  });

  it('returns idle when a session turns waiting', () => {
    expect(loop([facts({ slots: [3] }), facts({ slots: [3], waiting: [3] })], 35)).toBe('idle');
  });

  it('returns question for a new question of an issue that asked before', () => {
    const first = { slots: [3], questions: [`#3 ${ago(9)}`] };
    expect(loop([facts(first), facts({ slots: [3], questions: [`#3 ${ago(1)}`] })], 1000)).toBe('question #3');
  });

  it('returns idle after the idle limit with no event', () => {
    expect(loop([facts()], 35)).toBe('idle');
  });

  it('gives an event when a fact that held at the start turns false and true again', () => {
    const held = facts({ slots: [3], stale: [3] });
    expect(loop([held, facts({ slots: [3] }), held], 35)).toBe('stale #3');
  });

  it('gives released for a slot claimed and released after the start', () => {
    expect(loop([facts({ slots: [3] }), facts({ slots: [3, 4] }), facts({ slots: [3] })], 35)).toBe('released #4');
  });

  it('compares the first read with the saved baseline of the tick', () => {
    expect(loop([facts({ slots: [3] })], 35, facts({ slots: [3, 4] }))).toBe('released #4');
  });

  it('returns unknown when the first read has no sessions', () => {
    expect(loop([undefined], 1000)).toBe('unknown');
  });

  it('returns unknown when a later read has no sessions', () => {
    expect(loop([facts(), undefined], 1000)).toBe('unknown');
  });
});

describe('cli watch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** @param {string[]} statuses */
  function watchRepo(statuses) {
    const repo = mkdtempSync(join(tmpdir(), 'flow-watch-'));
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
    const commonDir = join(repo, '.git');
    mkdirSync(slotsDir(commonDir, fixture.stateDir), { recursive: true });
    mkdirSync(tabsDir(commonDir, fixture.stateDir), { recursive: true });
    writeFileSync(
      join(slotsDir(commonDir, fixture.stateDir), '4.json'),
      JSON.stringify({
        issue: 4,
        branch: 'chore/4-x',
        claimedAt: ago(40),
        ready: true,
        pid: 1,
        sessionId: 's4',
        heartbeat: new Date().toISOString(),
      }),
    );
    const agents = statuses.map((status) =>
      JSON.stringify([
        { pid: 14, cwd: join(repo, '.claude/worktrees/chore+4-x'), sessionId: 's4', name: '4-x', status },
        { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
      ]),
    );
    writeFileSync(join(commonDir, fixture.stateDir, 'notices.json'), JSON.stringify({ proposal: ago(30) }));
    writeFileSync(
      join(commonDir, fixture.stateDir, 'log.jsonl'),
      `${JSON.stringify({ time: ago(1), action: 'proposal', issue: null, reason: 'value none | unblock #9 Frees it.', evidence: `spell ${ago(30)}` })}\n`,
    );
    /** @type {Record<string, string>} */
    const table = {
      'git rev-parse --path-format=absolute --git-common-dir': commonDir,
      'make order --json': JSON.stringify({ issues: [], closable: [] }),
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems': '[]',
      'gh issue list -R o/r --state open --limit 500 --json number,title,subIssuesSummary,subIssues': '[]',
      'gh issue view -R o/r 4 --json title,state,assignees,labels,url,projectItems,parent': JSON.stringify({
        state: 'OPEN',
        assignees: [],
        labels: [],
        url: '',
        projectItems: [],
      }),
      'gh pr list -R o/r --state open --limit 100 --json number,title,headRefName,createdAt,statusCheckRollup,isCrossRepository': '[]',
      'git worktree list --porcelain': '',
      'git remote': 'upstream\n',
      'git remote get-url upstream': 'git@github-personal:o/r.git',
      'gh api --paginate repos/o/r/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv':
        '4\tOWNER\tfalse',
      'git branch --format=%(refname:short)': '',
      'git branch -r --format=%(refname:short)': '',
    };
    let call = 0;
    const read = (/** @type {string[]} */ command) => {
      const key = command.join(' ');
      if (key === 'claude agents --json') return agents[Math.min(call++, agents.length - 1)] ?? '[]';
      const answer = table[key];
      if (answer === undefined) throw new Error(`unexpected read: ${key}`);
      return answer;
    };
    return { repo, read };
  }

  it('prints the first event and returns', () => {
    const { repo, read } = watchRepo(['busy', waitingStatus]);
    writeFileSync(join(repo, '.git', fixture.stateDir, 'STOP'), JSON.stringify({ at: ago(1) }));
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read, 1)).toBe(
      [
        'waiting #4',
        'push stop finished, no slot session busy',
        'wait stop',
        `work #4 [] chore/4-x ${join(repo, '.claude/worktrees/chore+4-x')}`,
      ].join('\n'),
    );
  });

  it('wakes on a question that a worker stored', () => {
    const { repo, read } = watchRepo(['idle']);
    const file = join(repo, '.git', fixture.stateDir, 'slots', '4.json');
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(facts({ slots: [4] })));
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), question: '{"questions":[]}', questionAt: ago(1) }));
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read, 1)).toBe(
      ['question #4', 'question 4', `work #4 [] chore/4-x ${join(repo, '.claude/worktrees/chore+4-x')}`].join('\n'),
    );
  });

  it('starts from the facts the tick saved', () => {
    const { repo, read } = watchRepo(['busy']);
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(facts({ slots: [4, 5] })));
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read, 1)).toBe('released #5');
  });

  it('prints the tick lines after an event', () => {
    const { repo, read } = watchRepo(['busy']);
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(facts({ slots: [4, 5] })));
    const ordered = (/** @type {string[]} */ command) =>
      command.join(' ') === 'make order --json'
        ? JSON.stringify({ issues: [{ number: 9, title: 'Nine', labels: [] }], closable: [] })
        : read(command);
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, ordered, 1)).toBe(
      ['released #5', 'candidate 9 home #9 [] Nine', `work #4 [] chore/4-x ${join(repo, '.claude/worktrees/chore+4-x')}`].join('\n'),
    );
  });

  it('prints the event line alone when every tick line is kept, work or wait', () => {
    const { repo, read } = watchRepo(['busy']);
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(facts({ slots: [4, 5] })));
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read, 1)).toBe('released #5');
  });

  it('prints the event line alone after an empty tick', () => {
    const { repo, read } = watchRepo(['busy']);
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(facts({ slots: [4] })));
    rmSync(join(repo, '.git', fixture.stateDir, 'slots', '4.json'));
    const alone = (/** @type {string[]} */ command) =>
      command.join(' ') === 'claude agents --json' ? JSON.stringify([{ pid: 12, cwd: repo, sessionId: 'own', status: 'busy' }]) : read(command);
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, alone, 1)).toBe('released #4');
  });

  it('throws a printed unknown when the in-process tick finds no own session', () => {
    const { repo, read } = watchRepo(['busy']);
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(facts({ slots: [4, 5] })));
    let sessionReads = 0;
    const lost = (/** @type {string[]} */ command) => {
      if (command.join(' ') === 'claude agents --json' && ++sessionReads === 2) return '[]';
      return read(command);
    };
    /** @type {unknown} */
    let error;
    try {
      cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, lost, 1);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(PrintedError);
    expect(error).toHaveProperty('message', 'unknown');
  });

  /**
   * @param {(command: string[]) => string} read
   * @param {() => void} change
   * @returns {(command: string[]) => string}
   */
  function changeOnSecondPoll(read, change) {
    let polls = 0;
    return (command) => {
      if (command.join(' ') === 'claude agents --json' && ++polls === 2) change();
      return read(command);
    };
  }

  it('a pause wakes the orchestrator', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'own' };
    const { repo, read } = watchRepo(['busy']);
    const watching = (/** @type {() => void} */ change) => cli(['watch', '--root', repo], env, changeOnSecondPoll(read, change), 1);
    expect(watching(() => cli(['pause', 'main red', '--root', repo], env, read))).toBe('pause written');
    expect(watching(() => cli(['unpause', '--root', repo], env, read))).toBe('pause removed');
  });

  it('a hold wakes the orchestrator', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'own' };
    const { repo, read } = watchRepo(['busy']);
    const open = (/** @type {string[]} */ command) =>
      command.join(' ') ===
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems'
        ? JSON.stringify([{ number: 4, body: 'Four body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } }])
        : read(command);
    const watching = (/** @type {() => void} */ change) => cli(['watch', '--root', repo], env, changeOnSecondPoll(open, change), 1);
    expect(watching(() => cli(['hold', '4', '--root', repo], env, open))).toBe('hold written');
    expect(watching(() => cli(['hold', 'clear', '--root', repo], env, open))).toBe('hold removed');
  });

  it('a queue change wakes the orchestrator', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'own' };
    const { repo, read } = watchRepo(['busy']);
    const stateRoot = join(repo, '.git', fixture.stateDir);
    const watching = (/** @type {() => void} */ change) => cli(['watch', '--root', repo], env, changeOnSecondPoll(read, change), 1);
    expect(watching(() => cli(['queue', 'add', '4', '--root', repo], env, read))).toBe('queue written');
    expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8'))).not.toHaveProperty('queue');
    writeFileSync(join(stateRoot, 'QUEUE'), JSON.stringify({ issues: [4] }));
    writeFileSync(join(stateRoot, 'watch-facts.json'), JSON.stringify(facts({ slots: [4], queue: '#4' })));
    expect(watching(() => cli(['queue', 'add', '5', '--root', repo], env, read))).toBe('queue changed');
    writeFileSync(join(stateRoot, 'QUEUE'), JSON.stringify({ issues: [4] }));
    writeFileSync(join(stateRoot, 'watch-facts.json'), JSON.stringify(facts({ slots: [4], queue: '#4' })));
    expect(watching(() => cli(['queue', 'rm', '4', '--root', repo], env, read))).toBe('queue removed');
  });

  it('keeps a saved watch-facts file without queue valid', () => {
    const { repo, read } = watchRepo(['busy']);
    const { queue: _queue, ...old } = facts({ slots: [4, 5] });
    writeFileSync(join(repo, '.git', fixture.stateDir, 'watch-facts.json'), JSON.stringify(old));
    expect(cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read, 1)).toBe('released #5');
  });

  it('allow wakes the orchestrator', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'own' };
    const { repo, read } = watchRepo(['busy']);
    writePause(pausePath(join(repo, '.git'), fixture.stateDir), 'main red');
    const allowing = changeOnSecondPoll(read, () => cli(['allow', '9', '--root', repo], env, read));
    expect(cli(['watch', '--root', repo], env, allowing, 1)).toBe('pause changed');
  });

  it('throws a printed unknown when the own session is not listed', () => {
    const { repo, read } = watchRepo([]);
    const run = () => cli(['watch', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read, 1);
    expect(run).toThrow(PrintedError);
    expect(run).toThrow('unknown');
  });

  it('prints unknown on stdout and exits 1 when the own session is not listed', () => {
    const repo = mkdtempSync(join(tmpdir(), 'flow-watch-'));
    spawnSync('git', ['init', '--quiet', repo]);
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
    const bin = mkdtempSync(join(tmpdir(), 'flow-bin-'));
    writeFileSync(join(bin, 'claude'), "#!/bin/sh\necho '[]'\n");
    chmodSync(join(bin, 'claude'), 0o755);
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, CLAUDE_CODE_SESSION_ID: 'own' };
    const { status, stdout, stderr } = spawnSync(process.execPath, [flowPath, 'watch', '--root', repo], { encoding: 'utf8', env });
    expect({ status, stdout, stderr }).toEqual({ status: 1, stdout: 'unknown\n', stderr: '' });
  });
});
