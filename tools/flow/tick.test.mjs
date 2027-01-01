import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './actions.mjs';
import { createGithubTracker } from './adapters/github.mjs';
import { parseConfig } from './config.mjs';
import {
  changeSlot,
  claim,
  claimGroup,
  clearHold,
  cli,
  listSlots,
  readCommand,
  readGroups,
  readHold,
  release,
  slotsDir,
  stateHome,
  updateSlot,
  writeTurns,
} from './flow.mjs';
import { dueWaits, planTick, quiet, stalledSince } from './tick.mjs';

/** @typedef {import('./tick.mjs').TickState} TickState */
/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {import('./flow.mjs').WaitRecord} WaitRecord */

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
 * A slot record without `claimedAt` and `heartbeat`, as a hand-edited file holds it.
 * @param {number} issue
 * @param {Partial<Slot>} [fields]
 * @returns {Slot}
 */
function untimedSlot(issue, fields = {}) {
  const { claimedAt: _claimedAt, heartbeat: _heartbeat, ...rest } = slot(issue);
  return /** @type {Slot} */ ({ ...rest, ...fields });
}

/**
 * @param {number} issue
 * @param {string} status
 */
function session(issue, status) {
  return { pid: 100 + issue, cwd: `${mainRoot}/.claude/worktrees/chore+${issue}-x`, sessionId: `s${issue}`, name: `${issue}-x`, status };
}

const own = { pid: 2, cwd: mainRoot, sessionId: 'own', status: 'busy' };

/** @param {number} number */
function issue(number, labels = /** @type {string[]} */ ([])) {
  return { number, title: `Issue ${number}`, labels };
}

/**
 * @param {Partial<TickState>} [fields]
 * @returns {TickState}
 */
function state(fields = {}) {
  return {
    slots: [],
    waits: [],
    tabs: [],
    stop: undefined,
    pause: undefined,
    sessions: [own],
    queue: [],
    closable: [],
    planning: [],
    parents: [],
    loginExpiresAt: undefined,
    notices: {},
    log: [],
    ownId: 'own',
    mainRoot,
    labels: {},
    scopes: {},
    groups: {},
    assigned: [],
    trees: {},
    claims: [],
    pick: undefined,
    hold: undefined,
    blocked: [],
    queued: [],
    queueProblems: {},
    skipped: [],
    pullRequests: [],
    deploy: undefined,
    ...fields,
  };
}

/** @param {Partial<TickState>} [fields] */
function tick(fields) {
  const plan = planTick(state(fields), config, now);
  const { ownerQueue: _queue, ...notices } = plan.notices;
  return { ...plan, notices };
}

/**
 * @param {string[]} lines
 * @param {string} prefix
 */
function starting(lines, prefix) {
  return lines.filter((line) => line.startsWith(prefix));
}

/** @param {number} count */
function busySlots(count) {
  const issues = Array.from({ length: count }, (_, index) => index + 1);
  return { slots: issues.map((number) => slot(number)), sessions: [own, ...issues.map((number) => session(number, 'busy'))] };
}

describe('quiet', () => {
  it('is true when every line is kept, work or wait', () => {
    expect(quiet(['kept 9 x', 'work #4 ...', 'wait full 5 of 5'])).toBe(true);
  });

  it('is true for no lines', () => {
    expect(quiet([])).toBe(true);
  });

  it('is true for a queued line', () => {
    expect(quiet(['queued 30 blocked by open https://example.test/1', 'work #4 ...'])).toBe(true);
  });

  it('is false when a line is a candidate', () => {
    expect(quiet(['work #4 ...', 'candidate 9 [] Nine'])).toBe(false);
  });

  it('is false for unknown', () => {
    expect(quiet(['unknown'])).toBe(false);
  });

  it('is false for an upkeep line', () => {
    expect(quiet(['kept 1 x', 'upkeep 1'])).toBe(false);
  });
});

describe('stalledSince', () => {
  const stallMs = 30 * minute;
  const { status: waiting } = { ...session(3, 'busy'), status: 'waiting' };

  /**
   * @param {Partial<Slot>} fields
   * @param {string} status
   */
  function since(fields, status) {
    return stalledSince(slot(3, { claimedAt: ago(90), ...fields }), status, stallMs, now);
  }

  it('gives the last activity plus stallMinutes for an idle slot past it and nothing a minute before', () => {
    expect(since({ heartbeat: ago(31) }, 'idle')).toBe(ago(1));
    expect(since({ heartbeat: ago(29) }, 'idle')).toBeUndefined();
  });

  it('counts an idle slot from its latest phase time', () => {
    expect(since({ heartbeat: ago(50), phaseAt: ago(32) }, 'idle')).toBe(ago(2));
    expect(since({ heartbeat: ago(50), phaseAt: ago(29) }, 'idle')).toBeUndefined();
  });

  it('counts a busy or waiting slot from its latest phase time when the heartbeat is older', () => {
    for (const status of ['busy', waiting]) {
      expect(since({ heartbeat: ago(90), phaseAt: ago(10) }, status)).toBeUndefined();
      expect(since({ heartbeat: ago(90), phaseAt: ago(32) }, status)).toBe(ago(2));
    }
  });

  it('waits 2 stallMinutes for a busy pr-open slot', () => {
    expect(since({ phase: 'pr-open', heartbeat: ago(45) }, 'busy')).toBeUndefined();
    expect(since({ phase: 'pr-open', heartbeat: ago(61) }, 'busy')).toBe(ago(1));
  });

  it('keeps stallMinutes for a waiting pr-open slot', () => {
    expect(since({ phase: 'pr-open', heartbeat: ago(31) }, waiting)).toBe(ago(1));
  });

  it('gives a time for a busy merged slot past stallMinutes and nothing for an idle merged slot', () => {
    expect(since({ phase: 'merged', heartbeat: ago(31) }, 'busy')).toBe(ago(1));
    expect(since({ phase: 'merged', heartbeat: ago(31) }, 'idle')).toBeUndefined();
  });

  it('gives nothing for a busy slot without a heartbeat', () => {
    const { heartbeat: _heartbeat, ...bare } = slot(3, { claimedAt: ago(90) });
    expect(stalledSince(bare, 'busy', stallMs, now)).toBeUndefined();
  });

  it('gives the time of the reading for an idle slot without a readable activity time', () => {
    expect(stalledSince(untimedSlot(3), 'idle', stallMs, now)).toBe(new Date(now).toISOString());
    expect(stalledSince(untimedSlot(3, { heartbeat: 'garbage' }), 'idle', stallMs, now)).toBe(new Date(now).toISOString());
  });

  it('gives nothing for a stored question in every state', () => {
    for (const status of ['idle', 'busy', waiting]) expect(since({ heartbeat: ago(61), question: '{}' }, status)).toBeUndefined();
  });

  it('gives nothing for an orphan, starting, resuming or unknown state', () => {
    for (const status of ['orphan', 'starting', 'resuming', '?']) expect(since({ heartbeat: ago(61) }, status)).toBeUndefined();
  });
});

describe('planTick', () => {
  it('prints wait full and no candidate when every slot is held', () => {
    const { lines } = tick({ ...busySlots(5), queue: [issue(9)] });
    expect(lines).toContain('wait full 5 of 5');
    expect(starting(lines, 'candidate')).toEqual([]);
  });

  it('lists a priority candidate first after a release', () => {
    const { lines } = tick({ ...busySlots(4), queue: [issue(9), issue(8, ['urgent'])] });
    expect(starting(lines, 'candidate')).toEqual(['candidate 8 [urgent] Issue 8', 'candidate 9 home #9 [] Issue 9']);
  });

  it('prints a work line for an owner session and keeps the free slot count', () => {
    const queue = [10, 11, 12, 13, 14].map((number) => issue(number));
    const base = busySlots(4);
    const owner = { pid: 50, cwd: `${mainRoot}/.claude/worktrees/x`, sessionId: 'o1', name: 'x', status: 'busy' };
    const { lines } = tick({ ...base, sessions: [...base.sessions, owner], queue });
    expect(lines).toContain(`work - ${mainRoot}/.claude/worktrees/x x`);
    expect(starting(lines, 'candidate')).toHaveLength(3);
  });

  it('puts the labels of its issue on the work line of a slot', () => {
    const { lines } = tick({ slots: [slot(3)], sessions: [own, session(3, 'busy')], labels: { 3: ['urgent', 'paused'] } });
    expect(starting(lines, 'work')).toEqual([`work #3 [urgent, paused] chore/3-x ${mainRoot}/.claude/worktrees/chore+3-x`]);
  });

  it('prints no work line for the flow-orchestrator session when the tick has no own session id', () => {
    const channel = { pid: 51, cwd: mainRoot, sessionId: 'c1', name: 'flow-orchestrator', status: 'idle' };
    const owner = { pid: 50, cwd: `${mainRoot}/.claude/worktrees/x`, sessionId: 'o1', name: 'x', status: 'busy' };
    const { lines } = tick({ ownId: undefined, sessions: [channel, owner] });
    expect(starting(lines, 'work')).toEqual([`work - ${mainRoot}/.claude/worktrees/x x`]);
  });

  it('prints no work line for the own session', () => {
    expect(starting(tick().lines, 'work')).toEqual([]);
  });

  describe('stall', () => {
    const stalled = { phase: 'planned', claimedAt: ago(90), phaseAt: ago(40), heartbeat: ago(31), terminal: 't3' };

    /** @param {Partial<Slot>} fields */
    function idle(fields) {
      return tick({ slots: [slot(3, { ...stalled, ...fields })], sessions: [own, session(3, 'idle')] });
    }

    it('nudges an idle session whose heartbeat is 31 minutes old', () => {
      const { lines } = idle({});
      expect(starting(lines, 'nudge')).toEqual(['nudge 3 idle 31m']);
      expect(starting(lines, 'ask')).toEqual([]);
    });

    it('asks once after a nudge 31 minutes old and marks askedAt', () => {
      const { lines, marks } = idle({ nudges: 1, nudgedAt: ago(31) });
      expect(starting(lines, 'nudge')).toEqual([]);
      expect(starting(lines, 'ask')).toEqual(['ask 3 idle after a nudge']);
      expect(marks).toEqual([{ issue: 3, fields: { askedAt: new Date(now).toISOString(), askedFor: 'stall' } }]);
    });

    it('prints neither nudge nor ask when askedAt is set', () => {
      const { lines } = idle({ nudges: 1, nudgedAt: ago(31), askedAt: ago(10), askedFor: 'stall' });
      expect(starting(lines, 'nudge')).toEqual([]);
      expect(starting(lines, 'ask')).toEqual([]);
    });

    it('nudges an idle slot without a readable activity time', () => {
      const nudge = (/** @type {Slot} */ record) => starting(tick({ slots: [record], sessions: [own, session(3, 'idle')] }).lines, 'nudge');
      expect(nudge(untimedSlot(3, { terminal: 't3' }))).toEqual(['nudge 3 idle Infinityh']);
      expect(nudge(untimedSlot(3, { terminal: 't3', heartbeat: 'garbage' }))).toEqual(['nudge 3 idle NaNm']);
    });

    it('does not nudge a merged slot', () => {
      expect(starting(idle({ phase: 'merged' }).lines, 'nudge')).toEqual([]);
    });

    it('asks at once and only once when an idle slot has no terminal', () => {
      const { terminal: _terminal, ...bare } = slot(3, stalled);
      const first = tick({ slots: [bare], sessions: [own, session(3, 'idle')] });
      expect(starting(first.lines, 'nudge')).toEqual([]);
      expect(starting(first.lines, 'ask')).toEqual(['ask 3 idle, no terminal to nudge']);
      expect(first.marks).toEqual([{ issue: 3, fields: { askedAt: new Date(now).toISOString(), askedFor: 'stall' } }]);
      const asked = tick({ slots: [{ ...bare, ...first.marks[0]?.fields }], sessions: [own, session(3, 'idle')] });
      expect(starting(asked.lines, 'ask')).toEqual([]);
    });
  });

  describe('question', () => {
    const asked = { question: '{"questions":[{"question":"Which one?"}]}', questionAt: ago(1) };

    it('prints one question line for a stored question and marks it asked', () => {
      const first = tick({ slots: [slot(3, asked)], sessions: [own, session(3, 'idle')] });
      expect(starting(first.lines, 'question')).toEqual(['question 3']);
      expect(first.marks).toEqual([{ issue: 3, fields: { questionAskedAt: new Date(now).toISOString() } }]);
      expect(first.log.filter((entry) => entry.issue === 3)).toEqual([]);
      const again = tick({ slots: [slot(3, { ...asked, ...first.marks[0]?.fields })], sessions: [own, session(3, 'idle')] });
      expect(starting(again.lines, 'question')).toEqual([]);
      expect(again.marks).toEqual([]);
    });

    it('prints a question again when it was asked more than stallMinutes ago and got no answer', () => {
      const lost = tick({ slots: [slot(3, { ...asked, questionAskedAt: ago(31) })], sessions: [own, session(3, 'idle')] });
      expect(starting(lost.lines, 'question')).toEqual(['question 3']);
      expect(lost.marks).toEqual([{ issue: 3, fields: { questionAskedAt: new Date(now).toISOString() } }]);
      const open = tick({ slots: [slot(3, { ...asked, questionAskedAt: ago(29) })], sessions: [own, session(3, 'idle')] });
      expect(starting(open.lines, 'question')).toEqual([]);
    });

    it('prints no question line for a slot without a question', () => {
      expect(starting(tick({ slots: [slot(3)], sessions: [own, session(3, 'idle')] }).lines, 'question')).toEqual([]);
    });

    it('neither nudges nor asks for an idle worker whose question waits for the owner', () => {
      const stalled = { ...asked, phase: 'planned', claimedAt: ago(90), phaseAt: ago(40), heartbeat: ago(31), terminal: 't3' };
      for (const fields of [{}, { nudges: 1, nudgedAt: ago(31) }, { questionAskedAt: ago(31) }]) {
        const { lines } = tick({ slots: [slot(3, { ...stalled, ...fields })], sessions: [own, session(3, 'idle')] });
        expect(starting(lines, 'nudge')).toEqual([]);
        expect(starting(lines, 'ask')).toEqual([]);
      }
    });
  });

  describe('busy stale', () => {
    it('asks once and logs it', () => {
      const first = tick({ slots: [slot(3, { heartbeat: ago(31) })], sessions: [own, session(3, 'busy')], queue: [issue(9)] });
      expect(starting(first.lines, 'ask')).toEqual(['ask 3 busy, heartbeat 31m old']);
      expect(first.log).toEqual([
        { time: new Date(now).toISOString(), action: 'ask', issue: 3, reason: 'busy, heartbeat 31m old', evidence: `heartbeat ${ago(31)}` },
        { time: new Date(now).toISOString(), action: 'turn', issue: 9, reason: 'start', evidence: 'issue:9' },
      ]);
      const second = tick({
        slots: [slot(3, { heartbeat: ago(31), askedAt: ago(0), askedFor: 'busy' })],
        sessions: [own, session(3, 'busy')],
        queue: [issue(9)],
        groups: first.groups ?? {},
      });
      expect(starting(second.lines, 'ask')).toEqual([]);
      expect(second.log).toEqual([]);
      expect(second.marks).toEqual([]);
    });

    it('clears askedAt on a newer heartbeat and asks again when that one is stale too', () => {
      const { lines, marks } = tick({
        slots: [slot(3, { heartbeat: ago(35), askedAt: ago(40), askedFor: 'busy' })],
        sessions: [own, session(3, 'busy')],
      });
      expect(starting(lines, 'ask')).toEqual(['ask 3 busy, heartbeat 35m old']);
      expect(marks).toEqual([{ issue: 3, fields: { askedAt: new Date(now).toISOString(), askedFor: 'busy' } }]);
    });

    it('clears askedAt on a newer fresh heartbeat', () => {
      const { lines, marks } = tick({
        slots: [slot(3, { heartbeat: ago(2), askedAt: ago(40), askedFor: 'busy' })],
        sessions: [own, session(3, 'busy')],
      });
      expect(starting(lines, 'ask')).toEqual([]);
      expect(marks).toEqual([{ issue: 3, fields: { askedAt: undefined, askedFor: undefined } }]);
    });

    it('asks nothing while a pr-open worker waits for CI up to 2 stallMinutes', () => {
      for (const minutes of [31, 60]) {
        const { lines, log } = tick({
          slots: [slot(3, { phase: 'pr-open', heartbeat: ago(minutes) })],
          sessions: [own, session(3, 'busy')],
          queue: [issue(9)],
        });
        expect(starting(lines, 'ask')).toEqual([]);
        expect(log.filter((entry) => entry.action !== 'turn')).toEqual([]);
      }
    });

    it('asks once the CI wait of a pr-open worker passes 2 stallMinutes', () => {
      const { lines } = tick({ slots: [slot(3, { phase: 'pr-open', heartbeat: ago(61) })], sessions: [own, session(3, 'busy')] });
      expect(starting(lines, 'ask')).toEqual(['ask 3 busy, heartbeat 1h old']);
    });

    it('keeps stallMinutes for a waiting pr-open worker', () => {
      const waiting = { ...session(3, 'busy'), status: 'waiting' };
      const { lines } = tick({ slots: [slot(3, { phase: 'pr-open', heartbeat: ago(31) })], sessions: [own, waiting] });
      expect(starting(lines, 'ask')).toEqual(['ask 3 waiting, heartbeat 31m old']);
    });

    it('asks for a busy merged worker whose heartbeat is past stallMinutes', () => {
      const { lines } = tick({ slots: [slot(3, { phase: 'merged', heartbeat: ago(31) })], sessions: [own, session(3, 'busy')] });
      expect(starting(lines, 'ask')).toEqual(['ask 3 busy, heartbeat 31m old']);
    });
  });

  describe('waiting stale', () => {
    const waiting = { ...session(3, 'busy'), status: 'waiting' };

    it('asks once per wait without a nudge', () => {
      const first = tick({ slots: [slot(3, { heartbeat: ago(31), terminal: 't-3' })], sessions: [own, waiting], queue: [issue(9)] });
      expect(starting(first.lines, 'ask')).toEqual(['ask 3 waiting, heartbeat 31m old']);
      expect(starting(first.lines, 'nudge')).toEqual([]);
      expect(first.marks).toEqual([{ issue: 3, fields: { askedAt: new Date(now).toISOString(), askedFor: waiting.status } }]);
      const second = tick({
        slots: [slot(3, { heartbeat: ago(31), terminal: 't-3', ...first.marks[0]?.fields })],
        sessions: [own, waiting],
        queue: [issue(9)],
      });
      expect(starting(second.lines, 'ask')).toEqual([]);
      expect(second.marks).toEqual([]);
    });

    it('asks nothing for a busy worker with an old heartbeat and a recent phase change', () => {
      const { lines } = tick({ slots: [slot(3, { heartbeat: ago(90), phaseAt: ago(10) })], sessions: [own, session(3, 'busy')] });
      expect(starting(lines, 'ask')).toEqual([]);
    });

    it('names the phase time in the evidence when a busy worker is stale on both signals', () => {
      const { lines, log } = tick({ slots: [slot(3, { heartbeat: ago(90), phaseAt: ago(32) })], sessions: [own, session(3, 'busy')] });
      expect(starting(lines, 'ask')).toEqual(['ask 3 busy, heartbeat 1h old']);
      expect(log.filter((entry) => entry.action === 'ask')).toEqual([
        {
          time: new Date(now).toISOString(),
          action: 'ask',
          issue: 3,
          reason: 'busy, heartbeat 1h old',
          evidence: `heartbeat ${ago(90)}, phaseAt ${ago(32)}`,
        },
      ]);
    });

    it('asks nothing while the heartbeat is fresh', () => {
      const { lines } = tick({ slots: [slot(3, { heartbeat: ago(20) })], sessions: [own, waiting] });
      expect(starting(lines, 'ask')).toEqual([]);
    });
  });

  it('respawns orphans when no worker session runs and lists candidates for the free slots', () => {
    const queue = [10, 11, 12, 13, 14, 15].map((number) => issue(number));
    const { lines } = tick({ slots: [slot(1), slot(2), slot(3)], queue });
    expect(starting(lines, 'respawn')).toEqual(['respawn 1 orphan', 'respawn 2 orphan', 'respawn 3 orphan']);
    expect(starting(lines, 'candidate')).toEqual([
      'candidate 10 home #10 [] Issue 10',
      'candidate 11 home #11 [] Issue 11',
      'candidate 12 home #12 [] Issue 12',
      'candidate 13 home #13 [] Issue 13',
    ]);
  });

  it('does not respawn a reserved slot claimed 1 minute ago', () => {
    const { lines } = tick({ slots: [slot(3, { ready: false, reserved: true, claimedAt: ago(1) })] });
    expect(starting(lines, 'respawn')).toEqual([]);
  });

  it('asks instead of a third respawn', () => {
    const { lines, marks, log } = tick({ slots: [slot(3, { resumes: 2 })], queue: [issue(9)] });
    expect(starting(lines, 'respawn')).toEqual([]);
    expect(starting(lines, 'ask')).toEqual(['ask 3 orphan after 2 respawns']);
    expect(marks).toEqual([{ issue: 3, fields: { askedAt: new Date(now).toISOString(), askedFor: 'orphan' } }]);
    expect(log.filter((entry) => entry.action !== 'turn')).toHaveLength(1);
  });

  it('respawns an orphan whose heartbeat is stallMinutes after its last resume and resets resumes', () => {
    const { lines, marks } = tick({ slots: [slot(3, { resumes: 2, resumedAt: ago(100), heartbeat: ago(10) })], queue: [issue(9)] });
    expect(starting(lines, 'respawn')).toEqual(['respawn 3 orphan']);
    expect(starting(lines, 'ask')).toEqual([]);
    expect(marks).toEqual([{ issue: 3, fields: { resumes: 0 } }]);
  });

  it('keeps resumes for an orphan whose heartbeat is 2 minutes after its last resume', () => {
    const { lines } = tick({ slots: [slot(3, { resumes: 2, resumedAt: ago(20), heartbeat: ago(18) })], queue: [issue(9)] });
    expect(starting(lines, 'respawn')).toEqual([]);
    expect(starting(lines, 'ask')).toEqual(['ask 3 orphan after 2 respawns']);
  });

  it('asks once about an orphan at resumes 2 after a busy-stale ask', () => {
    const stale = slot(3, { resumes: 2, heartbeat: ago(40) });
    const busy = tick({ slots: [stale], sessions: [own, session(3, 'busy')], queue: [issue(9)] });
    expect(starting(busy.lines, 'ask')).toEqual(['ask 3 busy, heartbeat 40m old']);
    const asked = { ...stale, ...busy.marks[0]?.fields };
    const gone = tick({ slots: [asked], queue: [issue(9)] });
    expect(starting(gone.lines, 'ask')).toEqual(['ask 3 orphan after 2 respawns']);
    expect(starting(tick({ slots: [{ ...asked, ...gone.marks[0]?.fields }], queue: [issue(9)] }).lines, 'ask')).toEqual([]);
  });

  it('closes a parent whose sub-issues are all closed', () => {
    expect(starting(tick({ parents: [{ number: 4, total: 3, completed: 3 }] }).lines, 'close-parent')).toEqual([
      'close-parent 4 all 3 sub-issues closed',
    ]);
    expect(starting(tick({ parents: [{ number: 4, total: 3, completed: 2 }] }).lines, 'close-parent')).toEqual([]);
  });

  it('prints only unknown when the own session is not listed', () => {
    expect(tick({ ...busySlots(2), sessions: [session(1, 'busy')], parents: [{ number: 4, total: 1, completed: 1 }] })).toEqual({
      lines: ['unknown'],
      marks: [],
      notices: {},
      log: [],
      lift: false,
      dequeue: [],
      waitDrops: [],
    });
    expect(tick({ sessions: undefined }).lines).toEqual(['unknown']);
  });

  describe('tab records', () => {
    const record = { name: '7-x', branch: 'chore/7-x', issue: 7, sessionId: 's7', at: ago(60) };

    it('closes an idle tab and keeps a busy one', () => {
      expect(starting(tick({ tabs: [record], sessions: [own, session(7, 'busy')] }).lines, 'close-tab')).toEqual([]);
      expect(starting(tick({ tabs: [record], sessions: [own, session(7, 'idle')] }).lines, 'close-tab')).toEqual(['close-tab 7-x idle']);
    });

    it('closes a tab whose session is gone', () => {
      expect(starting(tick({ tabs: [record] }).lines, 'close-tab')).toEqual(['close-tab 7-x gone']);
    });

    it('keeps the tab of an issue that holds a slot again', () => {
      const { lines } = tick({ tabs: [record], slots: [slot(7)], sessions: [own, session(7, 'idle')] });
      expect(starting(lines, 'close-tab')).toEqual([]);
    });

    it('prints no work line for the session of a tab record', () => {
      expect(starting(tick({ tabs: [record], sessions: [own, session(7, 'busy')] }).lines, 'work')).toEqual([]);
    });
  });

  describe('STOP', () => {
    const stop = { at: ago(5) };
    const stalled = slot(2, { phase: 'planned', claimedAt: ago(90), heartbeat: ago(40), terminal: 't2' });
    const stopped = {
      stop,
      slots: [slot(1), stalled],
      sessions: [own, session(2, 'idle')],
      closable: [{ argument: '10', title: 'Stage 10' }],
      queue: [issue(9)],
    };

    it('starts nothing and pushes once when no slot session is busy', () => {
      const first = tick(stopped);
      for (const prefix of ['respawn', 'nudge', 'open-milestone', 'candidate']) expect(starting(first.lines, prefix)).toEqual([]);
      expect(first.lines).toContain('wait stop');
      expect(starting(first.lines, 'push')).toEqual(['push stop finished, no slot session busy']);
      expect(first.notices).toEqual({ stopAt: stop.at });
      const second = tick({ ...stopped, notices: first.notices });
      expect(starting(second.lines, 'push')).toEqual([]);
    });

    it('does not push while a slot session is busy', () => {
      const { lines } = tick({ ...stopped, sessions: [own, session(1, 'busy'), session(2, 'idle')] });
      expect(starting(lines, 'push')).toEqual([]);
    });
  });

  describe('pause', () => {
    const pause = { at: ago(5), reason: 'main red' };
    const stalled = slot(2, { phase: 'planned', claimedAt: ago(90), heartbeat: ago(40), terminal: 't2' });
    const held = { slots: [slot(1), stalled], sessions: [own, session(2, 'idle')] };

    it('a pause stops the next start', () => {
      const { lines, notices } = tick({ pause, queue: [issue(9)], closable: [{ argument: '10', title: 'Stage 10' }] });
      expect(lines).toContain('wait pause main red');
      for (const prefix of ['candidate', 'open-milestone', 'push']) expect(starting(lines, prefix)).toEqual([]);
      expect(notices).toEqual({});
    });

    it('a pause holds respawns and nudges', () => {
      const { lines } = tick({ ...held, pause });
      expect(starting(lines, 'respawn')).toEqual([]);
      expect(starting(lines, 'nudge')).toEqual([]);
    });

    it('the allowed issue still gets respawns and nudges', () => {
      expect(starting(tick({ ...held, pause: { ...pause, allow: 1 } }).lines, 'respawn')).toEqual(['respawn 1 orphan']);
      expect(starting(tick({ ...held, pause: { ...pause, allow: 2 } }).lines, 'nudge')).toEqual(['nudge 2 idle 40m']);
    });

    it('allow lets one issue start and merge', () => {
      const { lines } = tick({ pause: { ...pause, allow: 9 }, queue: [issue(8), issue(9)] });
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 [] Issue 9']);
      expect(lines).toContain('wait pause main red');
    });

    it('prints wait full beside wait pause when every slot is held', () => {
      const { lines } = tick({ ...busySlots(5), pause: { ...pause, allow: 9 }, queue: [issue(9)] });
      expect(starting(lines, 'wait')).toEqual(['wait pause main red', 'wait full 5 of 5']);
      expect(starting(lines, 'candidate')).toEqual([]);
    });
  });

  describe('block', () => {
    const block = {
      time: new Date(now - 24 * 60 * minute).toISOString(),
      action: 'block',
      issue: null,
      reason: 'classifier refused a push',
      evidence: '',
    };

    it('prints only ask block for a block line of yesterday', () => {
      const { lines, log, marks } = tick({ ...busySlots(2), log: [block], queue: [issue(9)] });
      expect(lines).toEqual(['ask block classifier refused a push']);
      expect(log).toHaveLength(1);
      expect(marks).toEqual([]);
    });

    it('lifts the block after a later answer line', () => {
      const answer = { time: ago(1), action: 'answer', issue: null, reason: 'go on', evidence: '' };
      const { lines } = tick({ ...busySlots(2), log: [block, answer], queue: [issue(9)] });
      expect(starting(lines, 'ask block')).toEqual([]);
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 home #9 [] Issue 9']);
    });

    it('keeps the block after a later answer line of a worker', () => {
      const answer = { time: ago(1), action: 'answer', issue: 3, reason: 'answered', evidence: '' };
      expect(tick({ ...busySlots(2), log: [block, answer], queue: [issue(9)] }).lines).toEqual(['ask block classifier refused a push']);
    });
  });

  describe('next', () => {
    const pause = { at: ago(5), reason: 'main red' };
    const scopes = { 7: { scope: 's7', labels: [] }, 8: { scope: 's8', labels: [] }, 9: { scope: 's9', labels: [] } };
    const skip = { time: new Date(now + minute).toISOString(), action: 'skip', issue: 7, reason: 'same config file as #3', evidence: 'chore/3-x' };

    /** @param {string[]} lines */
    function firstCandidate(lines) {
      return Number(starting(lines, 'candidate ')[0]?.split(' ')[1]);
    }

    /** @param {Partial<TickState>} fields */
    function skipped(fields) {
      const first = tick(fields);
      return planTick(state({ ...fields, groups: first.groups ?? {}, pick: first.pick, log: [skip] }), config, now + 2 * minute);
    }

    it('names the held candidate with the hold rule and its group tag', () => {
      const plan = tick({ hold: { at: ago(10), issues: [9] }, queue: [issue(8), issue(9)], scopes });
      expect(plan.next).toEqual({ issue: 9, title: 'Issue 9', reason: null, rules: ['hold', 'home #9'] });
      expect(plan.next?.issue).toBe(firstCandidate(plan.lines));
    });

    it('names a queue entry with the queue rule', () => {
      const plan = tick({ queue: [issue(9), issue(7)], queued: [7], scopes });
      expect(plan.next).toEqual({ issue: 7, title: 'Issue 7', reason: null, rules: ['queue'] });
      expect(plan.next?.issue).toBe(firstCandidate(plan.lines));
    });

    it('names the issue a pause allows with the pause rule', () => {
      const plan = tick({ pause: { ...pause, allow: 9 }, queue: [issue(8), issue(9)] });
      expect(plan.next).toEqual({ issue: 9, title: 'Issue 9', reason: null, rules: ['pause'] });
      expect(plan.next?.issue).toBe(firstCandidate(plan.lines));
    });

    it('names a priority candidate with the priority rule', () => {
      const plan = tick({ queue: [issue(9), issue(8, ['urgent'])] });
      expect(plan.next).toEqual({ issue: 8, title: 'Issue 8', reason: null, rules: ['urgent'] });
    });

    it('lists every rule of a queued, held and pause-allowed issue in order', () => {
      const plan = tick({ hold: { at: ago(10), issues: [7] }, pause: { ...pause, allow: 7 }, queued: [7], queue: [issue(7, ['urgent'])], scopes });
      expect(plan.next).toEqual({ issue: 7, title: 'Issue 7', reason: null, rules: ['queue', 'urgent', 'pause', 'hold'] });
      expect(plan.next?.issue).toBe(firstCandidate(plan.lines));
    });

    it('gives a null title to a queue entry the state holds no title for', () => {
      const plan = tick({ queued: [7], scopes });
      expect(plan.next).toEqual({ issue: 7, title: null, reason: null, rules: ['queue'] });
    });

    it('names the first candidate after a kept line on a second tick', () => {
      const plan = skipped({ slots: [slot(3)], sessions: [own, session(3, 'busy')], queue: [issue(7), issue(8)], scopes });
      expect(starting(plan.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(plan.next).toEqual({ issue: 8, title: 'Issue 8', reason: null, rules: ['home #8'] });
      expect(plan.next?.issue).toBe(firstCandidate(plan.lines));
    });

    it('names the first candidate of a regrouped turn', () => {
      const group = { key: 'parent:60', name: 'Group parent:60' };
      const grouped = Object.fromEntries([7, 8, 9, 10].map((number) => [number, { scope: `s${number}`, labels: [], group }]));
      const plan = skipped({ ...busySlots(4), queue: [7, 8, 9, 10].map((number) => issue(number)), scopes: grouped });
      expect(plan.next).toEqual({ issue: 8, title: 'Issue 8', reason: null, rules: ['home #60'] });
      expect(plan.next?.issue).toBe(firstCandidate(plan.lines));
    });

    it('is empty with the full reason when every slot is held', () => {
      expect(tick({ ...busySlots(5), queue: [issue(9)] }).next).toEqual({ issue: null, title: null, reason: 'full 5 of 5' });
    });

    it('is empty with the stop reason under STOP', () => {
      expect(tick({ stop: { at: ago(5) }, queue: [issue(9)] }).next).toEqual({ issue: null, title: null, reason: 'stop' });
    });

    it('is empty with the pause reason when a pause allows nothing', () => {
      expect(tick({ pause, queue: [issue(9)] }).next).toEqual({ issue: null, title: null, reason: 'pause main red' });
    });

    it('joins the reasons of a pause and a full cap', () => {
      const plan = tick({ ...busySlots(5), pause: { ...pause, allow: 9 }, queue: [issue(9)] });
      expect(plan.next).toEqual({ issue: null, title: null, reason: 'pause main red, full 5 of 5' });
    });

    it('is empty with the first kept line when every candidate is kept', () => {
      const plan = skipped({ slots: [slot(3)], sessions: [own, session(3, 'busy')], queue: [issue(7)], scopes });
      expect(plan.next).toEqual({ issue: null, title: null, reason: 'kept 7 same config file as #3' });
    });

    it('is empty with no ready issue for an empty queue', () => {
      expect(tick({}).next).toEqual({ issue: null, title: null, reason: 'no ready issue' });
    });

    it('is empty with the block reason under an open block', () => {
      const block = { time: ago(60), action: 'block', issue: null, reason: 'classifier refused a push', evidence: '' };
      expect(tick({ log: [block], queue: [issue(9)] }).next).toEqual({ issue: null, title: null, reason: 'block classifier refused a push' });
    });

    const waitingCause = { number: 11, title: 'Issue 11', cause: 'label paused' };
    const blockedCause = { number: 12, title: 'Issue 12', cause: 'blocked by #13' };
    const exitCause = { number: 14, title: 'Issue 14', cause: 'exit checks before dependencies' };
    const causes = [waitingCause, blockedCause, exitCause];
    const stored = causes.map(({ number, title, cause }) => ({ issue: number, title, cause }));

    it('lists the skip causes in an empty next in order', () => {
      expect(tick({ skipped: causes }).next).toEqual({ issue: null, title: null, reason: 'no ready issue', skipped: stored });
    });

    it('lists the skip causes in an empty next of a full cap', () => {
      expect(tick({ ...busySlots(5), skipped: causes }).next).toEqual({ issue: null, title: null, reason: 'full 5 of 5', skipped: stored });
    });

    it('leaves out a skipped issue that holds a slot or is queued', () => {
      const held = { number: 3, title: 'Issue 3', cause: 'claimed' };
      const queuedEntry = { number: 7, title: 'Issue 7', cause: 'assigned' };
      const plan = tick({ ...busySlots(5), queued: [7], skipped: [held, waitingCause, queuedEntry, blockedCause] });
      expect(plan.next).toEqual({ issue: null, title: null, reason: 'full 5 of 5', skipped: stored.slice(0, 2) });
    });

    it('keeps slotCap + 2 skip causes', () => {
      const many = Array.from({ length: config.slotCap + 4 }, (_, index) => ({
        number: 100 + index,
        title: `Issue ${100 + index}`,
        cause: 'claimed',
      }));
      const plan = tick({ skipped: many });
      expect(plan.next?.issue).toBeNull();
      expect(plan.next && 'skipped' in plan.next ? plan.next.skipped.map((entry) => entry.issue) : []).toEqual(
        many.slice(0, config.slotCap + 2).map((entry) => entry.number),
      );
    });

    it('adds no skip causes when every entry is dropped', () => {
      expect(tick({ ...busySlots(5), skipped: [{ number: 3, title: 'Issue 3', cause: 'claimed' }] }).next).toEqual({
        issue: null,
        title: null,
        reason: 'full 5 of 5',
      });
    });

    it('adds no skip causes when a candidate exists', () => {
      const plan = tick({ queue: [issue(9)], skipped: causes });
      expect(plan.next?.issue).toBe(9);
      expect(plan.next).not.toHaveProperty('skipped');
    });

    it('stays undefined while the session state is unknown', () => {
      expect(tick({ sessions: [] }).next).toBeUndefined();
    });
  });

  it('opens a milestone with every slot held', () => {
    const { lines } = tick({ ...busySlots(5), closable: [{ argument: '10', title: 'Stage 10' }] });
    expect(starting(lines, 'open-milestone')).toEqual(['open-milestone 10 Stage 10']);
    expect(lines).toContain('wait full 5 of 5');
  });

  describe('milestone record', () => {
    const record = { name: 'close-10', milestone: 'Stage 10', at: ago(1) };
    const closable = [{ argument: '10', title: 'Stage 10' }];
    const closer = { pid: 60, cwd: mainRoot, sessionId: 'm1', name: 'close-10', status: 'idle' };

    it('prints no open-milestone and no close-tab while its live session works', () => {
      const { lines } = tick({ tabs: [record], closable, sessions: [own, closer] });
      expect(starting(lines, 'open-milestone')).toEqual([]);
      expect(starting(lines, 'close-tab')).toEqual([]);
      expect(starting(lines, 'work')).toEqual([]);
    });

    it('waits the grace before it closes a record without a session', () => {
      expect(starting(tick({ tabs: [record] }).lines, 'close-tab')).toEqual([]);
      expect(starting(tick({ tabs: [{ ...record, at: ago(6) }] }).lines, 'close-tab')).toEqual(['close-tab close-10 gone']);
    });

    it('closes a gone record of a milestone that is still closable', () => {
      expect(starting(tick({ tabs: [{ ...record, at: ago(6) }], closable }).lines, 'close-tab')).toEqual(['close-tab close-10 gone']);
    });
  });

  describe('push', () => {
    it('pushes nothing for a waiting slot session', () => {
      const sessions = [own, { ...session(3, 'busy'), status: 'waiting' }];
      const waiting = tick({ slots: [slot(3, { claimedAt: ago(60), heartbeat: ago(20) })], sessions, queue: [issue(9)] });
      expect(starting(waiting.lines, 'push')).toEqual([]);
      expect(waiting.marks).toEqual([]);
    });

    it('prints one proposal line per spell while slots are free and no issue is ready', () => {
      const time = new Date(now).toISOString();
      const first = tick();
      expect(starting(first.lines, 'push')).toEqual([]);
      expect(starting(first.lines, 'propose')).toEqual(['propose 5 free slots']);
      expect(first.log).toEqual([{ time, action: 'propose', issue: null, reason: '5 free slots', evidence: 'queue 0 issues' }]);
      expect(first.notices).toEqual({ proposal: time });
      const same = tick({ notices: first.notices, log: first.log });
      expect(same.lines.filter((line) => /^(push|propose) /.test(line))).toEqual([]);
      expect(same.notices).toEqual(first.notices);
      const ready = tick({ notices: first.notices, queue: [issue(9)] });
      expect(starting(ready.lines, 'propose')).toEqual([]);
      expect(ready.notices).toEqual({});
      expect(starting(tick({ notices: ready.notices }).lines, 'propose')).toEqual(['propose 5 free slots']);
    });

    it('prints the proposal line again after stallMinutes while the spell has no proposal', () => {
      const spell = ago(config.stallMinutes + 1);
      const notices = { proposal: spell };
      const logged = (/** @type {string} */ at) => ({ time: at, action: 'propose', issue: null, reason: '5 free slots', evidence: 'queue 0 issues' });
      const inside = tick({ notices, log: [logged(ago(config.stallMinutes - 1))] });
      expect(starting(inside.lines, 'propose')).toEqual([]);
      expect(inside.log).toEqual([]);
      const after = tick({ notices, log: [logged(spell)] });
      expect(starting(after.lines, 'propose')).toEqual(['propose 5 free slots']);
      expect(after.log).toEqual([logged(new Date(now).toISOString())]);
      expect(after.notices).toEqual(notices);
      const earlier = { time: ago(config.stallMinutes + 5), action: 'proposal', issue: null, reason: 'r', evidence: 'old spell' };
      expect(starting(tick({ notices, log: [earlier, logged(spell)] }).lines, 'propose')).toEqual(['propose 5 free slots']);
      for (const action of ['proposal', 'propose-refused']) {
        const answered = tick({
          notices,
          log: [logged(spell), { time: ago(config.stallMinutes), action, issue: null, reason: 'r', evidence: spell }],
        });
        expect(starting(answered.lines, 'propose')).toEqual([]);
        expect(answered.log).toEqual([]);
      }
    });

    it('prints no proposal line under a stop, a pause or a hold', () => {
      /** @type {Partial<TickState>[]} */
      const cases = [
        { stop: { at: ago(1) } },
        { pause: { at: ago(5), reason: 'main red' } },
        { hold: { at: ago(10), issues: [9] }, scopes: { 9: { scope: 's9', labels: [] } } },
      ];
      for (const fields of cases) {
        const plan = tick(fields);
        expect(starting(plan.lines, 'propose')).toEqual([]);
        expect(plan.notices.proposal).toBeUndefined();
      }
    });

    it('drops the old empty-queue notice', () => {
      const old = /** @type {import('./tick.mjs').Notices} */ (/** @type {unknown} */ ({ emptyQueue: true }));
      expect(tick({ notices: old, queue: [issue(9)] }).notices).toEqual({});
      expect(tick({ notices: old }).notices).toEqual({ proposal: new Date(now).toISOString() });
    });

    describe('skipped candidates', () => {
      const slotTree = `${mainRoot}/.claude/worktrees/chore+3-x`;
      const busy = { slots: [slot(3)], sessions: [own, session(3, 'busy')] };
      const iso = (/** @type {number} */ at) => new Date(at).toISOString();
      const skipOf = (/** @type {number} */ number, /** @type {string} */ time, reason = 'same config file as #3') => ({
        time,
        action: 'skip',
        issue: number,
        reason,
        evidence: 'chore/3-x',
      });

      it('prints the proposal line with each skip when a free slot has only skipped candidates', () => {
        const fields = { ...busy, queue: [issue(7), issue(8)] };
        const first = tick(fields);
        const skips = [skipOf(7, iso(now + minute)), skipOf(8, iso(now + minute), 'same build step as #3')];
        const later = now + 2 * minute;
        const plan = planTick(
          state({ ...fields, notices: first.notices, groups: first.groups ?? {}, pick: first.pick, log: [...first.log, ...skips] }),
          config,
          later,
        );
        expect(starting(plan.lines, 'kept')).toEqual(['kept 7 same config file as #3', 'kept 8 same build step as #3']);
        expect(starting(plan.lines, 'propose')).toEqual([
          'propose 4 free slots | skipped #7 same config file as #3 | skipped #8 same build step as #3',
        ]);
        expect(plan.log.filter((entry) => entry.action === 'propose')).toEqual([
          {
            time: iso(later),
            action: 'propose',
            issue: null,
            reason: '4 free slots | skipped #7 same config file as #3 | skipped #8 same build step as #3',
            evidence: 'queue 2 issues',
          },
        ]);
        expect(plan.notices).toEqual({ proposal: iso(later), ownerQueue: {} });
      });

      it('keeps one proposal spell while each wake resets the pick of a skipped issue', () => {
        const fields = { ...busy, queue: [issue(7)] };
        const first = tick({ ...fields, trees: { [slotTree]: 't1' } });
        const log1 = [...first.log, skipOf(7, iso(now + minute))];
        const second = planTick(
          state({ ...fields, trees: { [slotTree]: 't2' }, notices: first.notices, groups: first.groups ?? {}, pick: first.pick, log: log1 }),
          config,
          now + 2 * minute,
        );
        const log2 = [...log1, ...second.log, skipOf(7, iso(now + 3 * minute))];
        const third = planTick(
          state({ ...fields, trees: { [slotTree]: 't3' }, notices: second.notices, groups: second.groups ?? {}, pick: second.pick, log: log2 }),
          config,
          now + 4 * minute,
        );
        const plans = [first, second, third];
        expect(plans.map((plan) => starting(plan.lines, 'candidate'))).toEqual(plans.map(() => ['candidate 7 home #7 [] Issue 7']));
        expect(plans.flatMap((plan) => starting(plan.lines, 'propose'))).toEqual(['propose 4 free slots | skipped #7 same config file as #3']);
        expect(starting(second.lines, 'propose')).toHaveLength(1);
        expect(second.notices).toEqual({ proposal: iso(now + 2 * minute), ownerQueue: {} });
        expect(third.notices).toEqual(second.notices);
      });

      it('keeps the open spell and prints the candidate again after its skip expires', () => {
        const fields = { ...busy, queue: [issue(7)] };
        const first = tick(fields);
        const pick = { .../** @type {import('./tick.mjs').PickKey} */ (first.pick), at: ago(40) };
        const log = [
          skipOf(7, ago(36)),
          { time: ago(35), action: 'propose', issue: null, reason: '4 free slots | skipped #7 same config file as #3', evidence: 'queue 1 issues' },
          { time: ago(34), action: 'proposal', issue: null, reason: 'value #7 r', evidence: ago(35) },
        ];
        const plan = tick({ ...fields, slots: [slot(3, { claimedAt: ago(40) })], notices: { proposal: ago(35) }, pick, log });
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
        expect(starting(plan.lines, 'propose')).toEqual([]);
        expect(plan.log.filter((entry) => entry.action === 'pick-reset')).toEqual([]);
        expect(plan.notices).toEqual({ proposal: ago(35) });
      });

      it('ends the spell when a slot record is claimed after the spell start', () => {
        const log = [
          skipOf(7, ago(36)),
          { time: ago(35), action: 'propose', issue: null, reason: '4 free slots | skipped #7 same config file as #3', evidence: 'queue 1 issues' },
          { time: ago(34), action: 'proposal', issue: null, reason: 'value #7 r', evidence: ago(35) },
        ];
        const started = tick({
          slots: [slot(3, { claimedAt: ago(40) }), slot(7, { claimedAt: ago(2) })],
          sessions: [own, session(3, 'busy'), session(7, 'busy')],
          notices: { proposal: ago(35) },
          log,
        });
        expect(starting(started.lines, 'propose')).toEqual([]);
        expect(started.notices).toEqual({});
        const empty = tick({ slots: [slot(3, { claimedAt: ago(40) })], sessions: [own, session(3, 'busy')], notices: started.notices, log });
        expect(starting(empty.lines, 'propose')).toEqual(['propose 4 free slots']);
      });

      for (const action of ['start', 'resume-claim']) {
        const answered = [
          skipOf(7, ago(36)),
          { time: ago(35), action: 'propose', issue: null, reason: '4 free slots | skipped #7 same config file as #3', evidence: 'queue 1 issues' },
          { time: ago(34), action: 'proposal', issue: null, reason: 'value #7 r', evidence: ago(35) },
        ];
        const idle = { ...busy, slots: [slot(3, { claimedAt: ago(40) })], notices: { proposal: ago(35) } };
        const entry = (/** @type {string} */ time) => ({ time, action, issue: 7, reason: 'chore/7-x', evidence: '-' });

        it(`ends the spell when a ${action} log entry follows the spell start and its slot is gone`, () => {
          const log = [...answered, entry(ago(2))];
          const ended = tick({ ...idle, log });
          expect(starting(ended.lines, 'propose')).toEqual([]);
          expect(ended.notices).toEqual({});
          const next = tick({ ...idle, notices: ended.notices, log });
          expect(starting(next.lines, 'propose')).toEqual(['propose 4 free slots']);
          const kept = tick({ ...idle, notices: next.notices, log: [...log, ...next.log] });
          expect(starting(kept.lines, 'propose')).toEqual([]);
          expect(kept.notices).toEqual(next.notices);
        });

        it(`keeps the spell when a ${action} log entry precedes the spell start`, () => {
          const plan = tick({ ...idle, log: [...answered, entry(ago(36))] });
          expect(starting(plan.lines, 'propose')).toEqual([]);
          expect(plan.notices).toEqual({ proposal: ago(35) });
        });
      }

      it('ends the spell when an unskipped issue is ready beside a skipped one', () => {
        const plan = tick({
          ...busy,
          slots: [slot(3, { claimedAt: ago(40) })],
          queue: [issue(7), issue(8)],
          notices: { proposal: ago(5) },
          log: [skipOf(7, ago(1))],
        });
        expect(starting(plan.lines, 'propose')).toEqual([]);
        expect(plan.notices).toEqual({});
      });
    });

    it('skips claimed issues and issues that wait for the owner or a blocker', () => {
      const queue = [issue(1), issue(8, ['asks']), issue(9, ['paused']), issue(10)];
      const { lines } = tick({ slots: [slot(1)], sessions: [own, session(1, 'busy')], queue });
      expect(starting(lines, 'candidate')).toEqual(['candidate 10 home #10 [] Issue 10']);
    });

    it('pushes a login that expires within loginWarnHours once', () => {
      const soon = new Date(now + 23 * 60 * minute).toISOString();
      const first = tick({ loginExpiresAt: soon, queue: [issue(9)] });
      expect(starting(first.lines, 'push')).toEqual([`push login expires at ${soon}`]);
      expect(starting(tick({ loginExpiresAt: soon, queue: [issue(9)], notices: first.notices }).lines, 'push')).toEqual([]);
      const later = new Date(now + 25 * 60 * minute).toISOString();
      expect(starting(tick({ loginExpiresAt: later, queue: [issue(9)] }).lines, 'push')).toEqual([]);
    });
  });

  describe('owner blockers', () => {
    /**
     * @param {Record<number, number[]>} blockers
     * @param {Record<number, string[]>} [labels]
     */
    function open(blockers, labels = {}) {
      return Object.fromEntries(
        Object.entries(blockers).map(([number, blockedBy]) => [
          number,
          { title: `Issue ${number}`, scope: `s${number}`, labels: labels[Number(number)] ?? [], blockedBy },
        ]),
      );
    }

    it('lists an assigned issue with every issue it blocks through a chain', () => {
      const scopes = open({ 11: [], 12: [11], 13: [12], 14: [11] });
      expect(tick({ scopes, assigned: [11] }).owner).toEqual([{ issue: 11, title: 'Issue 11', blocks: [12, 13, 14] }]);
    });

    const stepsConfig = { ...config, labels: { ...config.labels, ownerSteps: 'by-hand' } };

    it('lists an owner steps issue with no open blocker and leaves out a blocked, a parked and a slot one', () => {
      const scopes = open(
        { 11: [], 12: [30], 13: [], 14: [], 30: [] },
        { 11: ['by-hand'], 12: ['by-hand'], 13: ['by-hand', config.labels.parked], 14: ['by-hand'] },
      );
      const plan = planTick(state({ slots: [slot(14)], sessions: [own, session(14, 'busy')], scopes }), stepsConfig, now);
      expect(plan.owner).toEqual([{ issue: 11, title: 'Issue 11', blocks: [] }]);
    });

    it('counts a question issue with and without a slot', () => {
      const scopes = open({ 3: [], 12: [] }, { 3: [config.labels.question], 12: [config.labels.question] });
      const plan = tick({ slots: [slot(3)], sessions: [own, session(3, 'busy')], scopes });
      expect(plan.owner).toEqual([
        { issue: 3, title: 'Issue 3', blocks: [] },
        { issue: 12, title: 'Issue 12', blocks: [] },
      ]);
    });

    it('counts an assigned issue with no slot that blocks nothing and leaves out an assigned slot issue', () => {
      const plan = tick({ slots: [slot(3)], sessions: [own, session(3, 'busy')], scopes: open({ 3: [], 13: [] }), assigned: [3, 13] });
      expect(plan.owner).toEqual([{ issue: 13, title: 'Issue 13', blocks: [] }]);
    });

    it('leaves out a parked issue also when it is assigned, asks a question or blocks others', () => {
      const { parked, question } = config.labels;
      const scopes = open({ 11: [], 12: [], 13: [], 21: [11] }, { 11: [parked], 12: [parked, question], 13: [parked] });
      expect(tick({ scopes, assigned: [13] }).owner).toEqual([]);
    });

    it('adds no owner steps issue without the owner steps label key and keeps the owner actions', () => {
      const scopes = open({ 11: [], 12: [], 13: [] }, { 11: ['by-hand'], 12: [config.labels.question] });
      expect(tick({ scopes, assigned: [13] }).owner).toEqual([
        { issue: 12, title: 'Issue 12', blocks: [] },
        { issue: 13, title: 'Issue 13', blocks: [] },
      ]);
    });

    it('sorts by the count of blocked issues, then by number, and ends a cycle', () => {
      const scopes = open({ 10: [], 11: [], 12: [11, 13], 13: [12], 15: [], 16: [15], 17: [15], 18: [], 19: [18] });
      expect(tick({ scopes, assigned: [10, 18, 11, 15] }).owner).toEqual([
        { issue: 11, title: 'Issue 11', blocks: [12, 13] },
        { issue: 15, title: 'Issue 15', blocks: [16, 17] },
        { issue: 18, title: 'Issue 18', blocks: [19] },
        { issue: 10, title: 'Issue 10', blocks: [] },
      ]);
    });

    it('gives no owner list under an open block', () => {
      const log = [{ time: ago(1), action: 'block', issue: null, reason: 'main red', evidence: '-' }];
      expect(tick({ scopes: open({ 11: [], 12: [11] }), assigned: [11], log }).owner).toBeUndefined();
    });

    it('lists each open issue with the parked label by number', () => {
      const { parked } = config.labels;
      const scopes = open({ 14: [], 11: [], 12: [], 21: [11] }, { 14: [parked, 'by-hand'], 11: [parked], 12: [config.labels.question] });
      expect(planTick(state({ scopes, assigned: [11] }), stepsConfig, now).parked).toEqual([
        { issue: 11, title: 'Issue 11' },
        { issue: 14, title: 'Issue 14' },
      ]);
    });

    it('gives an empty parked list without a parked issue', () => {
      expect(tick({ scopes: open({ 11: [] }, { 11: [config.labels.question] }) }).parked).toEqual([]);
    });

    it('gives no parked list under an open block', () => {
      const log = [{ time: ago(1), action: 'block', issue: null, reason: 'main red', evidence: '-' }];
      expect(tick({ scopes: open({ 11: [] }, { 11: [config.labels.parked] }), log }).parked).toBeUndefined();
    });
  });

  describe('stage planning', () => {
    const planConfig = parseConfig(JSON.stringify({ ...fixture, labels: { ...fixture.labels, planning: 'plan-label' } }), 'fixture.json');
    const steps = [{ step: 'spec', milestone: 'Stage 9' }];
    const asked = { question: '{"questions":[]}', questionAt: ago(1) };
    /** @param {number[]} numbers */
    function titled(numbers) {
      return Object.fromEntries(numbers.map((number) => [number, { title: `Issue ${number}`, scope: `s${number}`, labels: [] }]));
    }

    it('prints a plan line with a free slot', () => {
      expect(starting(tick({ planning: steps }).lines, 'plan ')).toEqual(['plan spec Stage 9']);
    });

    it('prints the plan lines right after the open-milestone lines', () => {
      const planning = [...steps, { step: 'issues', milestone: 'Stage 10' }];
      const { lines } = tick({ planning, closable: [{ argument: '8', title: 'Stage 8' }], queue: [issue(9)] });
      const at = lines.indexOf('open-milestone 8 Stage 8');
      expect(lines.slice(at, at + 4)).toEqual([
        'open-milestone 8 Stage 8',
        'plan spec Stage 9',
        'plan issues Stage 10',
        'candidate 9 home #9 [] Issue 9',
      ]);
    });

    it('prints no plan line under a stop, a pause or a hold', () => {
      /** @type {Partial<TickState>[]} */
      const cases = [
        { stop: { at: ago(1) } },
        { pause: { at: ago(5), reason: 'main red' } },
        { hold: { at: ago(10), issues: [9] }, scopes: { 9: { scope: 's9', labels: [] } } },
      ];
      for (const fields of cases) expect(starting(tick({ ...fields, planning: steps }).lines, 'plan ')).toEqual([]);
    });

    it('prints the candidate line of a queue entry with the planning label in brackets', () => {
      const { lines } = planTick(state({ queue: [issue(9, ['plan-label'])] }), planConfig, now);
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 home #9 [plan-label] Issue 9']);
    });

    it('gives one approval per planning slot with a stored question, by issue number', () => {
      const plan = planTick(
        state({
          slots: [slot(7, asked), slot(5, asked), slot(6), slot(8, asked)],
          sessions: [own, ...[5, 6, 7, 8].map((number) => session(number, 'idle'))],
          labels: { 5: ['plan-label'], 6: ['plan-label'], 7: ['urgent', 'plan-label'], 8: [] },
          scopes: titled([5, 6, 7, 8]),
        }),
        planConfig,
        now,
      );
      expect(plan.approvals).toEqual([
        { issue: 5, title: 'Issue 5' },
        { issue: 7, title: 'Issue 7' },
      ]);
    });

    it('gives no approval without the planning label key', () => {
      const plan = tick({ slots: [slot(5, asked)], sessions: [own, session(5, 'idle')], labels: { 5: ['plan-label'] }, scopes: titled([5]) });
      expect(plan.approvals).toEqual([]);
    });

    it('gives no approval list under an open block', () => {
      const log = [{ time: ago(1), action: 'block', issue: null, reason: 'main red', evidence: '-' }];
      const plan = planTick(state({ slots: [slot(5, asked)], labels: { 5: ['plan-label'] }, scopes: titled([5]), log }), planConfig, now);
      expect(plan.approvals).toBeUndefined();
    });

    it('lists the title of an owner action, an approval and a parked issue without its line break', () => {
      const plan = planTick(
        state({
          slots: [slot(5, asked)],
          sessions: [own, session(5, 'idle')],
          labels: { 5: ['plan-label'] },
          scopes: {
            5: { title: 'x\ny', scope: 's5', labels: [] },
            11: { title: 'x\r\ny', scope: 's11', labels: [] },
            12: { title: 'x\u2028y', scope: 's12', labels: [planConfig.labels.parked] },
          },
          assigned: [11],
        }),
        planConfig,
        now,
      );
      expect(plan.approvals).toEqual([{ issue: 5, title: 'x y' }]);
      expect(plan.owner).toEqual([{ issue: 11, title: 'x y', blocks: [] }]);
      expect(plan.parked).toEqual([{ issue: 12, title: 'x y' }]);
    });
  });

  describe('owner queue', () => {
    const queueConfig = parseConfig(
      JSON.stringify({
        ...fixture,
        labels: { ...fixture.labels, planning: 'plan-label', ownerSteps: 'by-hand' },
        ownerQueue: { deployWorkflow: 'ship-flow' },
      }),
      'fixture.json',
    );
    const hour = 60 * minute;
    /** @param {number} hours */
    const hoursAgo = (hours) => new Date(now - hours * hour).toISOString();
    const asked = { question: '{"questions":[]}', questionAt: hoursAgo(3) };

    /**
     * @param {number} number
     * @param {string} branch
     * @param {number} hours
     * @param {Partial<import('./adapters/index.mjs').PullRequest>} [fields]
     */
    const pullRequest = (number, branch, hours, fields = {}) => ({
      number,
      title: `PR ${number}`,
      headRefName: branch,
      createdAt: hoursAgo(hours),
      failedChecks: [],
      unfinished: false,
      isCrossRepository: false,
      ...fields,
    });
    const red = { failedChecks: ['check', 'e2e'] };

    /**
     * @param {number} id
     * @param {number} hours
     * @param {Partial<import('./adapters/index.mjs').WorkflowRun>} [fields]
     */
    const run = (id, hours, fields = {}) => ({
      id,
      attempt: 1,
      status: 'completed',
      createdAt: hoursAgo(hours),
      workflowName: 'Ship',
      ...fields,
    });

    /**
     * @param {import('./adapters/index.mjs').WorkflowRun[]} runs
     * @param {Record<string, Record<string, string>>} [fresh]
     * @param {Record<number, { attempt: number, jobs: Record<string, string> }>} [recheck]
     */
    const deploy = (runs, fresh = {}, recheck = {}) => ({ runs, fresh, recheck });

    /**
     * @param {Partial<TickState>} fields
     * @param {import('./config.mjs').FlowConfig} [used]
     */
    const queueTick = (fields, used = queueConfig) => planTick(state(fields), used, now);

    /** @param {number[]} numbers */
    function titled(numbers, labels = /** @type {Record<number, string[]>} */ ({})) {
      return Object.fromEntries(numbers.map((number) => [number, { title: `Issue ${number}`, scope: `s${number}`, labels: labels[number] ?? [] }]));
    }

    const failing = deploy([run(10, 2)], { '10:1': { ship: 'failure', lint: 'success' } });

    it('lists an owner steps issue, an old unowned pull request and a failed job in the queue order', () => {
      const plan = queueTick({
        scopes: titled([11], { 11: ['by-hand'] }),
        pullRequests: [pullRequest(40, 'feat/lonely', 25)],
        deploy: failing,
      });
      expect(plan.ownerQueue).toEqual([
        { kind: 'deploy', key: 'deploy:ship', number: null, since: hoursAgo(2), blocks: 0, action: 'job ship failed in run 10 of Ship' },
        { kind: 'pr', key: '#40', number: 40, since: hoursAgo(25), blocks: 0, action: 'merge or close the PR: PR 40' },
        { kind: 'action', key: '#11', number: 11, since: new Date(now).toISOString(), blocks: 0, action: 'do the owner steps: Issue 11' },
      ]);
    });

    it('words an owner action by its cause', () => {
      const scopes = titled([11, 12, 13], { 11: ['by-hand'], 12: [queueConfig.labels.question] });
      const plan = queueTick({ scopes, assigned: [13] });
      expect(plan.ownerQueue?.map((entry) => entry.action)).toEqual([
        'do the owner steps: Issue 11',
        'answer the question: Issue 12',
        'assigned with no slot: Issue 13',
      ]);
    });

    /**
     * @param {number[]} blockedBy
     * @param {string[]} [labels]
     */
    const blockedScope = (blockedBy, labels = []) => ({ 11: { title: 'Issue 11', scope: 's11', labels, blockedBy } });

    it('lists an assigned issue once its open blocker closes', () => {
      const blocked = queueTick({ scopes: blockedScope([30]), assigned: [11] });
      expect(blocked.ownerQueue).toEqual([]);
      expect(blocked.owner).toEqual([]);
      const open = queueTick({ scopes: blockedScope([]), assigned: [11] });
      expect(open.ownerQueue?.map((entry) => entry.key)).toEqual(['#11']);
      expect(open.owner).toEqual([{ issue: 11, title: 'Issue 11', blocks: [] }]);
    });

    it('keeps an assigned question issue with an open blocker', () => {
      const plan = queueTick({ scopes: blockedScope([30], [queueConfig.labels.question]), assigned: [11] });
      expect(plan.ownerQueue?.map((entry) => entry.action)).toEqual(['answer the question: Issue 11']);
    });

    it('leaves out a pull request younger than the wait and one on a slot branch', () => {
      const plan = queueTick({
        slots: [slot(5, { branch: 'chore/5-x' })],
        sessions: [own, session(5, 'busy')],
        pullRequests: [pullRequest(40, 'feat/new', 23), pullRequest(41, 'chore/5-x', 30), pullRequest(42, 'feat/old', 25)],
      });
      expect(plan.ownerQueue?.map((entry) => entry.number)).toEqual([42]);
    });

    it('names a pull request of a fork without its title', () => {
      const plan = queueTick({ pullRequests: [pullRequest(40, 'feat/lonely', 25, { isCrossRepository: true, title: 'Any' })] });
      expect(plan.ownerQueue).toEqual([
        { kind: 'pr', key: '#40', number: 40, since: hoursAgo(25), blocks: 0, action: 'review or close the PR of a fork' },
      ]);
    });

    it('lists a pull request of a fork on the branch of a slot', () => {
      const onSlotBranch = (/** @type {boolean} */ isCrossRepository) =>
        queueTick({
          slots: [slot(5, { branch: 'chore/5-x' })],
          sessions: [own, session(5, 'busy')],
          pullRequests: [pullRequest(41, 'chore/5-x', 30, { isCrossRepository })],
        }).ownerQueue?.map(({ kind, number }) => [kind, number]);
      expect(onSlotBranch(true)).toEqual([['pr', 41]]);
      expect(onSlotBranch(false)).toEqual([]);
    });

    it('leaves out a pull request of a fork younger than the wait', () => {
      const plan = queueTick({ pullRequests: [pullRequest(40, 'feat/new', 23, { isCrossRepository: true })] });
      expect(plan.ownerQueue).toEqual([]);
    });

    it('holds a pull request with a failed check out of the queue and names its failed checks', () => {
      const plan = queueTick({ pullRequests: [pullRequest(40, 'feat/lonely', 25, red)], notices: { ownerQueue: { '#40': hoursAgo(5) } } });
      expect(plan.ownerQueue).toEqual([]);
      expect(plan.notices.ownerQueue).toEqual({});
      expect(plan.failedPulls).toEqual([{ number: 40, title: 'PR 40', checks: ['check', 'e2e'] }]);
    });

    it('names a failed pull request and its failed checks without a line break', () => {
      const plan = queueTick({
        pullRequests: [pullRequest(40, 'feat/lonely', 25, { title: 'PR\n40', failedChecks: ['check\r\none', 'e2e\u2028two'] })],
      });
      expect(plan.failedPulls).toEqual([{ number: 40, title: 'PR 40', checks: ['check one', 'e2e two'] }]);
    });

    it('names a failed pull request of a fork by a fixed title and the count of its failed checks', () => {
      const plan = queueTick({
        pullRequests: [pullRequest(40, 'feat/lonely', 25, { isCrossRepository: true, title: 'Any', failedChecks: ['one', 'two'] })],
      });
      expect(plan.ownerQueue).toEqual([]);
      expect(plan.failedPulls).toEqual([{ number: 40, title: 'PR of a fork', checks: ['2'] }]);
    });

    it('names no failed pull request of a slot branch or younger than the wait', () => {
      const plan = queueTick({
        slots: [slot(5, { branch: 'chore/5-x' })],
        sessions: [own, session(5, 'busy')],
        pullRequests: [pullRequest(40, 'feat/new', 23, red), pullRequest(41, 'chore/5-x', 30, red)],
      });
      expect(plan.failedPulls).toEqual([]);
    });

    it('keeps one entry for an issue that is an approval, a stored question and a question issue', () => {
      const scopes = titled([5, 6], { 5: [queueConfig.labels.question], 6: [] });
      const plan = queueTick({
        slots: [slot(5, asked), slot(6, asked)],
        sessions: [own, session(5, 'idle'), session(6, 'idle')],
        labels: { 5: ['plan-label'], 6: [] },
        scopes,
      });
      expect(plan.ownerQueue).toEqual([
        { kind: 'approval', key: '#5', number: 5, since: asked.questionAt, blocks: 0, action: 'approve the draft: Issue 5' },
        { kind: 'question', key: '#6', number: 6, since: asked.questionAt, blocks: 0, action: 'answer the stored question: Issue 6' },
      ]);
    });

    it('takes the time of an unanswered question from the first sighting when the slot has no question time', () => {
      const { questionAt: _questionAt, ...bare } = asked;
      const seen = hoursAgo(4);
      const plan = queueTick({
        slots: [slot(6, bare)],
        sessions: [own, session(6, 'idle')],
        scopes: titled([6]),
        notices: { ownerQueue: { '#6': seen } },
      });
      expect(plan.ownerQueue?.map((entry) => entry.since)).toEqual([seen]);
    });

    it('sorts by the count of blocked issues, then by the oldest time', () => {
      const scopes = {
        11: { title: 'Issue 11', scope: 's11', labels: [] },
        12: { title: 'Issue 12', scope: 's12', labels: [], blockedBy: [11] },
        13: { title: 'Issue 13', scope: 's13', labels: [] },
        14: { title: 'Issue 14', scope: 's14', labels: [] },
      };
      const plan = queueTick({
        scopes,
        assigned: [11, 13, 14],
        notices: { ownerQueue: { '#13': hoursAgo(5), '#14': hoursAgo(9) } },
      });
      expect(plan.ownerQueue?.map((entry) => [entry.number, entry.blocks])).toEqual([
        [11, 1],
        [14, 0],
        [13, 0],
      ]);
    });

    it('stores the first sighting of each entry and drops an entry that left the queue', () => {
      const first = queueTick({ scopes: titled([11, 12]), assigned: [11, 12], notices: { ownerQueue: { '#12': hoursAgo(5), '#99': hoursAgo(7) } } });
      expect(first.notices.ownerQueue).toEqual({ '#11': new Date(now).toISOString(), '#12': hoursAgo(5) });
    });

    it('stores an empty first sighting map for an empty queue', () => {
      expect(queueTick({}).notices.ownerQueue).toEqual({});
    });

    it('keeps the stored queue under an open block and an unknown session state', () => {
      const log = [{ time: ago(1), action: 'block', issue: null, reason: 'main red', evidence: '-' }];
      const blocked = queueTick({ scopes: titled([11]), assigned: [11], log });
      expect(blocked.ownerQueue).toBeUndefined();
      expect(queueTick({ scopes: titled([11]), assigned: [11], sessions: undefined }).ownerQueue).toBeUndefined();
    });

    describe('deploy failures', () => {
      /**
       * @param {Partial<TickState>} fields
       * @param {ReturnType<typeof deploy>} reads
       */
      const withRuns = (fields, reads) => queueTick({ ...fields, deploy: reads });
      const failed = () => withRuns({}, failing);

      it('stores the failed job and the cache of the read run', () => {
        const plan = failed();
        expect(plan.notices.runs).toEqual({ '10:1': { ship: 'failure', lint: 'success' } });
        expect(plan.notices.deployFailures).toEqual({
          ship: { id: 10, attempt: 1, createdAt: hoursAgo(2), workflowName: 'Ship' },
        });
      });

      it('keeps the failure for a later run that skips the job and after the failed run left the window', () => {
        const skipped = withRuns({ notices: failed().notices }, deploy([run(11, 1), run(10, 2)], { '11:1': { ship: 'skipped', lint: 'success' } }));
        expect(skipped.ownerQueue?.map((entry) => entry.key)).toEqual(['deploy:ship']);
        const left = withRuns({ notices: skipped.notices }, deploy([run(11, 1)]));
        expect(left.ownerQueue?.map((entry) => entry.key)).toEqual(['deploy:ship']);
        expect(left.notices.runs).toEqual({ '11:1': { ship: 'skipped', lint: 'success' } });
      });

      it('clears the failure when a later run completes the job with success', () => {
        const plan = withRuns({ notices: failed().notices }, deploy([run(11, 1), run(10, 2)], { '11:1': { ship: 'success' } }));
        expect(plan.ownerQueue).toEqual([]);
        expect(plan.notices.deployFailures).toEqual({});
      });

      it('clears the failure when a second attempt of the failed run succeeds', () => {
        const plan = withRuns({ notices: failed().notices }, deploy([run(10, 2, { attempt: 2 })], { '10:2': { ship: 'success', lint: 'success' } }));
        expect(plan.ownerQueue).toEqual([]);
        expect(plan.notices.runs).toEqual({ '10:2': { ship: 'success', lint: 'success' } });
      });

      it('keeps the failure when the second attempt fails again', () => {
        const plan = withRuns({ notices: failed().notices }, deploy([run(10, 2, { attempt: 2 })], { '10:2': { ship: 'failure' } }));
        expect(plan.ownerQueue?.map((entry) => entry.since)).toEqual([hoursAgo(2)]);
      });

      it('clears the failure of a run outside the window when its re-run now has success', () => {
        const later = Array.from({ length: 20 }, (_, index) => run(100 + index, 1));
        const plan = withRuns({ notices: failed().notices }, deploy(later, {}, { 10: { attempt: 2, jobs: { ship: 'success', lint: 'success' } } }));
        expect(plan.ownerQueue).toEqual([]);
      });

      it('keeps the failure of a run outside the window while the re-read still shows it failed', () => {
        const later = Array.from({ length: 20 }, (_, index) => run(100 + index, 1));
        const plan = withRuns({ notices: failed().notices }, deploy(later, {}, { 10: { attempt: 2, jobs: { ship: 'failure' } } }));
        expect(plan.ownerQueue?.map((entry) => entry.key)).toEqual(['deploy:ship']);
      });

      it('applies a success of a later cached run to a failure that was read afterwards', () => {
        const runs = [run(12, 1), run(11, 2)];
        const notices = { runs: { '12:1': { ship: 'success' } } };
        const plan = withRuns({ notices }, deploy(runs, { '11:1': { ship: 'failure' } }));
        expect(plan.ownerQueue).toEqual([]);
      });

      it('ignores an unfinished run and keeps no failure for it', () => {
        const plan = withRuns({}, deploy([run(10, 0, { status: 'in_progress' })]));
        expect(plan.ownerQueue).toEqual([]);
        expect(plan.notices.runs).toEqual({});
      });

      it('reads no deploy facts and stores no deploy notices without the workflow key', () => {
        const plan = queueTick({ notices: failed().notices }, config);
        expect(plan.notices).not.toHaveProperty('runs');
        expect(plan.notices).not.toHaveProperty('deployFailures');
        expect(plan.ownerQueue).toEqual([]);
      });
    });

    describe('pushes', () => {
      const withHour = (/** @type {number} */ digestHour) =>
        parseConfig(
          JSON.stringify({
            ...fixture,
            labels: { ...fixture.labels, planning: 'plan-label', ownerSteps: 'by-hand' },
            cost: { timeZone: 'Europe/Berlin' },
            ownerQueue: { digestHour },
          }),
          'fixture.json',
        );
      const quietConfig = withHour(13);
      const digestConfig = withHour(9);
      const berlin = (/** @type {string} */ time) => Date.parse(`${time}+01:00`);

      /**
       * @param {Partial<TickState>} fields
       * @param {number} [at]
       * @param {import('./config.mjs').FlowConfig} [used]
       */
      const pushTick = (fields, at = now, used = quietConfig) => planTick(state(fields), used, at);

      /** @param {import('./tick.mjs').TickPlan} plan */
      const ownerPushes = (plan) => plan.lines.filter((line) => line.startsWith('push owner'));

      it('stores every entry of a first tick and pushes none', () => {
        const plan = pushTick({ scopes: titled([11]), assigned: [11], pullRequests: [pullRequest(40, 'feat/lonely', 25)] });
        expect(ownerPushes(plan)).toEqual([]);
        expect(Object.keys(plan.notices.ownerQueue ?? {})).toEqual(['#11', '#40']);
      });

      it('pushes one line for each new entry and none for the same entries on the next tick', () => {
        const first = pushTick({ scopes: titled([11]), assigned: [11], pullRequests: [pullRequest(40, 'feat/lonely', 25)] });
        const second = pushTick({
          scopes: titled([11, 12]),
          assigned: [11, 12],
          pullRequests: [pullRequest(40, 'feat/lonely', 25), pullRequest(41, 'feat/other', 25)],
          notices: first.notices,
        });
        expect(ownerPushes(second)).toEqual([
          'push owner pr #41 25h blocks 0 merge or close the PR: PR 41',
          'push owner action #12 0m blocks 0 assigned with no slot: Issue 12',
        ]);
        expect(second.log.filter((entry) => entry.action === 'push').map((entry) => [entry.issue, entry.reason])).toEqual([
          [41, 'owner pr #41 25h blocks 0 merge or close the PR: PR 41'],
          [12, 'owner action #12 0m blocks 0 assigned with no slot: Issue 12'],
        ]);
        const third = pushTick({
          scopes: titled([11, 12]),
          assigned: [11, 12],
          pullRequests: [pullRequest(40, 'feat/lonely', 25), pullRequest(41, 'feat/other', 25)],
          notices: second.notices,
        });
        expect(ownerPushes(third)).toEqual([]);
        expect(third.log.filter((entry) => entry.action === 'push')).toEqual([]);
      });

      const splitTitle = (/** @type {string} */ separator) =>
        pushTick({
          pullRequests: [pullRequest(41, 'feat/other', 25, { title: `x${separator}y` })],
          notices: pushTick({}).notices,
        });

      it('keeps a pull request title with a line break on one push line', () => {
        const second = splitTitle('\n');
        const printed = second.lines.join('\n').split('\n');
        expect(printed).toEqual(['push owner pr #41 25h blocks 0 merge or close the PR: x y', 'propose 5 free slots']);
        expect(second.ownerQueue?.map((entry) => entry.action)).toEqual(['merge or close the PR: x y']);
        expect(second.log.filter((entry) => entry.action === 'push').map((entry) => entry.reason)).toEqual([
          'owner pr #41 25h blocks 0 merge or close the PR: x y',
        ]);
      });

      it.each(['\r', '\u2028', '\t', '\r\n'])('turns the separator %j of a pull request title into one space', (separator) => {
        const second = splitTitle(separator);
        expect(ownerPushes(second)).toEqual(['push owner pr #41 25h blocks 0 merge or close the PR: x y']);
        expect(second.ownerQueue?.map((entry) => entry.action)).toEqual(['merge or close the PR: x y']);
      });

      it('pushes a pull request with a failed check only once its checks pass', () => {
        const tickWith = (/** @type {Partial<import('./adapters/index.mjs').PullRequest>} */ fields, /** @type {TickState['notices']} */ notices) =>
          pushTick({ pullRequests: [pullRequest(40, 'feat/lonely', 25, fields)], notices });
        const failed = tickWith(red, { ownerQueue: {} });
        const running = tickWith({ unfinished: true }, failed.notices);
        expect(running.ownerQueue).toEqual([]);
        expect(ownerPushes(running)).toEqual([]);
        const passed = tickWith({}, running.notices);
        expect(passed.ownerQueue?.map((entry) => entry.kind)).toEqual(['pr']);
        expect(ownerPushes(passed)).toEqual(['push owner pr #40 25h blocks 0 merge or close the PR: PR 40']);
      });

      it('keeps the stored entry of a pull request with an unfinished check and pushes nothing', () => {
        const plan = pushTick({
          pullRequests: [pullRequest(40, 'feat/lonely', 25, { unfinished: true })],
          notices: { ownerQueue: { '#40': '2026-12-01T20:00:00+01:00' } },
        });
        expect(plan.ownerQueue?.map((entry) => entry.key)).toEqual(['#40']);
        expect(ownerPushes(plan)).toEqual([]);
      });

      it('pushes nothing for a new stored question or approval', () => {
        const plan = pushTick({
          slots: [slot(5, asked), slot(6, asked)],
          sessions: [own, session(5, 'idle'), session(6, 'idle')],
          labels: { 5: ['plan-label'], 6: [] },
          scopes: titled([5, 6]),
          notices: { ownerQueue: {} },
        });
        expect(plan.ownerQueue?.map((entry) => entry.kind)).toEqual(['approval', 'question']);
        expect(ownerPushes(plan)).toEqual([]);
      });

      it('cuts the title so that a push line stays under 200 characters', () => {
        const scopes = { 11: { title: 'x'.repeat(300), scope: 's11', labels: [] } };
        const plan = pushTick({ scopes, assigned: [11], notices: { ownerQueue: {} } });
        const [line] = ownerPushes(plan);
        expect(line).toMatch(/^push owner action #11 0m blocks 0 assigned with no slot: x+\.\.\.$/);
        expect(line?.length).toBeLessThan(200);
      });

      it('pushes a failed deploy job with no issue number', () => {
        const plan = pushTick({ deploy: failing, notices: { ownerQueue: {} } });
        expect(ownerPushes(plan)).toEqual(['push owner deploy - 2h blocks 0 job ship failed in run 10 of Ship']);
        expect(plan.log.filter((entry) => entry.action === 'push').map((entry) => entry.issue)).toEqual([null]);
      });

      describe('digest', () => {
        const stored = { ownerQueue: { '#11': '2026-12-01T20:00:00+01:00' } };
        const queued = { scopes: titled([11]), assigned: [11] };

        it('prints once per local day at the first tick at or after the digest hour', () => {
          const early = pushTick({ ...queued, notices: stored }, berlin('2026-12-02T08:59:00'), digestConfig);
          expect(ownerPushes(early)).toEqual([]);
          const due = pushTick({ ...queued, notices: early.notices }, berlin('2026-12-02T09:00:00'), digestConfig);
          expect(ownerPushes(due)).toEqual(['push owner digest 1 entries: action #11 13h assigned with no slot: Issue 11']);
          expect(due.log.filter((entry) => entry.action === 'push')).toHaveLength(1);
          const same = pushTick({ ...queued, notices: due.notices }, berlin('2026-12-02T09:30:00'), digestConfig);
          expect(ownerPushes(same)).toEqual([]);
          const next = pushTick({ ...queued, notices: same.notices }, berlin('2026-12-03T09:00:00'), digestConfig);
          expect(ownerPushes(next)).toEqual(['push owner digest 1 entries: action #11 37h assigned with no slot: Issue 11']);
        });

        it('prints none for an empty queue', () => {
          const plan = pushTick({ notices: { ownerQueue: {} } }, berlin('2026-12-02T09:00:00'), digestConfig);
          expect(ownerPushes(plan)).toEqual([]);
          expect(plan.notices).not.toHaveProperty('ownerDigest');
        });

        it('names the entries of a first tick', () => {
          const plan = pushTick({ ...queued }, berlin('2026-12-02T10:00:00'), digestConfig);
          expect(ownerPushes(plan)).toEqual(['push owner digest 1 entries: action #11 0m assigned with no slot: Issue 11']);
        });

        it('names each entry with its title in the queue order', () => {
          const plan = pushTick(
            { scopes: titled([11, 12]), assigned: [11, 12], notices: { ownerQueue: { ...stored.ownerQueue, '#12': '2026-12-01T09:00:00+01:00' } } },
            berlin('2026-12-02T09:00:00'),
            digestConfig,
          );
          expect(ownerPushes(plan)).toEqual([
            'push owner digest 2 entries: action #12 24h assigned with no slot: Issue 12; action #11 13h assigned with no slot: Issue 11',
          ]);
        });

        it('cuts a single entry that does not fit and keeps the count of the rest', () => {
          const scopes = { ...titled([11, 12]), 11: { title: 'x'.repeat(300), scope: 's11', labels: [] } };
          const plan = pushTick(
            { scopes, assigned: [11, 12], notices: { ownerQueue: { ...stored.ownerQueue, '#12': '2026-12-02T08:00:00+01:00' } } },
            berlin('2026-12-02T09:00:00'),
            digestConfig,
          );
          const [line] = ownerPushes(plan);
          expect(line).toMatch(/^push owner digest 2 entries: action #11 13h assigned with no slot: x+\.\.\. and 1 more$/);
          expect(line).toHaveLength(199);
        });

        it('cuts the only entry that does not fit', () => {
          const scopes = { 11: { title: 'x'.repeat(300), scope: 's11', labels: [] } };
          const plan = pushTick({ scopes, assigned: [11], notices: stored }, berlin('2026-12-02T09:00:00'), digestConfig);
          const [line] = ownerPushes(plan);
          expect(line).toMatch(/^push owner digest 1 entries: action #11 13h assigned with no slot: x+\.\.\.$/);
          expect(line).toHaveLength(199);
        });

        it('ends with the count of the entries it left out when the line would reach 200 characters', () => {
          const numbers = Array.from({ length: 30 }, (_, index) => 100 + index);
          const seen = Object.fromEntries(numbers.map((number) => [`#${number}`, '2026-12-01T20:00:00+01:00']));
          const plan = pushTick(
            { scopes: titled(numbers), assigned: numbers, notices: { ownerQueue: seen } },
            berlin('2026-12-02T09:00:00'),
            digestConfig,
          );
          const [line] = ownerPushes(plan);
          expect(line?.length).toBeLessThan(200);
          const listed = line?.match(/action #/g)?.length ?? 0;
          expect(line).toMatch(new RegExp(` and ${30 - listed} more$`));
          expect(listed).toBeGreaterThan(0);
        });
      });
    });
  });

  it('prints the lines in rule order', () => {
    const stalled = slot(2, { phase: 'planned', claimedAt: ago(90), heartbeat: ago(40), terminal: 't2' });
    const busy = slot(3, { heartbeat: ago(40) });
    const asking = slot(5, { question: '{"questions":[]}', questionAt: ago(1) });
    const { lines } = tick({
      slots: [slot(1), stalled, busy, asking],
      sessions: [own, session(2, 'idle'), session(3, 'busy'), session(5, 'idle')],
      tabs: [{ name: '7-x', branch: 'chore/7-x', issue: 7, at: ago(60) }],
      loginExpiresAt: ago(-60),
      parents: [{ number: 4, total: 1, completed: 1 }],
      closable: [{ argument: '10', title: 'Stage 10' }],
      queue: [issue(9)],
    });
    expect(lines.map((line) => line.split(' ')[0])).toEqual([
      'close-tab',
      'respawn',
      'nudge',
      'ask',
      'question',
      'push',
      'close-parent',
      'open-milestone',
      'candidate',
      'work',
      'work',
      'work',
      'work',
    ]);
  });

  describe('pick key', () => {
    const slotTree = `${mainRoot}/.claude/worktrees/chore+3-x`;
    const looseTree = `${mainRoot}/.claude/worktrees/feat+8-y`;
    /** @type {Partial<TickState>} */
    const base = {
      slots: [slot(3)],
      sessions: [own, session(3, 'busy')],
      queue: [issue(7)],
      scopes: { 7: { scope: 'a', labels: [] }, 20: { scope: 'b', labels: [] } },
      assigned: [20],
      trees: { [mainRoot]: 'm1', [slotTree]: 't1', [looseTree]: 'u1' },
    };
    const skip = { time: new Date(now + minute).toISOString(), action: 'skip', issue: 7, reason: 'same config file as #3', evidence: 'chore/3-x' };

    /**
     * @param {Partial<TickState>} second
     * @param {import('./tick.mjs').LogEntry[]} [log]
     */
    function twice(second, log = [skip]) {
      const first = planTick(state(base), config, now);
      return { first, second: planTick(state({ ...base, ...second, pick: first.pick, log }), config, now + 2 * minute) };
    }

    it('a second tick with an unchanged state asks for no conflict judgment', () => {
      const { first, second } = twice({});
      expect(starting(first.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
      expect(first.pick).toEqual({ key: expect.stringMatching(/^[0-9a-f]{64}$/), at: new Date(now).toISOString(), parts: expect.any(Object) });
      expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(second.lines, 'candidate')).toEqual([]);
      expect(second.pick).toEqual(first.pick);
    });

    it('a skip older than stallMinutes asks for judgment again', () => {
      const first = planTick(state(base), config, now);
      const at = (/** @type {number} */ offset) =>
        planTick(state({ ...base, pick: first.pick, log: [skip] }), config, now + minute + config.stallMinutes * minute + offset);
      const inside = at(0);
      expect(starting(inside.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(inside.lines, 'candidate')).toEqual([]);
      const expired = at(minute);
      expect(starting(expired.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
      expect(starting(expired.lines, 'kept')).toEqual([]);
      for (const plan of [inside, expired]) {
        expect(plan.pick).toEqual(first.pick);
        expect(plan.log.filter((entry) => entry.action === 'pick-reset')).toEqual([]);
      }
    });

    it('a changed tree asks for judgment again', () => {
      const { first, second } = twice({ trees: { ...base.trees, [slotTree]: 't2' } });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
      expect(second.pick?.key).not.toBe(first.pick?.key);
      expect(second.pick?.at).toBe(new Date(now + 2 * minute).toISOString());
    });

    it('starts one proposal spell while worker edits flip a conflict-held issue between candidate and kept', () => {
      const changed = { ...base.trees, [slotTree]: 't2' };
      const again = { ...skip, time: new Date(now + 5 * minute).toISOString() };
      /** @param {import('./tick.mjs').Notices} notices */
      function run(notices) {
        const first = planTick(state({ ...base, notices }), config, now);
        const log1 = [...first.log, skip];
        const second = planTick(state({ ...base, notices: first.notices, pick: first.pick, log: log1 }), config, now + 2 * minute);
        const log2 = [...log1, ...second.log];
        const third = planTick(state({ ...base, trees: changed, notices: second.notices, pick: second.pick, log: log2 }), config, now + 4 * minute);
        const fourth = planTick(
          state({ ...base, trees: changed, notices: third.notices, pick: third.pick, log: [...log2, ...third.log, again] }),
          config,
          now + 6 * minute,
        );
        return [first, second, third, fourth];
      }
      for (const notices of [{ proposal: ago(4) }, {}]) {
        const plans = run(notices);
        expect(plans.map((plan) => plan.lines.find((line) => /^(candidate|kept) /.test(line))?.split(' ')[0])).toEqual([
          'candidate',
          'kept',
          'candidate',
          'kept',
        ]);
        expect(plans.flatMap((plan) => starting(plan.lines, 'propose'))).toEqual(['propose 4 free slots | skipped #7 same config file as #3']);
        expect(starting(plans[1]?.lines ?? [], 'propose')).toHaveLength(1);
        expect(plans[1]?.notices.proposal).toBe(new Date(now + 2 * minute).toISOString());
        expect(plans[3]?.notices.proposal).toBe(plans[1]?.notices.proposal);
      }
    });

    it('a worktree without a slot counts', () => {
      const { second } = twice({ trees: { ...base.trees, [looseTree]: 'u2' } });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
    });

    it('a new priority label asks for judgment again', () => {
      const { second } = twice({ queue: [issue(7, ['urgent'])] });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 [urgent] Issue 7']);
    });

    it('a pause that allows a skipped candidate prints it as a candidate', () => {
      const { second } = twice({ pause: { at: ago(5), reason: 'main red', allow: 7 } });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 [] Issue 7']);
      expect(starting(second.lines, 'kept')).toEqual([]);
    });

    it('an assigned issue gaining priority asks for judgment again', () => {
      const { second } = twice({ scopes: { ...base.scopes, 20: { scope: 'b', labels: ['urgent'] } } });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
    });

    it('a slot issue gaining priority asks for judgment again', () => {
      const { second } = twice({ labels: { 3: ['urgent'] } });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
    });

    it('a label other than priority keeps the verdicts', () => {
      const { second } = twice({ labels: { 3: ['asks'] }, scopes: { ...base.scopes, 20: { scope: 'b', labels: ['asks'] } } });
      expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
    });

    it('a changed scope asks for judgment again', () => {
      const { second } = twice({ scopes: { ...base.scopes, 7: { scope: 'c', labels: [] } } });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
    });

    it('a changed candidate set asks for judgment again', () => {
      const { second } = twice({ queue: [issue(7), issue(8)] });
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7', 'candidate 8 home #8 [] Issue 8']);
    });

    it('a candidate without a skip note is judged again', () => {
      const queue = [issue(7), issue(8)];
      const first = planTick(state({ ...base, queue }), config, now);
      const { lines } = planTick(state({ ...base, queue, pick: first.pick, log: [skip] }), config, now + 2 * minute);
      expect(starting(lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 8 home #8 [] Issue 8']);
    });

    it('a held-back queued candidate lets a later candidate of another group take the one free slot', () => {
      const two = parseConfig(JSON.stringify({ ...fixture, slotCap: 2 }), 'fixture.json');
      const held = { ...base, labels: { 3: ['urgent'] }, queue: [issue(7), issue(8)], queued: [7] };
      const first = planTick(state(held), two, now);
      const { lines, dequeue } = planTick(state({ ...held, pick: first.pick, log: [skip] }), two, now + 2 * minute);
      expect(starting(lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 8 home #8 [] Issue 8']);
      expect(dequeue).toEqual([]);
    });

    it('held-back queued candidates free the candidate window for ready issues of groups', () => {
      const two = parseConfig(JSON.stringify({ ...fixture, slotCap: 2 }), 'fixture.json');
      const queue = [issue(7), issue(8), issue(9), issue(10), issue(11)];
      const scopes = Object.fromEntries([20, ...queue.map((entry) => entry.number)].map((number) => [number, { scope: `s${number}`, labels: [] }]));
      const held = { ...base, labels: { 3: ['urgent'] }, scopes, queue, queued: [7, 8, 9] };
      const first = planTick(state(held), two, now);
      expect(starting(first.lines, 'candidate')).toEqual([
        'candidate 7 queued [] Issue 7',
        'candidate 8 queued [] Issue 8',
        'candidate 9 queued [] Issue 9',
      ]);
      const log = [skip, { ...skip, issue: 8 }, { ...skip, issue: 9 }];
      const { lines, dequeue } = planTick(state({ ...held, groups: first.groups ?? {}, pick: first.pick, log }), two, now + 2 * minute);
      expect(starting(lines, 'kept')).toEqual(['kept 7 same config file as #3', 'kept 8 same config file as #3', 'kept 9 same config file as #3']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 10 home #10 [] Issue 10', 'candidate 11 home #11 [] Issue 11']);
      expect(dequeue).toEqual([]);
    });

    it('a queued candidate past the window prints once earlier ones are kept and its scope is in the key', () => {
      const two = parseConfig(JSON.stringify({ ...fixture, slotCap: 2 }), 'fixture.json');
      const queue = [issue(7), issue(8), issue(9), issue(10)];
      const scopes = Object.fromEntries([20, ...queue.map((entry) => entry.number)].map((number) => [number, { scope: `s${number}`, labels: [] }]));
      const held = { ...base, labels: { 3: ['urgent'] }, scopes, queue, queued: [7, 8, 9, 10] };
      const first = planTick(state(held), two, now);
      expect(starting(first.lines, 'candidate')).toEqual([
        'candidate 7 queued [] Issue 7',
        'candidate 8 queued [] Issue 8',
        'candidate 9 queued [] Issue 9',
      ]);
      const log = [skip, { ...skip, issue: 8 }, { ...skip, issue: 9 }];
      const { lines } = planTick(state({ ...held, pick: first.pick, log }), two, now + 2 * minute);
      expect(starting(lines, 'candidate')).toEqual(['candidate 10 queued [] Issue 10']);
      const changed = planTick(state({ ...held, scopes: { ...scopes, 10: { scope: 'c', labels: [] } } }), two, now);
      expect(changed.pick?.key).not.toBe(first.pick?.key);
    });

    it('a queued candidate held back by priority work lets later candidates through', () => {
      const held = { ...base, labels: { 3: ['urgent'] }, queue: [issue(7), issue(8), issue(9)], queued: [7] };
      const first = planTick(state(held), config, now);
      const { lines } = planTick(state({ ...held, pick: first.pick, log: [skip] }), config, now + 2 * minute);
      expect(starting(lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 8 home #8 [] Issue 8', 'candidate 9 home #9 [] Issue 9']);
    });

    it('a held-back priority candidate lets later candidates through', () => {
      const held = { ...base, labels: { 3: ['urgent'] }, queue: [issue(7, ['urgent']), issue(8)] };
      const first = planTick(state(held), config, now);
      const { lines } = planTick(state({ ...held, pick: first.pick, log: [skip] }), config, now + 2 * minute);
      expect(starting(lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 8 home #8 [] Issue 8']);
    });

    it('a skip note before the pick is judged again', () => {
      const { second } = twice({}, [{ ...skip, time: ago(1) }]);
      expect(starting(second.lines, 'candidate')).toEqual(['candidate 7 home #7 [] Issue 7']);
    });

    it('keeps the stored pick on an unknown tick', () => {
      const pick = { key: 'k', at: ago(5) };
      expect(planTick(state({ sessions: [], pick }), config, now).pick).toEqual(pick);
    });

    it('a changed hold set asks for judgment again', () => {
      const scopes = { ...base.scopes, 3: { scope: 'c', labels: [] } };
      const one = planTick(state({ ...base, scopes, hold: { at: ago(5), issues: [7] } }), config, now);
      const two = planTick(state({ ...base, scopes, hold: { at: ago(5), issues: [3, 7] } }), config, now);
      expect(starting(two.lines, 'candidate')).toEqual(starting(one.lines, 'candidate'));
      expect(two.pick?.key).not.toBe(one.pick?.key);
    });

    it('no hold keeps a key stored before the hold', () => {
      const entry = (/** @type {number} */ number, /** @type {string | null} */ scope) => ({ number, scope, priority: false });
      const stored = createHash('sha256')
        .update(
          JSON.stringify({
            candidates: [entry(7, 'a')],
            slots: [entry(3, null)],
            assigned: [entry(20, 'b')],
            trees: Object.entries(base.trees ?? {}).sort(([a], [b]) => a.localeCompare(b)),
            allow: undefined,
          }),
        )
        .digest('hex');
      expect(planTick(state(base), config, now).pick?.key).toBe(stored);
    });

    it('a changed queued list asks for judgment again', () => {
      const one = planTick(state(base), config, now);
      const two = planTick(state({ ...base, queued: [7] }), config, now);
      expect(two.pick?.key).not.toBe(one.pick?.key);
    });

    it('a queue entry dropped for its slot keeps the verdict', () => {
      const scopes = { ...base.scopes, 3: { scope: 'c', labels: [] } };
      const first = planTick(state({ ...base, queued: [3, 7], scopes }), config, now);
      const second = planTick(
        state({ ...base, slots: [slot(3, { queued: true })], queued: [7], scopes, pick: first.pick, log: [skip] }),
        config,
        now + 2 * minute,
      );
      expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(second.lines, 'candidate')).toEqual([]);
      expect(second.pick).toEqual(first.pick);
    });

    it('a queue entry dropped as closed keeps the verdict', () => {
      const first = planTick(state({ ...base, queued: [40, 7] }), config, now);
      const second = planTick(state({ ...base, queued: [7], pick: first.pick, log: [skip] }), config, now + 2 * minute);
      expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(second.lines, 'candidate')).toEqual([]);
      expect(second.pick).toEqual(first.pick);
    });

    /** @param {{ log: import('./tick.mjs').LogEntry[] }} plan */
    const resets = (plan) => plan.log.filter((entry) => entry.action === 'pick-reset');

    it('a first tick without a stored pick logs no reset', () => {
      expect(resets(planTick(state(base), config, now))).toEqual([]);
    });

    it('an unchanged key logs no reset', () => {
      const { second } = twice({});
      expect(resets(second)).toEqual([]);
    });

    it('a changed scope of a candidate logs the part and the skipped issue', () => {
      const { second } = twice({ scopes: { ...base.scopes, 7: { scope: 'c', labels: [] } } });
      expect(resets(second)).toEqual([
        { time: new Date(now + 2 * minute).toISOString(), action: 'pick-reset', issue: null, reason: 'candidates', evidence: '#7' },
      ]);
    });

    it('a reset logs each changed part in key order and the changed tree paths', () => {
      const { second } = twice({
        scopes: { ...base.scopes, 7: { scope: 'c', labels: [] } },
        trees: { ...base.trees, [slotTree]: 't2', [mainRoot]: 'm2' },
      });
      expect(resets(second).map(({ reason, evidence }) => ({ reason, evidence }))).toEqual([
        { reason: 'candidates trees', evidence: `#7 ${mainRoot} ${slotTree}` },
      ]);
    });

    it('a reset with no skip entry and no changed tree logs a dash', () => {
      const { second } = twice({ queue: [issue(7), issue(8)] }, []);
      expect(resets(second).map(({ reason, evidence }) => ({ reason, evidence }))).toEqual([{ reason: 'candidates', evidence: '-' }]);
    });

    it('an added or removed tree path counts as changed', () => {
      const { [looseTree]: removed, ...rest } = base.trees ?? {};
      const { second } = twice({ trees: { ...rest, [`${mainRoot}/new`]: 'n1' } }, []);
      expect(removed).toBe('u1');
      expect(resets(second).map(({ reason, evidence }) => ({ reason, evidence }))).toEqual([
        { reason: 'trees', evidence: `${looseTree} ${mainRoot}/new` },
      ]);
    });

    it('a stored pick without parts logs no parts', () => {
      const first = planTick(state(base), config, now);
      const pick = { key: 'old', at: first.pick?.at ?? '' };
      const second = planTick(state({ ...base, pick, log: [skip] }), config, now + 2 * minute);
      expect(resets(second)).toEqual([
        { time: new Date(now + 2 * minute).toISOString(), action: 'pick-reset', issue: null, reason: 'no parts', evidence: '#7' },
      ]);
    });

    it('a queued slot counts as priority', () => {
      const marked = planTick(state({ ...base, slots: [slot(3, { queued: true })] }), config, now);
      const labelled = planTick(state({ ...base, labels: { 3: ['urgent'] } }), config, now);
      const plain = planTick(state(base), config, now);
      expect(marked.pick?.key).toBe(labelled.pick?.key);
      expect(marked.pick?.key).not.toBe(plain.pick?.key);
    });
  });

  describe('queue', () => {
    /**
     * @param {number[]} numbers
     * @param {Record<number, string[]>} [labels]
     */
    function open(numbers, labels = {}) {
      return Object.fromEntries(numbers.map((number) => [number, { title: `Open ${number}`, scope: `s${number}`, labels: labels[number] ?? [] }]));
    }

    it('lists a queue entry before a priority candidate', () => {
      const { lines } = tick({ queue: [issue(8, ['urgent']), issue(9)], queued: [9], scopes: open([8, 9]) });
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 queued [] Issue 9', 'candidate 8 [urgent] Issue 8']);
    });

    it('lists queue entries in queue order', () => {
      const { lines } = tick({ queue: [issue(8), issue(9)], queued: [9, 8], scopes: open([8, 9]) });
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 queued [] Issue 9', 'candidate 8 queued [] Issue 8']);
    });

    it('lists a queued issue outside the order output with its title and labels from the scopes', () => {
      const { lines } = tick({ queue: [issue(8)], queued: [30], scopes: open([8, 30], { 30: ['docs'] }) });
      expect(starting(lines, 'candidate')).toEqual(['candidate 30 queued [docs] Open 30', 'candidate 8 home #8 [] Issue 8']);
    });

    it('prints a queued issue with a problem with its reason and no candidate line', () => {
      const { lines } = tick({
        queue: [issue(8)],
        queued: [30],
        scopes: open([8, 30]),
        queueProblems: { 30: 'blocked by open https://example.test/1' },
      });
      expect(starting(lines, 'queued')).toEqual(['queued 30 blocked by open https://example.test/1']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 8 home #8 [] Issue 8']);
    });

    it('prints a queued issue with a waiting or owner label with the label', () => {
      const { lines } = tick({ queue: [issue(8, ['asks'])], queued: [30, 8], scopes: open([8, 30], { 8: ['asks'], 30: ['paused'] }) });
      expect(starting(lines, 'queued')).toEqual(['queued 30 label paused', 'queued 8 label asks']);
      expect(starting(lines, 'candidate')).toEqual([]);
    });

    it('prints the author reason of a queued issue before its waiting or owner label', () => {
      const { lines } = tick({ queued: [30], scopes: open([30], { 30: ['paused'] }), queueProblems: { 30: 'author NONE' } });
      expect(starting(lines, 'queued')).toEqual(['queued 30 author NONE']);
    });

    it('prints the queued line while every slot is held', () => {
      const { lines } = tick({ ...busySlots(5), queued: [30], scopes: open([30]), queueProblems: { 30: 'has sub-issues' } });
      expect(starting(lines, 'queued')).toEqual(['queued 30 has sub-issues']);
    });

    it('drops a queued issue that holds a slot and marks the slot queued', () => {
      const { lines, dequeue, log, marks } = tick({ ...busySlots(1), queued: [1, 30], scopes: open([1, 30]) });
      expect(dequeue).toEqual([1]);
      expect(log.filter((entry) => entry.action === 'queue-rm')).toEqual([
        { time: new Date(now).toISOString(), action: 'queue-rm', issue: 1, reason: 'slot', evidence: 'chore/1-x' },
      ]);
      expect(marks).toEqual([{ issue: 1, fields: { queued: true } }]);
      expect(starting(lines, 'work')).toEqual([`work #1 queued [] chore/1-x ${mainRoot}/.claude/worktrees/chore+1-x`]);
      expect(starting(lines, 'candidate')).toEqual(['candidate 30 queued [] Open 30']);
    });

    it('drops a queued issue absent from the open issues', () => {
      const { dequeue, log, marks } = tick({ queued: [40], scopes: open([8]) });
      expect(dequeue).toEqual([40]);
      expect(log.filter((entry) => entry.action === 'queue-rm')).toEqual([
        { time: new Date(now).toISOString(), action: 'queue-rm', issue: 40, reason: 'closed', evidence: 'not open' },
      ]);
      expect(marks).toEqual([]);
    });

    it('prints a slot marked queued as queued work', () => {
      const { lines, dequeue } = tick({ slots: [slot(3, { queued: true })], sessions: [own, session(3, 'busy')], labels: { 3: ['urgent'] } });
      expect(starting(lines, 'work')).toEqual([`work #3 queued [urgent] chore/3-x ${mainRoot}/.claude/worktrees/chore+3-x`]);
      expect(dequeue).toEqual([]);
    });

    it('prints a queued candidate under a hold only when it is held', () => {
      const at = ago(10);
      const { lines } = tick({ hold: { at, issues: [30] }, queue: [issue(8)], queued: [31, 30], scopes: open([8, 30, 31]) });
      expect(starting(lines, 'candidate')).toEqual(['candidate 30 queued [] Open 30']);
      expect(starting(lines, 'push')).toEqual([]);
    });

    it('drops nothing on an unknown tick', () => {
      expect(tick({ sessions: [], queued: [40] }).dequeue).toEqual([]);
    });
  });

  describe('hold', () => {
    const at = ago(10);
    /** @param {number[]} numbers */
    function open(numbers, labels = /** @type {Record<number, string[]>} */ ({})) {
      return Object.fromEntries(numbers.map((number) => [number, { scope: `s${number}`, labels: labels[number] ?? [] }]));
    }
    /**
     * @param {number} number
     * @param {string} reason
     * @param {string} time
     */
    function released(number, reason, time) {
      return { time, action: 'release', issue: number, reason, evidence: 'phase -' };
    }

    it('prints wait hold and a candidate only for a held issue', () => {
      const { lines, lift } = tick({ hold: { at, issues: [9] }, queue: [issue(8), issue(9), issue(10)], scopes: open([8, 9, 10]) });
      expect(lines).toContain('wait hold 9');
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 home #9 [] Issue 9']);
      expect(lift).toBe(false);
    });

    it('prints the candidate of a held issue at queue position 7 with 1 free slot', () => {
      const queue = [20, 21, 22, 23, 24, 25, 26].map((number) => issue(number));
      const { lines } = tick({ ...busySlots(4), hold: { at, issues: [26] }, queue, scopes: open([26]) });
      expect(starting(lines, 'candidate')).toEqual(['candidate 26 home #26 [] Issue 26']);
    });

    it('opens no milestone and prints no proposal line while its issue runs in a slot', () => {
      const { lines, notices } = tick({
        ...busySlots(1),
        hold: { at, issues: [1] },
        scopes: open([1]),
        closable: [{ argument: '10', title: 'Stage 10' }],
      });
      expect(starting(lines, 'open-milestone')).toEqual([]);
      expect(starting(lines, 'push')).toEqual([]);
      expect(starting(lines, 'propose')).toEqual([]);
      expect(lines).toContain('wait hold 1');
      expect(notices).toEqual({});
    });

    it('keeps the candidate of the issue a pause allows', () => {
      const { lines } = tick({
        hold: { at, issues: [9] },
        pause: { at: ago(5), reason: 'main red', allow: 10 },
        queue: [issue(8), issue(9), issue(10)],
        scopes: open([8, 9, 10]),
      });
      expect(starting(lines, 'wait')).toEqual(['wait pause main red', 'wait hold 9']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 10 [] Issue 10']);
    });

    it('respawns an orphan and nudges a stalled slot of an issue outside the hold', () => {
      const stalled = slot(2, { phase: 'planned', claimedAt: ago(90), heartbeat: ago(40), terminal: 't2' });
      const { lines } = tick({
        slots: [slot(1), stalled],
        sessions: [own, session(2, 'idle')],
        hold: { at, issues: [9] },
        queue: [issue(9)],
        scopes: open([9]),
      });
      expect(starting(lines, 'respawn')).toEqual(['respawn 1 orphan']);
      expect(starting(lines, 'nudge')).toEqual(['nudge 2 idle 40m']);
    });

    it('lifts when every held issue is closed and plans as if no hold exists', () => {
      const { lines, lift, log, notices } = tick({
        hold: { at, issues: [5, 6] },
        queue: [issue(8), issue(9)],
        scopes: open([8, 9]),
        closable: [{ argument: '10', title: 'Stage 10' }],
        notices: { hold: { at, pushed: [6] } },
      });
      expect(lift).toBe(true);
      expect(starting(lines, 'push')).toEqual(['push hold lifted, #5 closed, #6 closed']);
      expect(log.filter((entry) => entry.action === 'push').map((entry) => entry.issue)).toEqual([null]);
      expect(starting(lines, 'wait')).toEqual([]);
      expect(starting(lines, 'candidate')).toEqual(['candidate 8 home #8 [] Issue 8', 'candidate 9 home #9 [] Issue 9']);
      expect(starting(lines, 'open-milestone')).toEqual(['open-milestone 10 Stage 10']);
      expect(notices).toEqual({});
    });

    it('lifts when a held issue released its slot without a merge after the hold', () => {
      const { lines, lift, log } = tick({
        hold: { at, issues: [5] },
        scopes: open([5]),
        queue: [issue(8)],
        log: [released(5, 'without a merge', ago(1))],
      });
      expect(lift).toBe(true);
      expect(starting(lines, 'push')).toEqual(['push hold lifted, #5 released without a merge']);
      expect(log.filter((entry) => entry.action === 'push').map((entry) => entry.issue)).toEqual([5]);
    });

    it('keeps the hold for a release before the hold, a merged release or a slot held again', () => {
      const base = { hold: { at, issues: [5] }, scopes: open([5]), queue: [issue(5)] };
      expect(tick({ ...base, log: [released(5, 'without a merge', ago(20))] }).lift).toBe(false);
      expect(tick({ ...base, log: [released(5, 'merged', ago(1))] }).lift).toBe(false);
      const again = tick({ ...base, slots: [slot(5)], sessions: [own, session(5, 'busy')], log: [released(5, 'without a merge', ago(1))] });
      expect(again.lift).toBe(false);
      expect(again.lines).toContain('wait hold 5');
    });

    it('names a closed issue closed even with a release without a merge', () => {
      const { lines } = tick({ hold: { at, issues: [5] }, queue: [issue(8)], log: [released(5, 'without a merge', ago(1))] });
      expect(starting(lines, 'push')).toEqual(['push hold lifted, #5 closed']);
    });

    it('pushes once for each held issue that cannot start', () => {
      const held = {
        hold: { at, issues: [5, 6, 7, 11] },
        scopes: open([5, 6, 7, 8, 11], { 5: ['paused'], 6: ['asks'] }),
        blocked: [7],
        queue: [issue(8)],
      };
      const first = tick(held);
      expect(starting(first.lines, 'push held')).toEqual([
        'push held #5 cannot start: label paused',
        'push held #6 cannot start: label asks',
        'push held #7 cannot start: blocked',
        'push held #11 cannot start: not in the queue',
      ]);
      expect(first.notices.hold).toEqual({ at, pushed: [5, 6, 7, 11], idleAt: new Date(now).toISOString() });
      expect(starting(tick({ ...held, notices: first.notices }).lines, 'push')).toEqual([]);
      expect(starting(tick({ ...held, hold: { ...held.hold, at: ago(2) }, notices: first.notices }).lines, 'push held')).toHaveLength(4);
    });

    it('pushes the queue problem of a held queued issue as its cause', () => {
      const { lines } = tick({
        hold: { at, issues: [30] },
        queue: [issue(8)],
        queued: [30],
        scopes: open([8, 30]),
        queueProblems: { 30: 'has sub-issues' },
      });
      expect(starting(lines, 'push held')).toEqual(['push held #30 cannot start: has sub-issues']);
      expect(starting(lines, 'queued')).toEqual(['queued 30 has sub-issues']);
    });

    it('sends no cannot-start push for a held issue in the queue that a full cap stops', () => {
      const { lines } = tick({ ...busySlots(5), hold: { at, issues: [9] }, queue: [issue(9)], scopes: open([9]) });
      expect(starting(lines, 'push')).toEqual([]);
      expect(starting(lines, 'wait')).toEqual(['wait hold 9', 'wait full 5 of 5']);
    });

    describe('idle line', () => {
      const idle = { hold: { at, issues: [5, 6] }, scopes: open([5, 6], { 5: ['paused'] }), queue: [issue(8)] };
      /** @param {string[]} lines */
      const idleLines = (lines) => starting(lines, 'push hold since');

      it('pushes one line with the hold time and the waiting issues when no slot is busy and no held issue can start', () => {
        const plan = tick(idle);
        expect(idleLines(plan.lines)).toEqual([`push hold since ${at} has no busy slot, waiting for #5 #6`]);
        expect(plan.notices.hold).toEqual({ at, pushed: [5, 6], idleAt: new Date(now).toISOString() });
        expect(plan.log.filter((entry) => entry.action === 'push' && entry.issue === null)).toHaveLength(1);
      });

      it('keeps the per-issue pushes beside the idle line', () => {
        expect(starting(tick(idle).lines, 'push held')).toEqual([
          'push held #5 cannot start: label paused',
          'push held #6 cannot start: not in the queue',
        ]);
      });

      it('names only the held issues that are not closed', () => {
        const { lines } = tick({ ...idle, hold: { at, issues: [5, 6, 7] } });
        expect(idleLines(lines)).toEqual([`push hold since ${at} has no busy slot, waiting for #5 #6`]);
      });

      it('pushes nothing again within stallMinutes', () => {
        const idleAt = ago(config.stallMinutes - 1);
        const plan = tick({ ...idle, notices: { hold: { at, pushed: [5, 6], idleAt } } });
        expect(idleLines(plan.lines)).toEqual([]);
        expect(plan.notices.hold).toEqual({ at, pushed: [5, 6], idleAt });
      });

      it('repeats the line after stallMinutes while the state lasts', () => {
        const plan = tick({ ...idle, notices: { hold: { at, pushed: [5, 6], idleAt: ago(config.stallMinutes + 1) } } });
        expect(idleLines(plan.lines)).toHaveLength(1);
        expect(plan.notices.hold?.idleAt).toBe(new Date(now).toISOString());
      });

      it('pushes again for a hold with a new time', () => {
        const stored = { hold: { at, pushed: [5, 6], idleAt: ago(1) } };
        expect(idleLines(tick({ ...idle, hold: { at: ago(2), issues: [5, 6] }, notices: stored }).lines)).toHaveLength(1);
      });

      it('pushes nothing while a slot is busy and forgets the time', () => {
        const plan = tick({ ...idle, ...busySlots(1), notices: { hold: { at, pushed: [5, 6], idleAt: ago(config.stallMinutes + 1) } } });
        expect(idleLines(plan.lines)).toEqual([]);
        expect(plan.notices.hold).toEqual({ at, pushed: [5, 6] });
      });

      it('words the line by the busy test and lists only held issues without a slot', () => {
        const waitingSlot = { slots: [slot(5)], sessions: [own, { ...session(5, 'busy'), status: 'waiting' }] };
        const plan = tick({ ...idle, ...waitingSlot, scopes: open([5, 6]) });
        expect(idleLines(plan.lines)).toEqual([`push hold since ${at} has no busy slot, waiting for #6`]);
        expect(plan.lines.join('\n')).not.toContain('every slot free');
      });

      it('pushes no line when every open held issue holds a slot', () => {
        const waitingSlot = { slots: [slot(5)], sessions: [own, { ...session(5, 'busy'), status: 'waiting' }] };
        const plan = tick({ ...idle, ...waitingSlot, hold: { at, issues: [5] }, scopes: open([5]) });
        expect(idleLines(plan.lines)).toEqual([]);
        expect(plan.notices.hold?.idleAt).toBeUndefined();
      });

      it('pushes nothing while a held issue can start', () => {
        const { lines, notices } = tick({ ...idle, queue: [issue(6), issue(8)], scopes: open([5, 6, 8], { 5: ['paused'] }) });
        expect(idleLines(lines)).toEqual([]);
        expect(notices.hold?.idleAt).toBeUndefined();
      });
    });

    it('does not lift on an unknown tick or a block with every held issue closed', () => {
      const hold = { at, issues: [5] };
      expect(tick({ sessions: [], hold }).lift).toBe(false);
      const block = { time: ago(60), action: 'block', issue: null, reason: 'classifier refused a push', evidence: '' };
      const blocked = tick({ hold, log: [block] });
      expect(blocked.lift).toBe(false);
      expect(blocked.lines).toEqual(['ask block classifier refused a push']);
    });
  });

  describe('groups', () => {
    const time = new Date(now).toISOString();
    const one = { ...config, activeGroups: 1 };

    /**
     * @param {Record<number, string>} keys
     * @returns {TickState['scopes']}
     */
    function grouped(keys) {
      return Object.fromEntries(
        Object.entries(keys).map(([number, key]) => [number, { scope: `s${number}`, labels: [], group: { key, name: `Group ${key}` } }]),
      );
    }

    /** @param {import('./tick.mjs').TickPlan} plan */
    function turns(plan) {
      return plan.log.filter((entry) => entry.action === 'turn');
    }

    it('starts a turn for the group of a ready issue and logs it', () => {
      const plan = tick({ queue: [issue(7)], scopes: grouped({ 7: 'parent:60' }) });
      expect(plan.groups).toEqual({ 'parent:60': { name: 'Group parent:60', turnAt: time, waitAt: time } });
      expect(turns(plan)).toEqual([{ time, action: 'turn', issue: 60, reason: 'start', evidence: 'parent:60' }]);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 7 home #60 [] Issue 7']);
    });

    it('gives no turn to the group of a priority, queued or pause-allowed slot record and marks it groupless', () => {
      const slots = [
        slot(3, { group: 'parent:50' }),
        slot(4, { group: 'parent:51', queued: true }),
        slot(5, { group: 'parent:52' }),
        slot(6, { group: 'parent:53' }),
      ];
      const sessions = [own, ...[3, 4, 5, 6].map((number) => session(number, 'busy'))];
      const plan = tick({ slots, sessions, labels: { 3: ['urgent'] }, pause: { at: ago(5), reason: 'main red', allow: 5 } });
      expect(plan.groups).toEqual({ 'parent:53': { turnAt: time } });
      expect(turns(plan)).toEqual([{ time, action: 'turn', issue: 53, reason: 'start', evidence: 'parent:53' }]);
      expect(plan.marks).toStrictEqual([
        { issue: 3, fields: { group: undefined } },
        { issue: 4, fields: { group: undefined } },
        { issue: 5, fields: { group: undefined } },
      ]);
    });

    it('marks no groupless record of a priority issue', () => {
      const plan = tick({ slots: [slot(3)], sessions: [own, session(3, 'busy')], labels: { 3: ['urgent'] } });
      expect(plan.marks).toEqual([]);
    });

    it('keeps the pick key and the group state on a conflict skip and offers the next issue of the group', () => {
      const queue = [7, 8, 9, 10].map((number) => issue(number));
      const base = { ...busySlots(4), queue, scopes: grouped({ 7: 'parent:60', 8: 'parent:60', 9: 'parent:60', 10: 'parent:60' }) };
      const first = tick(base);
      expect(starting(first.lines, 'candidate')).toEqual([
        'candidate 7 home #60 [] Issue 7',
        'candidate 8 borrow #60 [] Issue 8',
        'candidate 9 borrow #60 [] Issue 9',
        'candidate 10 next #60 [] Issue 10',
      ]);
      const skip = { time: new Date(now + minute).toISOString(), action: 'skip', issue: 7, reason: 'same config file as #3', evidence: 'chore/3-x' };
      const second = planTick(state({ ...base, groups: first.groups ?? {}, pick: first.pick, log: [skip] }), config, now + 2 * minute);
      expect(second.pick).toEqual(first.pick);
      expect(second.groups).toEqual(first.groups);
      expect(turns(second)).toEqual([]);
      expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(starting(second.lines, 'candidate')).toEqual([
        'candidate 8 home #60 [] Issue 8',
        'candidate 9 borrow #60 [] Issue 9',
        'candidate 10 borrow #60 [] Issue 10',
      ]);
    });

    it('puts every ready issue of a turn group that pass 2 can print in the pick key', () => {
      const queue = [7, 8, 9, 10, 11].map((number) => issue(number));
      const scopes = grouped({ 7: 'parent:60', 8: 'parent:60', 9: 'parent:60', 10: 'parent:60', 11: 'parent:60' });
      const base = { ...busySlots(4), queue, scopes };
      const first = tick(base);
      expect(starting(first.lines, 'candidate')).toEqual([
        'candidate 7 home #60 [] Issue 7',
        'candidate 8 borrow #60 [] Issue 8',
        'candidate 9 borrow #60 [] Issue 9',
        'candidate 10 next #60 [] Issue 10',
      ]);
      const skipAt = (/** @type {number} */ number, /** @type {number} */ minutes) => ({
        time: new Date(now + minutes * minute).toISOString(),
        action: 'skip',
        issue: number,
        reason: `same file as #${number - 6}`,
        evidence: 'chore/3-x',
      });
      const skips = [skipAt(7, 1), skipAt(8, 1)];
      const later = { ...base, groups: first.groups ?? {}, pick: first.pick };
      const second = planTick(state({ ...later, log: skips }), config, now + 2 * minute);
      expect(second.pick).toEqual(first.pick);
      expect(starting(second.lines, 'candidate')).toContain('candidate 11 borrow #60 [] Issue 11');
      const changed = { ...scopes, 11: { scope: 's11 changed', labels: [], group: { key: 'parent:60', name: 'Group parent:60' } } };
      const third = planTick(state({ ...later, scopes: changed, log: [...skips, skipAt(11, 3)] }), config, now + 4 * minute);
      expect(third.pick?.key).not.toBe(first.pick?.key);
      expect(starting(third.lines, 'kept')).toEqual([]);
      expect(starting(third.lines, 'candidate')).toEqual(starting(first.lines, 'candidate'));
    });

    it('changes no turn under STOP or a pause', () => {
      const base = {
        slots: [slot(3, { group: 'parent:61' })],
        sessions: [own, session(3, 'busy')],
        queue: [issue(7), issue(8)],
        scopes: grouped({ 7: 'parent:60' }),
        groups: { 'parent:62': { name: 'Done', turnAt: ago(30) } },
      };
      const plain = tick(base);
      expect(turns(plain).map((entry) => [entry.issue, entry.reason])).toEqual([
        [62, 'end'],
        [61, 'start'],
        [60, 'start'],
        [8, 'start'],
      ]);
      for (const held of [{ stop: { at: ago(5) } }, { pause: { at: ago(5), reason: 'main red' } }]) {
        const plan = tick({ ...base, ...held });
        expect(plan.groups).toEqual(plain.groups);
        expect(turns(plan)).toEqual(turns(plain));
        expect(starting(plan.lines, 'candidate')).toEqual([]);
      }
    });

    it('changes no turn under a full cap', () => {
      const base = { queue: [issue(9)], scopes: grouped({ 9: 'parent:60' }) };
      const full = tick({ ...base, ...busySlots(5) });
      expect(full.groups).toEqual({ 'parent:60': { name: 'Group parent:60', turnAt: time, waitAt: time } });
      expect(starting(full.lines, 'candidate')).toEqual([]);
    });

    it('counts only held issues as ready under a hold', () => {
      const plan = tick({ hold: { at: ago(10), issues: [8] }, queue: [issue(7), issue(8)], scopes: grouped({ 7: 'parent:60', 8: 'parent:80' }) });
      expect(Object.keys(plan.groups ?? {})).toEqual(['parent:80']);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 8 home #80 [] Issue 8']);
    });

    it('prints the candidate of the issue a pause allows with no turn and no wait group line for its group', () => {
      const base = { queue: [issue(7), issue(9)], scopes: grouped({ 7: 'parent:60' }) };
      const plan = planTick(state({ ...base, pause: { at: ago(5), reason: 'main red', allow: 9 } }), one, now);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 [] Issue 9']);
      expect(Object.keys(plan.groups ?? {})).toEqual(['parent:60']);
      expect(starting(plan.lines, 'wait')).toEqual(['wait pause main red']);
    });

    it('starts no turn for the group of the issue a pause allows ahead of other ready issues', () => {
      const scopes = grouped({ 9: 'parent:90', 7: 'parent:60' });
      const plan = planTick(state({ queue: [issue(9), issue(7)], scopes, pause: { at: ago(5), reason: 'main red', allow: 9 } }), one, now);
      expect(Object.keys(plan.groups ?? {})).toEqual(['parent:60']);
      expect(turns(plan).map((entry) => [entry.issue, entry.reason])).toEqual([[60, 'start']]);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 [] Issue 9']);
      expect(starting(plan.lines, 'wait')).toEqual(['wait pause main red']);
    });

    it('starts no turn and keeps the proposal line away when only the issue a pause allows is ready', () => {
      const plan = tick({
        queue: [issue(9)],
        scopes: grouped({ 9: 'parent:90' }),
        pause: { at: ago(5), reason: 'main red', allow: 9 },
        notices: { proposal: ago(30) },
      });
      expect(plan.groups).toEqual({});
      expect(turns(plan)).toEqual([]);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 [] Issue 9']);
      expect(starting(plan.lines, 'propose')).toEqual([]);
      expect(plan.notices).toEqual({});
    });

    it('ends no turn that the group of the issue a pause allows holds', () => {
      const groups = { 'parent:90': { name: 'Group parent:90', turnAt: ago(30), waitAt: ago(30) } };
      const plan = tick({ queue: [issue(9)], scopes: grouped({ 9: 'parent:90' }), groups, pause: { at: ago(5), reason: 'main red', allow: 9 } });
      expect(plan.groups).toEqual(groups);
      expect(turns(plan)).toEqual([]);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 [] Issue 9']);
    });

    it('ends no turn that the group of the issue a pause allows holds on the tick after its claim', () => {
      const groups = { 'parent:90': { name: 'Group parent:90', turnAt: ago(30), waitAt: ago(30) } };
      const base = { scopes: grouped({ 9: 'parent:90' }), pause: { at: ago(5), reason: 'main red', allow: 9 } };
      const first = tick({ ...base, queue: [issue(9)], groups });
      const claimed = tick({ ...base, slots: [slot(9)], sessions: [own, session(9, 'busy')], groups: first.groups ?? {} });
      expect(claimed.groups).toEqual(groups);
      expect(turns(claimed)).toEqual([]);
      expect(claimed.marks).toEqual([]);
    });

    it('ends no turn on a pause that allows a slot claimed with its group and marks the slot groupless', () => {
      const groups = { 'parent:90': { name: 'Group parent:90', turnAt: ago(30) } };
      const plan = tick({
        slots: [slot(9, { group: 'parent:90' })],
        sessions: [own, session(9, 'busy')],
        scopes: grouped({ 9: 'parent:90' }),
        groups,
        pause: { at: ago(5), reason: 'main red', allow: 9 },
      });
      expect(plan.groups).toEqual({ 'parent:90': { name: 'Group parent:90', turnAt: ago(30), waitAt: time } });
      expect(turns(plan)).toEqual([]);
      expect(plan.marks).toStrictEqual([{ issue: 9, fields: { group: undefined } }]);
    });

    it('ends the turn of the group of the issue a pause allowed once the pause ends while its slot runs', () => {
      const groups = { 'parent:90': { name: 'Group parent:90', turnAt: ago(30), waitAt: ago(30) } };
      const plan = tick({ slots: [slot(9)], sessions: [own, session(9, 'busy')], scopes: grouped({ 9: 'parent:90' }), groups });
      expect(plan.groups).toEqual({ 'parent:90': { name: 'Group parent:90' } });
      expect(turns(plan)).toEqual([{ time, action: 'turn', issue: 90, reason: 'end', evidence: 'parent:90' }]);
    });

    it('keeps no turn for the group of an issue a pause allows that is neither ready nor slotted', () => {
      const groups = { 'parent:90': { name: 'Group parent:90', turnAt: ago(30), waitAt: ago(30) } };
      const plan = tick({ scopes: grouped({ 9: 'parent:90' }), groups, pause: { at: ago(5), reason: 'main red', allow: 9 } });
      expect(plan.groups).toEqual({ 'parent:90': { name: 'Group parent:90' } });
      expect(turns(plan)).toEqual([{ time, action: 'turn', issue: 90, reason: 'end', evidence: 'parent:90' }]);
    });

    it('keeps no turn for the group of a priority or queued issue a pause allows', () => {
      const groups = { 'parent:90': { name: 'Group parent:90', turnAt: ago(30), waitAt: ago(30) } };
      const pause = { at: ago(5), reason: 'main red', allow: 9 };
      const priority = { 9: { scope: 's9', labels: ['urgent'], group: { key: 'parent:90', name: 'Group parent:90' } } };
      const sessions = [own, session(9, 'busy')];
      for (const fields of [
        { slots: [slot(9)], scopes: priority },
        { slots: [slot(9, { queued: true })], scopes: grouped({ 9: 'parent:90' }) },
      ]) {
        const plan = tick({ ...fields, sessions, labels: { 9: fields.scopes[9].labels }, groups, pause });
        expect(plan.groups).toEqual({ 'parent:90': { name: 'Group parent:90' } });
        expect(turns(plan).map((entry) => [entry.issue, entry.reason])).toEqual([[90, 'end']]);
      }
    });

    it('prints a wait group line last for a group without a turn', () => {
      const plan = planTick(
        state({
          slots: [slot(3)],
          sessions: [own, session(3, 'busy')],
          queue: [issue(7), issue(9)],
          scopes: grouped({ 7: 'parent:60', 9: 'parent:90' }),
        }),
        one,
        now,
      );
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 7 home #60 [] Issue 7']);
      expect(plan.lines.at(-1)).toBe('wait group #90 Group parent:90');
      expect(starting(plan.lines, 'wait')).toEqual(['wait group #90 Group parent:90']);
    });

    it('names the group turn as the reason of an empty next while a ready issue waits for it', () => {
      const plan = planTick(
        state({
          slots: [slot(3, { group: 'parent:60' })],
          sessions: [own, session(3, 'busy')],
          queue: [issue(9)],
          scopes: grouped({ 3: 'parent:60', 9: 'parent:61' }),
        }),
        one,
        now,
      );
      expect(plan.lines).toContain('wait group #61 Group parent:61');
      expect(plan.next).toEqual({ issue: null, title: null, reason: 'group #61 Group parent:61' });
    });

    it('gives a blocked group no turn and no wait group line', () => {
      const scopes = grouped({ 7: 'parent:60', 8: 'parent:70' });
      const plan = planTick(state({ queue: [issue(7)], scopes, blocked: [8] }), one, now);
      expect(Object.keys(plan.groups ?? {})).toEqual(['parent:60']);
      expect(starting(plan.lines, 'wait')).toEqual([]);
    });

    it('prints no proposal line while a ready issue waits behind a stored question of its group', () => {
      const asking = slot(3, { group: 'parent:60', question: '{"questions":[]}', questionAt: ago(1) });
      const plan = tick({ slots: [asking], sessions: [own, session(3, 'idle')], queue: [issue(7)], scopes: grouped({ 7: 'parent:60' }) });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(starting(plan.lines, 'push')).toEqual([]);
      expect(starting(plan.lines, 'propose')).toEqual([]);
      expect(plan.notices).toEqual({});
    });

    describe('ready count of the spell', () => {
      const wide = { ...config, slotCap: 3, activeGroups: 3 };
      const queue = [7, 8, 9, 10].map((number) => issue(number));
      const scopes = grouped({ 7: 'parent:60', 8: 'parent:70', 9: 'parent:80', 10: 'parent:90' });
      const reason = (/** @type {number} */ number) => `same file as #${number - 6}`;
      const skips = [7, 8, 9].map((number) => ({
        time: new Date(now + minute).toISOString(),
        action: 'skip',
        issue: number,
        reason: reason(number),
        evidence: 'chore/3-x',
      }));

      /**
       * @param {Partial<TickState>} fields
       */
      function twice(fields, more = /** @type {TickState['log']} */ ([])) {
        const base = { queue, scopes, ...fields };
        const first = planTick(state(base), wide, now);
        return planTick(
          state({ ...base, groups: first.groups ?? {}, pick: first.pick, notices: first.notices, log: [...skips, ...more] }),
          wide,
          now + 2 * minute,
        );
      }

      it('hands the turn of a skipped-only group to a waiting group with an unskipped issue', () => {
        const second = twice({});
        expect(turns(second).map((entry) => [entry.issue, entry.reason])).toEqual([
          [80, 'end'],
          [90, 'start'],
        ]);
        expect(starting(second.lines, 'candidate')).toContain('candidate 10 home #90 [] Issue 10');
        expect(starting(second.lines, 'wait')).toEqual(['wait group #80 Group parent:80']);
        expect(starting(second.lines, 'propose')).toEqual([]);
        expect(second.notices).toEqual({ ownerQueue: {} });
      });

      it('prints the proposal line when every issue of the turn groups and the waiting group is skipped', () => {
        const second = twice({}, [
          { time: new Date(now + minute).toISOString(), action: 'skip', issue: 10, reason: reason(10), evidence: 'chore/3-x' },
        ]);
        expect(turns(second)).toEqual([]);
        expect(starting(second.lines, 'candidate')).toEqual([]);
        expect(starting(second.lines, 'propose')).toEqual([
          `propose 3 free slots | skipped #7 ${reason(7)} | skipped #8 ${reason(8)} | skipped #9 ${reason(9)} | skipped #10 ${reason(10)}`,
        ]);
      });

      it('keeps the turn of a skipped-only group with a slot record and ends one without', () => {
        const second = twice({
          slots: [slot(3, { group: 'parent:60' })],
          sessions: [own, session(3, 'busy')],
          scopes: { ...scopes, ...grouped({ 3: 'parent:60' }) },
        });
        expect(turns(second).map((entry) => [entry.issue, entry.reason])).toEqual([
          [80, 'end'],
          [90, 'start'],
        ]);
        expect(second.groups?.['parent:60']?.turnAt).toBeDefined();
        expect(starting(second.lines, 'candidate')).toContain('candidate 10 home #90 [] Issue 10');
        expect(starting(second.lines, 'propose')).toEqual([]);
      });

      it('keeps the turn of a skipped-only group while no waiting group has an unskipped issue', () => {
        const second = twice({ queue: [issue(7)], scopes: grouped({ 7: 'parent:60' }) });
        expect(turns(second)).toEqual([]);
        expect(second.groups?.['parent:60']?.turnAt).toBeDefined();
      });

      it.each([
        ['STOP', { stop: { at: ago(5) } }],
        ['a pause', { pause: { at: ago(5), reason: 'main red' } }],
      ])('hands no turn over under %s', (_name, held) => {
        const second = twice(held);
        expect(turns(second)).toEqual([]);
        expect(second.groups?.['parent:80']?.turnAt).toBeDefined();
        expect(second.groups?.['parent:90']?.turnAt).toBeUndefined();
      });

      it('ends one turn per waiting group with an unskipped issue, the latest skipped-only group first', () => {
        const second = twice({ queue: [...queue, issue(11)], scopes: { ...scopes, ...grouped({ 11: 'parent:95' }) } });
        expect(turns(second).map((entry) => [entry.issue, entry.reason])).toEqual([
          [80, 'end'],
          [70, 'end'],
          [90, 'start'],
          [95, 'start'],
        ]);
        expect(starting(second.lines, 'wait')).toEqual(['wait group #70 Group parent:70', 'wait group #80 Group parent:80']);
      });

      it('prints the candidate of a waiting group when a turn group has only skipped issues and a free slot remains', () => {
        const keys = { 3: 'parent:60', 4: 'parent:61', 8: 'parent:70', 10: 'parent:90' };
        const base = {
          slots: [slot(3, { group: 'parent:60' }), slot(4, { group: 'parent:61' })],
          sessions: [own, session(3, 'busy'), session(4, 'busy')],
          queue: [issue(8), issue(10)],
          scopes: grouped(keys),
        };
        const first = planTick(state(base), wide, now);
        const skip = { time: new Date(now + minute).toISOString(), action: 'skip', issue: 8, reason: reason(8), evidence: 'chore/3-x' };
        const second = planTick(state({ ...base, groups: first.groups ?? {}, pick: first.pick, log: [skip] }), wide, now + 2 * minute);
        expect(turns(second).map((entry) => [entry.issue, entry.reason])).toEqual([
          [70, 'end'],
          [90, 'start'],
        ]);
        expect(starting(second.lines, 'candidate')).toEqual(['candidate 10 home #90 [] Issue 10']);
      });

      it('prints the proposal line when every turn group with a slot record has only skipped issues', () => {
        const narrow = { ...config, slotCap: 4, activeGroups: 2 };
        const base = {
          slots: [slot(3, { group: 'parent:60' }), slot(4, { group: 'parent:61' })],
          sessions: [own, session(3, 'busy'), session(4, 'busy')],
          queue: [issue(7), issue(8), issue(10)],
          scopes: grouped({ 3: 'parent:60', 4: 'parent:61', 7: 'parent:60', 8: 'parent:61', 10: 'parent:90' }),
        };
        const first = planTick(state(base), narrow, now);
        const log = [7, 8].map((number) => ({
          time: new Date(now + minute).toISOString(),
          action: 'skip',
          issue: number,
          reason: reason(number),
          evidence: 'x',
        }));
        const second = planTick(
          state({ ...base, groups: first.groups ?? {}, pick: first.pick, notices: first.notices, log }),
          narrow,
          now + 2 * minute,
        );
        expect(turns(second)).toEqual([]);
        expect(starting(second.lines, 'candidate')).toEqual([]);
        expect(starting(second.lines, 'wait')).toEqual(['wait group #90 Group parent:90']);
        expect(starting(second.lines, 'propose')).toEqual([`propose 2 free slots | skipped #7 ${reason(7)} | skipped #8 ${reason(8)}`]);
      });

      it('hands the turn over after a worker edit resets the pick key', () => {
        const base = { slots: [slot(3, { group: 'parent:60' })], sessions: [own, session(3, 'busy')], queue, scopes };
        const first = planTick(state(base), wide, now);
        const second = planTick(
          state({ ...base, groups: first.groups ?? {}, pick: first.pick, log: skips, trees: { 'chore/3-x': 'edited' } }),
          wide,
          now + 2 * minute,
        );
        expect(second.pick?.key).not.toBe(first.pick?.key);
        expect(starting(second.lines, 'candidate')).toContain('candidate 10 home #90 [] Issue 10');
      });

      it("counts a waiting group's issue as ready while a turn group has no ready issue", () => {
        const plan = planTick(
          state({
            slots: [slot(3, { group: 'parent:60' })],
            sessions: [own, session(3, 'busy')],
            queue: [issue(9)],
            scopes: grouped({ 3: 'parent:60', 9: 'parent:61' }),
          }),
          one,
          now,
        );
        expect(starting(plan.lines, 'propose')).toEqual([]);
        expect(plan.notices).toEqual({ ownerQueue: {} });
      });
    });

    it('lists queued and priority candidates before the group candidates', () => {
      const queue = [issue(7), issue(8, ['urgent']), issue(9)];
      const plan = tick({ queue, queued: [9], scopes: { ...grouped({ 7: 'parent:60', 8: 'parent:60' }), 9: { scope: 's9', labels: [] } } });
      expect(starting(plan.lines, 'candidate')).toEqual([
        'candidate 9 queued [] Issue 9',
        'candidate 8 [urgent] Issue 8',
        'candidate 7 home #60 [] Issue 7',
      ]);
      expect(Object.keys(plan.groups ?? {})).toEqual(['parent:60']);
    });

    describe('candidate cap', () => {
      const ready = [11, 12, 13, 14, 21, 22, 23, 24];
      const scopes = grouped(Object.fromEntries(ready.map((number) => [number, `parent:${Math.floor(number / 10) * 10}`])));

      it('prints free + 2 candidates of the ready issues that the group rules allocate', () => {
        const plan = tick({ ...busySlots(2), queue: ready.map((number) => issue(number)), scopes });
        expect(candidates(plan)).toEqual([11, 21, 12, 22, 13]);
      });

      it('prints free + 2 candidates with queued and priority issues in front', () => {
        const queue = [issue(30, ['urgent']), issue(31), ...ready.map((number) => issue(number))];
        const front = { 30: { scope: 's30', labels: ['urgent'] }, 31: { scope: 's31', labels: [] } };
        const plan = tick({ ...busySlots(2), queue, queued: [31], scopes: { ...scopes, ...front } });
        expect(candidates(plan)).toEqual([31, 30, 11, 21, 12]);
      });
    });

    describe('same-wake skip tags', () => {
      const pair = { queue: [issue(7), issue(8)], scopes: grouped({ 7: 'parent:60', 8: 'parent:60' }) };
      const cut = {
        ...busySlots(4),
        queue: [7, 8, 9, 10].map((number) => issue(number)),
        scopes: grouped({ 7: 'parent:60', 8: 'parent:60', 9: 'parent:90', 10: 'parent:60' }),
      };

      it('prints home #P for a home pick and borrow #P for a second issue of the group', () => {
        expect(starting(tick(pair).lines, 'candidate')).toEqual(['candidate 7 home #60 [] Issue 7', 'candidate 8 borrow #60 [] Issue 8']);
      });

      it('appends a next #P line for the issue of a group that free + 2 cuts and none for a group without one', () => {
        expect(starting(tick(cut).lines, 'candidate')).toEqual([
          'candidate 7 home #60 [] Issue 7',
          'candidate 9 home #90 [] Issue 9',
          'candidate 8 borrow #60 [] Issue 8',
          'candidate 10 next #60 [] Issue 10',
        ]);
      });

      it('starts the later borrow #P line, not the next #P line, in the place of a skipped home #P line', () => {
        const { lines } = tick(cut);
        expect(startRule(lines, 1, [])).toEqual([7]);
        expect(startRule(lines, 1, [7])).toEqual([8]);
        expect(startRule(lines, 2, [7])).toEqual([8, 9]);
      });

      it('starts a later borrow #P line of the same group after a skipped home #P line whose stand-in is skipped', () => {
        const { lines } = tick({
          queue: [7, 8, 9].map((number) => issue(number)),
          scopes: grouped({ 7: 'parent:60', 8: 'parent:60', 9: 'parent:60' }),
        });
        expect(starting(lines, 'candidate')).toEqual([
          'candidate 7 home #60 [] Issue 7',
          'candidate 8 borrow #60 [] Issue 8',
          'candidate 9 borrow #60 [] Issue 9',
        ]);
        expect(startRule(lines, 3, [7, 8])).toEqual([9]);
      });

      it('starts no borrow line of another group after a skipped home #P line without a stand-in', () => {
        const { lines } = tick({
          queue: [7, 8, 9].map((number) => issue(number)),
          scopes: grouped({ 7: 'parent:60', 8: 'parent:60', 9: 'parent:90' }),
        });
        expect(starting(lines, 'candidate')).toEqual([
          'candidate 7 home #60 [] Issue 7',
          'candidate 9 home #90 [] Issue 9',
          'candidate 8 borrow #60 [] Issue 8',
        ]);
        expect(startRule(lines, 3, [])).toEqual([7, 9, 8]);
        expect(startRule(lines, 3, [9])).toEqual([7]);
      });

      it('makes the next #P line part of the pick key', () => {
        const base = {
          ...busySlots(4),
          queue: [7, 8, 9].map((number) => issue(number)),
          scopes: grouped({ 7: 'parent:60', 8: 'parent:60', 9: 'parent:60' }),
        };
        const without = tick(base);
        const withNext = tick({ ...base, queue: [...base.queue, issue(10)], scopes: { ...base.scopes, ...grouped({ 10: 'parent:60' }) } });
        expect(starting(withNext.lines, 'candidate').slice(0, 3)).toEqual(starting(without.lines, 'candidate'));
        expect(starting(withNext.lines, 'candidate')[3]).toBe('candidate 10 next #60 [] Issue 10');
        expect(withNext.pick?.key).not.toBe(without.pick?.key);
        const otherNext = tick({ ...base, queue: [...base.queue, issue(11)], scopes: { ...base.scopes, ...grouped({ 11: 'parent:60' }) } });
        expect(starting(otherNext.lines, 'candidate').slice(0, 3)).toEqual(starting(without.lines, 'candidate'));
        expect(otherNext.pick?.key).not.toBe(withNext.pick?.key);
      });

      it('prints the next issue of the group as home #P in pass 2 with the home issue kept', () => {
        const first = tick(pair);
        const skip = {
          time: new Date(now + minute).toISOString(),
          action: 'skip',
          issue: 7,
          reason: 'same config file as #3',
          evidence: 'chore/3-x',
        };
        const second = planTick(state({ ...pair, groups: first.groups ?? {}, pick: first.pick, log: [skip] }), config, now + 2 * minute);
        expect(second.pick).toEqual(first.pick);
        expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
        expect(starting(second.lines, 'candidate')).toEqual(['candidate 8 home #60 [] Issue 8']);
      });
    });
  });

  describe('lost claim', () => {
    /** @param {number} number */
    function claim(number) {
      return { issue: number, branch: `chore/${number}-x`, path: `${mainRoot}/.claude/worktrees/chore+${number}-x` };
    }

    /**
     * @param {number[]} numbers
     * @param {Record<number, string[]>} [labels]
     */
    function open(numbers, labels = {}) {
      return Object.fromEntries(numbers.map((number) => [number, { title: `Issue ${number}`, scope: `s${number}`, labels: labels[number] ?? [] }]));
    }

    /**
     * @param {number[]} numbers
     * @param {number} minutes
     */
    function seen(numbers, minutes) {
      return Object.fromEntries(numbers.map((number) => [String(number), ago(minutes)]));
    }

    /**
     * @param {number[]} numbers
     * @param {Partial<TickState>} [fields]
     * @param {Record<number, string[]>} [labels]
     */
    function lost(numbers, fields = {}, labels = {}) {
      return tick({ claims: numbers.map(claim), scopes: open(numbers, labels), assigned: numbers, notices: { lost: seen(numbers, 31) }, ...fields });
    }

    /** @param {Partial<Slot>} [fields] */
    function resumed(fields = {}) {
      return { ...slot(5, fields), resumedClaim: true };
    }

    const asking = { slots: [resumed({ question: '{}', questionAt: ago(2) })], sessions: [own, session(5, 'busy')] };

    it('prints no line for a claim first seen now and stores the tick time', () => {
      const plan = tick({ claims: [claim(9)], scopes: open([9]), assigned: [9] });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(plan.notices.lost).toEqual({ 9: new Date(now).toISOString() });
    });

    it('prints the resume line for a claim first seen 31 minutes ago and keeps its time', () => {
      const plan = lost([9]);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9']);
      expect(plan.notices.lost).toEqual(seen([9], 31));
    });

    it('prints no line for a claim first seen 30 minutes ago', () => {
      const plan = lost([9], { notices: { lost: seen([9], 30) } });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(plan.notices.lost).toEqual(seen([9], 30));
    });

    it('prints no line for a claim with a live session in its worktree and drops its entry', () => {
      const plan = lost([9], { sessions: [own, session(9, 'busy')] });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(plan.notices.lost).toBeUndefined();
    });

    it('drops the entry of a claim whose issue now holds a slot record', () => {
      const plan = lost([9], { slots: [slot(9)] });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(plan.notices.lost).toBeUndefined();
    });

    it('holds back a due claim with the owner label while a resumed claim stores a question', () => {
      const plan = lost([9], asking, { 9: ['asks'] });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(plan.notices.lost).toEqual(seen([9], 31));
    });

    it('does not hold back a due claim without the owner label while a resumed claim stores a question', () => {
      expect(starting(lost([9], asking).lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9']);
    });

    it('prints one line of two due claims with the owner label and the line of a due claim without it', () => {
      const plan = lost([8, 9, 10], {}, { 8: ['asks'], 9: ['asks'] });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 8 resume [asks] Issue 8', 'candidate 10 resume [] Issue 10']);
      expect(plan.notices.lost).toEqual(seen([8, 9, 10], 31));
    });

    it('holds back no claim for a stored question of an ordinary slot record', () => {
      const plan = lost([9], { slots: [slot(5, { question: '{}', questionAt: ago(2) })], sessions: [own, session(5, 'busy')] }, { 9: ['asks'] });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [asks] Issue 9']);
    });

    it('holds back a due claim with the owner label beside a resumed claim wait record without an answer and not beside an answered one', () => {
      const record = { ...resumed({ question: '{}', questionAt: ago(40) }), releasedAt: ago(10) };
      const scopes = open([5, 9], { 9: ['asks'] });
      expect(starting(lost([9], { waits: [record], scopes }).lines, 'candidate')).toEqual([]);
      const answered = { ...record, answer: 'Option A', answerAt: ago(2) };
      expect(starting(lost([9], { waits: [answered], scopes }).lines, 'candidate')).toEqual(['candidate 9 resume [asks] Issue 9']);
    });

    it('holds back no claim for a resumed claim without a question', () => {
      const plan = lost([9], { slots: [resumed()], sessions: [own, session(5, 'busy')] }, { 9: ['asks'] });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [asks] Issue 9']);
    });

    it('prints no line under STOP, a full cap, a pause for another issue or a hold without the issue and keeps the entry', () => {
      const cases = [
        { stop: { at: ago(5) } },
        busySlots(5),
        { pause: { at: ago(5), reason: 'main red', allow: 8 } },
        { hold: { at: ago(10), issues: [8] }, scopes: { ...open([9]), 8: { scope: 's8', labels: [] } } },
      ];
      for (const fields of cases) {
        const plan = lost([9], fields);
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.notices.lost).toEqual(seen([9], 31));
      }
    });

    it('prints the line of the issue a pause allows', () => {
      expect(starting(lost([9], { pause: { at: ago(5), reason: 'main red', allow: 9 } }).lines, 'candidate')).toEqual([
        'candidate 9 resume [] Issue 9',
      ]);
    });

    it('prints one line of two due claims with one free slot', () => {
      expect(starting(lost([8, 9], busySlots(4)).lines, 'candidate')).toEqual(['candidate 8 resume [] Issue 8']);
    });

    it('prints the line of a held due claim and pushes no cannot-start line for it', () => {
      const plan = lost([9], { hold: { at: ago(10), issues: [9] } });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9']);
      expect(starting(plan.lines, 'push')).toEqual([]);
    });

    it('keeps a hold and pushes a cannot-start line for a held claim that deferred its question', () => {
      const deferred = { time: ago(1), action: 'ask-deferred', issue: 9, reason: 'resumed claim question', evidence: '#5' };
      const { lines, lift } = lost([9], { ...asking, hold: { at: ago(10), issues: [9] }, log: [deferred] }, { 9: ['asks'] });
      expect(lift).toBe(false);
      expect(lines).toContain('wait hold 9');
      expect(starting(lines, 'candidate')).toEqual([]);
      expect(starting(lines, 'push')).toEqual(['push held #9 cannot start: label asks']);
    });

    it('prints one line per issue for two worktrees of one claim', () => {
      const second = { issue: 9, branch: 'chore/9-y', path: `${mainRoot}/.claude/worktrees/chore+9-y` };
      const plan = tick({
        ...busySlots(3),
        claims: [claim(9), second, claim(10)],
        scopes: open([9, 10]),
        assigned: [9, 10],
        notices: { lost: seen([9, 10], 31) },
      });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9', 'candidate 10 resume [] Issue 10']);
    });

    it('keeps the entries unchanged in the unknown and the block returns', () => {
      const block = { time: ago(60), action: 'block', issue: null, reason: 'classifier refused a push', evidence: '' };
      for (const fields of [{ sessions: undefined }, { log: [block] }]) expect(lost([9], fields).notices).toEqual({ lost: seen([9], 31) });
    });

    it('prints no line for a waiting label or an open blocker and drops the entry', () => {
      const blocked = { ...open([9]), 9: { title: 'Issue 9', scope: 's9', labels: [], blockedBy: [4] } };
      for (const plan of [lost([9], {}, { 9: ['paused'] }), lost([9], { scopes: blocked })]) {
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.notices.lost).toBeUndefined();
      }
    });

    it('prints the resume line before the candidates and names it in next', () => {
      const plan = lost([9], { queue: [issue(8)], scopes: { ...open([9]), 8: { scope: 's8', labels: [] } } });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9', 'candidate 8 home #8 [] Issue 8']);
      expect(plan.next).toEqual({ issue: 9, title: 'Issue 9', reason: null, rules: ['resume'] });
    });
  });

  describe('label cap', () => {
    const capped = { ...config, labelCaps: { tooling: 1 } };
    const toolingSlot = { slots: [slot(3)], sessions: [own, session(3, 'busy')], labels: { 3: ['tooling'] } };
    const pause = { at: ago(5), reason: 'main red' };
    const skip = { time: new Date(now + minute).toISOString(), action: 'skip', issue: 7, reason: 'same config file as #3', evidence: 'chore/3-x' };

    /** @param {number} number */
    function tooling(number) {
      return issue(number, ['tooling']);
    }

    /** @param {number[]} numbers */
    function scoped(numbers) {
      return Object.fromEntries(numbers.map((number) => [number, { title: `Issue ${number}`, scope: `s${number}`, labels: ['tooling'] }]));
    }

    /** @param {number[]} numbers */
    function lostFields(numbers) {
      return {
        claims: numbers.map((number) => ({ issue: number, branch: `chore/${number}-x`, path: `${mainRoot}/.claude/worktrees/chore+${number}-x` })),
        assigned: numbers,
        notices: { lost: Object.fromEntries(numbers.map((number) => [String(number), ago(31)])) },
      };
    }

    /**
     * @param {Partial<TickState>} fields
     * @param {import('./config.mjs').FlowConfig} [settings]
     * @param {number} [at]
     */
    function capTick(fields, settings = capped, at = now) {
      return planTick(state(fields), settings, at);
    }

    /** @param {string[]} lines */
    function toolingLines(lines) {
      return starting(lines, 'candidate').filter((line) => line.includes('[tooling'));
    }

    it('prints one tooling candidate of three with three free slots and starts it beside two product issues', () => {
      const { lines } = capTick({ ...busySlots(2), queue: [...[7, 8, 9].map(tooling), ...[10, 11, 12].map((number) => issue(number))] });
      expect(toolingLines(lines)).toEqual(['candidate 7 home #7 [tooling] Issue 7']);
      expect(startRule(lines, 3, [])).toEqual([7, 10, 11]);
    });

    it('starts no issue of a label capped at zero with free slots', () => {
      const { lines } = capTick({ ...busySlots(2), queue: [tooling(7), issue(10)] }, { ...config, labelCaps: { tooling: 0 } });
      expect(toolingLines(lines)).toEqual([]);
      expect(startRule(lines, 3, [])).toEqual([10]);
    });

    it('counts a slot record of the label, a queued one and one of a priority issue', () => {
      const records = [
        { slots: [slot(3)], labels: { 3: ['tooling'] } },
        { slots: [slot(3, { queued: true })], labels: { 3: ['tooling'] } },
        { slots: [slot(3)], labels: { 3: ['tooling', 'urgent'] } },
      ];
      for (const record of records) {
        const { lines } = capTick({ ...record, sessions: [own, session(3, 'busy')], queue: [tooling(8), issue(10)] });
        expect(toolingLines(lines)).toEqual([]);
        expect(starting(lines, 'candidate')).toEqual(['candidate 10 home #10 [] Issue 10']);
      }
    });

    it('gives an empty next with the cap cause before the order-command causes and prints a propose line', () => {
      const order = [{ number: 20, title: 'Issue 20', cause: 'label paused' }];
      const plan = capTick({ ...toolingSlot, queue: [tooling(8), tooling(9)], skipped: order });
      expect(plan.next).toEqual({
        issue: null,
        title: null,
        reason: 'no ready issue',
        skipped: [
          { issue: 8, title: 'Issue 8', cause: 'cap tooling' },
          { issue: 20, title: 'Issue 20', cause: 'label paused' },
        ],
      });
      expect(starting(plan.lines, 'propose')).toEqual(['propose 4 free slots']);
    });

    it('keeps one cap entry and the first six order-command causes', () => {
      const order = Array.from({ length: 7 }, (_, index) => ({ number: 20 + index, title: `Issue ${20 + index}`, cause: 'claimed' }));
      const plan = capTick({ ...toolingSlot, queue: [8, 9, 10].map(tooling), skipped: order });
      expect(plan.next).toEqual({
        issue: null,
        title: null,
        reason: 'no ready issue',
        skipped: [
          { issue: 8, title: 'Issue 8', cause: 'cap tooling' },
          ...order.slice(0, 6).map(({ number, title, cause }) => ({ issue: number, title, cause })),
        ],
      });
    });

    it('gives one cap entry per label in walk order and names the first capped label in labelCaps order', () => {
      const plan = capTick(
        {
          slots: [slot(3), slot(4)],
          sessions: [own, session(3, 'busy'), session(4, 'busy')],
          labels: { 3: ['tooling'], 4: ['docs'] },
          queue: [issue(10, ['docs', 'tooling']), issue(8, ['docs']), issue(9, ['tooling'])],
        },
        { ...config, labelCaps: { tooling: 1, docs: 1 } },
      );
      expect(plan.next).toEqual({
        issue: null,
        title: null,
        reason: 'no ready issue',
        skipped: [
          { issue: 10, title: 'Issue 10', cause: 'cap tooling' },
          { issue: 8, title: 'Issue 8', cause: 'cap docs' },
        ],
      });
    });

    it('prints cap causes and queued lines under STOP or a pause as it prints the other causes and queue problems', () => {
      const order = [{ number: 20, title: 'Issue 20', cause: 'label paused' }];
      const fields = {
        ...toolingSlot,
        queue: [tooling(8)],
        queued: [9, 30],
        scopes: { ...scoped([9]), 30: { title: 'Issue 30', scope: 's30', labels: [] } },
        queueProblems: { 30: 'has sub-issues' },
        skipped: order,
      };
      for (const [held, reason] of /** @type {const} */ ([
        [{ stop: { at: ago(5) } }, 'stop'],
        [{ pause }, 'pause main red'],
      ])) {
        const plan = capTick({ ...fields, ...held });
        expect(starting(plan.lines, 'queued')).toEqual(['queued 30 has sub-issues', 'queued 9 cap tooling']);
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.next).toEqual({
          issue: null,
          title: null,
          reason,
          skipped: [
            { issue: 8, title: 'Issue 8', cause: 'cap tooling' },
            { issue: 20, title: 'Issue 20', cause: 'label paused' },
          ],
        });
      }
    });

    describe('with a full cap', () => {
      it('prints a queued line for a queued issue and keeps it out of dequeue and next', () => {
        const plan = capTick({ ...toolingSlot, queued: [8], scopes: scoped([8]) });
        expect(starting(plan.lines, 'queued')).toEqual(['queued 8 cap tooling']);
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.dequeue).toEqual([]);
        expect(plan.next).toEqual({ issue: null, title: null, reason: 'no ready issue' });
      });

      it('prints no candidate line for a priority issue', () => {
        expect(starting(capTick({ ...toolingSlot, queue: [issue(8, ['tooling', 'urgent'])] }).lines, 'candidate')).toEqual([]);
      });

      it('prints the candidate line of the issue a pause allows', () => {
        const plan = capTick({ ...toolingSlot, pause: { ...pause, allow: 9 }, queue: [tooling(9)] });
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 [tooling] Issue 9']);
      });

      it('prints no resume line for a due lost claim and keeps its entry', () => {
        const plan = capTick({ ...toolingSlot, ...lostFields([9]), scopes: scoped([9]) });
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.notices.lost).toEqual({ 9: ago(31) });
      });

      it('prints the resume line of a due lost claim that the pause allows', () => {
        const plan = capTick({ ...toolingSlot, ...lostFields([9]), pause: { ...pause, allow: 9 }, scopes: scoped([9]) });
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [tooling] Issue 9']);
      });

      it('pushes once per hold that a held issue cannot start for the cap', () => {
        const hold = { at: ago(10), issues: [8] };
        const fields = { ...toolingSlot, hold, queue: [tooling(8)], scopes: scoped([8]) };
        const first = capTick(fields);
        expect(starting(first.lines, 'push')).toEqual(['push held #8 cannot start: cap tooling']);
        expect(first.notices.hold).toEqual({ at: hold.at, pushed: [8] });
        expect(starting(capTick({ ...fields, notices: first.notices }).lines, 'push')).toEqual([]);
      });

      it('pushes the cap as the cause of a held due lost claim', () => {
        const plan = capTick({ ...toolingSlot, ...lostFields([9]), hold: { at: ago(10), issues: [9] }, scopes: scoped([9]) });
        expect(starting(plan.lines, 'push')).toEqual(['push held #9 cannot start: cap tooling']);
      });
    });

    describe('with room for one', () => {
      it('prints the resume line of a due lost claim and no new candidate line of the label', () => {
        const plan = capTick({ ...lostFields([9]), queue: [tooling(10)], scopes: scoped([9]) });
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [tooling] Issue 9']);
      });

      it('prints only the resume line of the lower of two due lost claims', () => {
        const plan = capTick({ ...lostFields([8, 9]), scopes: scoped([8, 9]) });
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 8 resume [tooling] Issue 8']);
        expect(plan.notices.lost).toEqual({ 8: ago(31), 9: ago(31) });
      });

      it('gives the room to the issue a pause allows before a queued issue of the label', () => {
        const plan = capTick({ pause: { ...pause, allow: 10 }, queue: [tooling(10)], queued: [8], scopes: scoped([8]) });
        expect(starting(plan.lines, 'queued')).toEqual(['queued 8 cap tooling']);
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 10 [tooling] Issue 10']);
      });
    });

    it('keeps the place of a capped issue for the tick after the slot record goes', () => {
      const queue = [tooling(8), issue(10), issue(11)];
      expect(toolingLines(capTick({ ...toolingSlot, queue }).lines)).toEqual([]);
      expect(candidates(capTick({ queue }))).toEqual([8, 10, 11]);
    });

    it('gives the turn of one active group to the product group, not the capped group', () => {
      const plan = capTick({ ...toolingSlot, queue: [tooling(8), issue(10)] }, { ...capped, activeGroups: 1 });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 10 home #10 [] Issue 10']);
      expect(Object.keys(plan.groups ?? {})).toEqual(['issue:10']);
    });

    describe('with a slot record in the turn group', () => {
      /** @param {Record<number, number>} parents */
      function turnFields(parents) {
        return {
          slots: [slot(3, { group: 'parent:60' })],
          sessions: [own, session(3, 'busy')],
          queue: Object.keys(parents).map((number) => tooling(Number(number))),
          scopes: Object.fromEntries(
            Object.entries(parents).map(([number, parent]) => [
              number,
              { title: `Issue ${number}`, scope: `s${number}`, labels: ['tooling'], group: { key: `parent:${parent}`, name: `Group ${parent}` } },
            ]),
          ),
        };
      }

      const one = { ...capped, activeGroups: 1 };

      it('gives no room to an issue of a waiting group and prints the issue of the turn group', () => {
        const plan = capTick(turnFields({ 7: 50, 9: 60 }), one);
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 borrow #60 [tooling] Issue 9']);
        expect(starting(plan.lines, 'wait group')).toEqual(['wait group #50 Group 50']);
        expect(plan.next).toMatchObject({ issue: 9 });
        expect(plan.next).not.toHaveProperty('skipped');
      });

      it('prints a wait group line for each waiting group of the label', () => {
        const plan = capTick(turnFields({ 7: 50, 8: 55, 9: 60 }), one);
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 borrow #60 [tooling] Issue 9']);
        expect(starting(plan.lines, 'wait group')).toEqual(['wait group #50 Group 50', 'wait group #55 Group 55']);
        expect(plan.next).toMatchObject({ issue: 9 });
        expect(plan.next).not.toHaveProperty('skipped');
      });

      it('pushes no cap for a held issue of the turn group and logs its turn once', () => {
        const plan = capTick({ ...turnFields({ 7: 50, 9: 60 }), hold: { at: ago(10), issues: [7, 9] } }, one);
        expect(starting(plan.lines, 'push')).toEqual([]);
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 borrow #60 [tooling] Issue 9']);
        expect(plan.notices.hold).toBeUndefined();
        expect(plan.log.filter((entry) => entry.action === 'turn')).toEqual([
          { time: new Date(now).toISOString(), action: 'turn', issue: 60, reason: 'start', evidence: 'parent:60' },
        ]);
      });
    });

    it('prints kept for a skipped candidate of the label and no candidate line for the next issue of the label', () => {
      const base = { queue: [tooling(7), tooling(8), issue(10)] };
      const first = capTick(base);
      expect(toolingLines(first.lines)).toEqual(['candidate 7 home #7 [tooling] Issue 7']);
      const second = capTick({ ...base, groups: first.groups ?? {}, pick: first.pick, log: [skip] }, capped, now + 2 * minute);
      expect(second.pick).toEqual(first.pick);
      expect(starting(second.lines, 'kept')).toEqual(['kept 7 same config file as #3']);
      expect(toolingLines(second.lines)).toEqual([]);
    });

    it('keeps every cap of an issue with two capped labels when a skipped issue frees a turn', () => {
      const labels = [['docs'], ['tooling', 'docs'], ['tooling'], []];
      const parents = [62, 60, 61, 60];
      const queue = labels.map((issueLabels, index) => issue(10 + index, issueLabels));
      const scopes = Object.fromEntries(
        queue.map((entry, index) => [
          entry.number,
          {
            title: entry.title,
            scope: `s${entry.number}`,
            labels: entry.labels,
            group: { key: `parent:${parents[index]}`, name: `Group ${parents[index]}` },
          },
        ]),
      );
      const turn = { name: 'Group', turnAt: ago(60), waitAt: ago(60) };
      const plan = capTick(
        { queue, scopes, groups: { 'parent:62': turn, 'parent:61': turn }, log: [{ ...skip, issue: 10 }] },
        { ...config, labelCaps: { tooling: 1, docs: 1 }, activeGroups: 2 },
      );
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 12 home #61 [tooling] Issue 12', 'candidate 13 home #60 [] Issue 13']);
    });

    it('caps nothing without labelCaps', () => {
      expect(toolingLines(capTick({ queue: [7, 8, 9].map(tooling) }, config).lines)).toHaveLength(3);
    });
  });
});

describe('owner wait', () => {
  const question = '{"questions":[{"question":"Which one?"}]}';
  const answered = { answer: 'Option A', answerAt: ago(2) };

  /**
   * @param {number} minutes
   * @param {Partial<Slot>} [fields]
   */
  function asking(minutes, fields = {}) {
    return slot(3, { question, questionAt: ago(minutes), questionAskedAt: ago(minutes - 1), ...fields });
  }

  /**
   * @param {number} issue
   * @param {Partial<WaitRecord>} [fields]
   * @returns {WaitRecord}
   */
  function wait(issue, fields = {}) {
    return { ...slot(issue, { question, questionAt: ago(40), questionAskedAt: ago(39) }), releasedAt: ago(10), ...fields };
  }

  /**
   * @param {number[]} numbers
   * @param {Record<number, string[]>} [labels]
   */
  function open(numbers, labels = {}) {
    return Object.fromEntries(numbers.map((number) => [number, { title: `Issue ${number}`, scope: `s${number}`, labels: labels[number] ?? [] }]));
  }

  /** @param {number} number */
  function claimOf(number) {
    return { issue: number, branch: `chore/${number}-x`, path: `${mainRoot}/.claude/worktrees/chore+${number}-x` };
  }

  /**
   * @param {number[]} numbers
   * @param {Record<number, string[]>} [labels]
   */
  function resumable(numbers, labels = {}) {
    const trees = Object.fromEntries(numbers.map((number) => [claimOf(number).path, `t${number}`]));
    return { claims: numbers.map(claimOf), assigned: numbers, scopes: open(numbers, labels), trees };
  }

  describe('dueWaits', () => {
    /**
     * @param {Partial<TickState>} fields
     * @param {import('./config.mjs').FlowConfig} [settings]
     */
    function due(fields, settings = config) {
      return dueWaits(state(fields), settings, now);
    }

    const idle = { sessions: [own, session(3, 'idle')] };

    it('gives a question asked 21 minutes ago of an idle session and not one asked 20 minutes ago', () => {
      expect(due({ ...idle, slots: [asking(21)] })).toEqual([{ issue: 3, questionAt: ago(21) }]);
      expect(due({ ...idle, slots: [asking(20)] })).toEqual([]);
    });

    it('moves the limit with ownerWaitMinutes', () => {
      const longer = { ...config, ownerWaitMinutes: 30 };
      expect(due({ ...idle, slots: [asking(21)] }, longer)).toEqual([]);
      expect(due({ ...idle, slots: [asking(31)] }, longer)).toEqual([{ issue: 3, questionAt: ago(31) }]);
    });

    it('gives an orphan and no busy or waiting session', () => {
      expect(due({ slots: [asking(21)] })).toEqual([{ issue: 3, questionAt: ago(21) }]);
      for (const status of ['busy', 'waiting']) expect(due({ slots: [asking(21)], sessions: [own, session(3, status)] })).toEqual([]);
    });

    it('gives no question without questionAt or questionAskedAt and no slot without a question', () => {
      const { questionAt: _at, ...untimed } = asking(21);
      const { questionAskedAt: _asked, ...unasked } = asking(21);
      for (const record of [untimed, unasked, slot(3)]) expect(due({ ...idle, slots: [record] })).toEqual([]);
    });

    it('gives nothing under STOP, under an open block or with unknown sessions', () => {
      const block = { time: ago(60), action: 'block', issue: null, reason: 'classifier refused a push', evidence: '' };
      const cases = [{ stop: { at: ago(5) } }, { log: [block] }, { sessions: undefined }, { sessions: [session(3, 'idle')] }];
      for (const fields of cases) expect(due({ ...idle, slots: [asking(21)], ...fields })).toEqual([]);
    });
  });

  describe('planTick', () => {
    it('prints the question of an unanswered wait record once and again after stallMinutes', () => {
      const first = tick({ waits: [wait(3, { questionAskedAt: undefined })], scopes: open([3]) });
      expect(starting(first.lines, 'question')).toEqual(['question 3']);
      expect(first.marks).toEqual([{ issue: 3, fields: { questionAskedAt: new Date(now).toISOString() } }]);
      expect(first.waitDrops).toEqual([]);
      expect(starting(tick({ waits: [wait(3, { questionAskedAt: ago(29) })], scopes: open([3]) }).lines, 'question')).toEqual([]);
      expect(starting(tick({ waits: [wait(3, { questionAskedAt: ago(31) })], scopes: open([3]) }).lines, 'question')).toEqual(['question 3']);
    });

    it('prints no respawn, nudge or ask line for a wait record with or without a session', () => {
      const stalled = wait(3, { heartbeat: ago(60), phaseAt: ago(60), claimedAt: ago(90), terminal: 't3' });
      for (const sessions of [[own], [own, session(3, 'idle')]]) {
        const plan = tick({ waits: [stalled], scopes: open([3]), sessions });
        expect(plan.waitDrops).toEqual([]);
        for (const prefix of ['respawn', 'nudge', 'ask']) expect(starting(plan.lines, prefix)).toEqual([]);
      }
    });

    it('lists an unanswered wait record as an owner question since its questionAt and an approval with the planning label', () => {
      const planConfig = parseConfig(JSON.stringify({ ...fixture, labels: { ...fixture.labels, planning: 'plan-label' } }), 'fixture.json');
      const question = planTick(state({ waits: [wait(3)], scopes: open([3]) }), config, now).ownerQueue;
      expect(question).toContainEqual(expect.objectContaining({ kind: 'question', key: '#3', since: ago(40) }));
      const approval = planTick(state({ waits: [wait(3)], scopes: open([3], { 3: ['plan-label'] }), labels: {} }), planConfig, now);
      expect(approval.approvals).toEqual([{ issue: 3, title: 'Issue 3' }]);
      expect(approval.ownerQueue).toContainEqual(expect.objectContaining({ kind: 'approval', key: '#3', since: ago(40) }));
    });

    it('lists no old pull request of the branch of a wait record', () => {
      const pullRequest = {
        number: 40,
        title: 'PR 40',
        headRefName: 'chore/3-x',
        createdAt: ago(25 * 60),
        failedChecks: [],
        unfinished: false,
        isCrossRepository: false,
      };
      const plan = planTick(state({ waits: [wait(3)], scopes: open([3]), pullRequests: [pullRequest] }), config, now);
      expect(plan.ownerQueue?.filter((entry) => entry.kind === 'pr')).toEqual([]);
    });

    it('lists an old pull request of a fork on the branch of a wait record', () => {
      const pullRequest = {
        number: 40,
        title: 'PR 40',
        headRefName: 'chore/3-x',
        createdAt: ago(25 * 60),
        failedChecks: [],
        unfinished: false,
        isCrossRepository: true,
      };
      const plan = planTick(state({ waits: [wait(3)], scopes: open([3]), pullRequests: [pullRequest] }), config, now);
      expect(plan.ownerQueue?.filter((entry) => entry.kind === 'pr').map((entry) => entry.key)).toEqual(['#40']);
    });

    it('prints no lost-claim resume line and stores no lost entry for an issue with a wait record', () => {
      const plan = tick({ ...resumable([9]), waits: [wait(9)], notices: { lost: { 9: ago(31) } } });
      expect(starting(plan.lines, 'candidate')).toEqual([]);
      expect(plan.notices.lost).toBeUndefined();
    });

    it('counts an assigned issue with an answered wait record as no owner action', () => {
      const plan = tick({ ...resumable([9]), waits: [wait(9, answered)] });
      expect(plan.owner).toEqual([]);
      expect(plan.ownerQueue).toEqual([]);
      expect(tick(resumable([9])).owner).toEqual([{ issue: 9, title: 'Issue 9', blocks: [] }]);
    });

    it('prints the resume line of an answered wait record before a due lost claim and a queued issue and names it in next', () => {
      const plan = tick({
        ...resumable([9, 12]),
        scopes: open([8, 9, 12]),
        waits: [wait(9, answered)],
        notices: { lost: { 12: ago(31) } },
        queue: [issue(8)],
        queued: [8],
      });
      expect(starting(plan.lines, 'candidate')).toEqual([
        'candidate 9 resume [] Issue 9',
        'candidate 12 resume [] Issue 12',
        'candidate 8 queued [] Issue 8',
      ]);
      expect(plan.next).toEqual({ issue: 9, title: 'Issue 9', reason: null, rules: ['resume'] });
    });

    it('prints two answered wait records in the order of answerAt', () => {
      const plan = tick({ ...resumable([9, 10]), waits: [wait(9, { ...answered, answerAt: ago(1) }), wait(10, { ...answered, answerAt: ago(5) })] });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 10 resume [] Issue 10', 'candidate 9 resume [] Issue 9']);
    });

    it('prints no resume line with no free slot, under STOP, under a pause for another issue or without a worktree', () => {
      const base = { ...resumable([9]), waits: [wait(9, answered)] };
      const cases = [
        busySlots(5),
        { stop: { at: ago(5) } },
        { pause: { at: ago(5), reason: 'main red', allow: 8 } },
        { trees: {} },
        { trees: { [claimOf(9).path]: '-' } },
      ];
      for (const fields of cases) {
        const plan = tick({ ...base, ...fields });
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.waitDrops).toEqual([]);
      }
    });

    it('prints the resume line of an answered wait record of an unassigned issue with a worktree', () => {
      const plan = tick({ scopes: open([9]), trees: { [claimOf(9).path]: 't9' }, waits: [wait(9, answered)] });
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9']);
    });

    it('prints the resume line for the issue a pause allows and during a hold without the issue', () => {
      const base = { ...resumable([9]), waits: [wait(9, answered)] };
      const cases = [{ pause: { at: ago(5), reason: 'main red', allow: 9 } }, { hold: { at: ago(10), issues: [8] }, scopes: open([8, 9]) }];
      for (const fields of cases) expect(starting(tick({ ...base, ...fields }).lines, 'candidate')).toEqual(['candidate 9 resume [] Issue 9']);
    });

    it('closes the idle tab of an answered wait record and prints no resume line beside its live session', () => {
      const base = busySlots(4);
      const record = { name: '9-x', sessionId: 's9', branch: 'chore/9-x', issue: 9, at: ago(5) };
      const plan = tick({
        ...base,
        ...resumable([9]),
        scopes: open([8, 9]),
        sessions: [...base.sessions, session(9, 'idle')],
        tabs: [record],
        waits: [wait(9, answered)],
        queue: [issue(8)],
        queued: [8],
      });
      expect(starting(plan.lines, 'close-tab')).toEqual(['close-tab 9-x idle']);
      expect(starting(plan.lines, 'candidate')).toEqual(['candidate 8 queued [] Issue 8']);
    });

    describe('label cap', () => {
      /** @param {number} number */
      function tooling(number) {
        return issue(number, ['tooling']);
      }

      /**
       * @param {Partial<TickState>} fields
       * @param {number} cap
       */
      function capTick(fields, cap) {
        return planTick(state(fields), { ...config, labelCaps: { tooling: cap } }, now);
      }

      it('gives no room to a ready issue and a due lost claim of the label of an unanswered wait record', () => {
        const plan = capTick(
          {
            ...resumable([9, 12], { 9: ['tooling'], 12: ['tooling'] }),
            scopes: open([8, 9, 12], { 8: ['tooling'], 9: ['tooling'], 12: ['tooling'] }),
            waits: [wait(9)],
            notices: { lost: { 12: ago(31) } },
            queue: [tooling(8)],
          },
          1,
        );
        expect(starting(plan.lines, 'candidate')).toEqual([]);
        expect(plan.next).toMatchObject({ issue: null, skipped: [{ issue: 8, title: 'Issue 8', cause: 'cap tooling' }] });
        expect(plan.notices.lost).toEqual({ 12: ago(31) });
      });

      it('prints the resume line of an answered wait record of a label capped at zero', () => {
        const plan = capTick({ ...resumable([9], { 9: ['tooling'] }), waits: [wait(9, answered)] }, 0);
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [tooling] Issue 9']);
        expect(plan.next).toEqual({ issue: 9, title: 'Issue 9', reason: null, rules: ['resume'] });
      });

      it('takes no second room for the resume line of an answered wait record', () => {
        const plan = capTick(
          {
            ...busySlots(3),
            ...resumable([9], { 9: ['tooling'] }),
            scopes: open([8, 9], { 8: ['tooling'], 9: ['tooling'] }),
            waits: [wait(9, answered)],
            queue: [tooling(8)],
          },
          2,
        );
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 9 resume [tooling] Issue 9', 'candidate 8 home #8 [tooling] Issue 8']);
      });

      it('drops a wait record of a closed issue or of an issue with a slot record and counts the issue once', () => {
        const closed = tick({ waits: [wait(9)] });
        expect(closed.waitDrops).toEqual([9]);
        expect(closed.lines.filter((line) => / 9( |$)/.test(line))).toEqual([]);
        const plan = capTick(
          {
            slots: [slot(9)],
            sessions: [own, session(9, 'busy')],
            labels: { 9: ['tooling'] },
            scopes: open([8, 9], { 8: ['tooling'], 9: ['tooling'] }),
            waits: [wait(9)],
            queue: [tooling(8)],
          },
          2,
        );
        expect(plan.waitDrops).toEqual([9]);
        expect(starting(plan.lines, 'question')).toEqual([]);
        const block = { time: ago(60), action: 'block', issue: null, reason: 'classifier refused a push', evidence: '' };
        for (const fields of [{ sessions: undefined }, { log: [block] }]) expect(tick({ waits: [wait(9)], ...fields }).waitDrops).toEqual([]);
        expect(starting(plan.lines, 'candidate')).toEqual(['candidate 8 home #8 [tooling] Issue 8']);
      });
    });
  });
});

/**
 * @param {string[]} lines
 * @param {number} free
 * @param {number[]} skipped
 * @returns {number[]}
 */
function startRule(lines, free, skipped) {
  const parsed = candidateLines(lines);
  /** @type {number[]} */
  const started = [];
  const used = new Set();
  const blocking = new Set();
  const blocked = (/** @type {typeof parsed[number]} */ line) => line.kind === 'borrow' && [...blocking].some((group) => group !== line.group);
  for (const [index, line] of parsed.entries()) {
    if (started.length >= free) break;
    if (used.has(index) || line.kind === 'next' || blocked(line)) continue;
    used.add(index);
    const number = skipped.includes(line.number) ? standInOf(parsed, index, used, skipped) : line.number;
    if (number !== undefined) started.push(number);
    else if (line.kind === 'home') blocking.add(line.group);
  }
  return started;
}

/** @param {string[]} lines */
function candidateLines(lines) {
  return lines.flatMap((line) => {
    const match = /^candidate (\d+) (?:(home|borrow|next) #(\d+) )?/.exec(line);
    return match ? [{ number: Number(match[1]), kind: match[2] ?? 'front', group: match[3] }] : [];
  });
}

/**
 * @param {ReturnType<typeof candidateLines>} parsed
 * @param {number} index
 * @param {Set<number>} used
 * @param {number[]} skipped
 * @returns {number | undefined}
 */
function standInOf(parsed, index, used, skipped) {
  const { group, kind } = /** @type {typeof parsed[number]} */ (parsed[index]);
  if (kind === 'front') return undefined;
  const borrow = parsed.findIndex((other, at) => at > index && !used.has(at) && other.kind === 'borrow' && other.group === group);
  const stand = borrow >= 0 ? borrow : parsed.findIndex((other) => other.kind === 'next' && other.group === group);
  if (stand < 0) return undefined;
  used.add(stand);
  const number = parsed[stand]?.number;
  return number !== undefined && !skipped.includes(number) ? number : undefined;
}

function nestedTree() {
  const base = mkdtempSync(join(tmpdir(), 'flow-nested-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const outer = join(base, 'outer');
  const nested = join(outer, 'nested');
  const calls = join(base, 'calls');
  mkdirSync(calls);
  const git = (/** @type {string[]} */ ...args) => {
    const { status, stdout } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
      encoding: 'utf8',
      env,
    });
    expect(status).toBe(0);
    return stdout.trim();
  };
  git('init', '--quiet', '--template=', '--separate-git-dir', join(base, 'outer.git'), outer);
  git('-C', outer, 'commit', '--quiet', '--allow-empty', '-m', 'one');
  git('init', '--quiet', '--template=', '--separate-git-dir', join(base, 'nested.git'), nested);
  writeFileSync(join(nested, '.gitattributes'), 'a.txt filter=own\n');
  writeFileSync(join(nested, 'a.txt'), 'a\n');
  git('-C', nested, 'add', '.');
  git('-C', nested, 'commit', '--quiet', '-m', 'one');
  git('-C', outer, 'add', 'nested');
  const monitor = join(base, 'monitor');
  const filter = join(base, 'filter');
  writeFileSync(monitor, `#!/bin/sh\n: > '${join(calls, 'monitor')}'\nexit 1\n`, { mode: 0o755 });
  writeFileSync(filter, `#!/bin/sh\n: > '${join(calls, 'filter')}'\ncat\n`, { mode: 0o755 });
  git('-C', nested, 'config', 'core.fsmonitor', monitor);
  git('-C', nested, 'config', 'filter.own.clean', filter);
  expect(readdirSync(calls)).toEqual([]);
  let stamp = 1_000_000_000;
  /** @type {{ command: string, status: number | null, calls: string[] }[]} */
  const runs = [];
  return {
    outer,
    runs,
    read: (/** @type {string[]} */ command) => {
      stamp += 1;
      utimesSync(join(nested, 'a.txt'), stamp, stamp);
      const { status, stdout } = spawnSync(/** @type {string} */ (command[0]), command.slice(1), { encoding: 'utf8', env });
      runs.push({ command: command.join(' '), status, calls: readdirSync(calls) });
      for (const name of readdirSync(calls)) rmSync(join(calls, name));
      return stdout.trim();
    },
    holds: () => ({
      entry: git('-C', outer, 'ls-files', '-s').startsWith('160000 '),
      monitor: git('-C', nested, 'config', '--get', 'core.fsmonitor') === monitor,
      filter: git('-C', nested, 'config', '--get', 'filter.own.clean') === filter,
    }),
    remove: () => rmSync(base, { recursive: true, force: true }),
  };
}

describe('cli tick', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function tickRepo(ownId = 'own') {
    const repo = mkdtempSync(join(tmpdir(), 'flow-tick-'));
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
    const commonDir = join(repo, '.git');
    const dir = slotsDir(commonDir, fixture.stateDir);
    mkdirSync(dir, { recursive: true });
    const heartbeat = new Date(Date.now() - 31 * minute).toISOString();
    const claimedAt = new Date(Date.now() - 60 * minute).toISOString();
    writeFileSync(join(dir, '3.json'), JSON.stringify({ issue: 3, branch: 'chore/3-x', claimedAt, ready: true, pid: 1, sessionId: 's3', heartbeat }));
    writeFileSync(join(dir, '4.json'), JSON.stringify({ issue: 4, branch: 'chore/4-x', claimedAt, ready: true, pid: 1, sessionId: 's4', heartbeat }));
    const loose = join(repo, '.claude/worktrees/gone');
    /** @type {string[]} */
    const reads = [];
    const issueJson = (/** @type {string} */ label) =>
      JSON.stringify({ state: 'OPEN', assignees: [], labels: [{ name: label }], url: '', projectItems: [] });
    /** @type {Record<string, string | (() => string)>} */
    const table = {
      'git rev-parse --path-format=absolute --git-common-dir': commonDir,
      'claude agents --json': JSON.stringify([
        { pid: 13, cwd: join(repo, '.claude/worktrees/chore+3-x'), sessionId: 's3', name: '3-x', status: 'busy' },
        { pid: 14, cwd: join(repo, '.claude/worktrees/chore+4-x'), sessionId: 's4', name: '4-x', status: 'waiting' },
        { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
      ]),
      'claude auth status --json': () => {
        throw new Error('auth read failed');
      },
      'make order --json': JSON.stringify({ issues: [{ number: 9, title: 'Nine', labels: [] }], closable: [] }),
      'git remote': 'upstream\n',
      'git remote get-url upstream': 'git@github-personal:o/r.git',
      'gh api --paginate repos/o/r/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv':
        [3, 4, 7, 9, 10, 12, 15].map((number) => `${number}\tOWNER\tfalse`).join('\n'),
      'git branch --format=%(refname:short)': 'trunk',
      'git branch -r --format=%(refname:short)': 'origin/trunk',
      'gh issue view -R o/r 3 --json title,state,assignees,labels,url,projectItems,parent': issueJson('urgent'),
      'gh issue view -R o/r 4 --json title,state,assignees,labels,url,projectItems,parent': issueJson('paused'),
      'gh issue list -R o/r --state open --limit 500 --json number,title,subIssuesSummary,subIssues': '[]',
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems':
        JSON.stringify([
          { number: 9, body: 'Nine body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } },
          {
            number: 12,
            body: 'Twelve body',
            comments: [{ body: 'scope note' }],
            assignees: [{ login: 'a' }],
            labels: [{ name: 'urgent' }],
            parent: null,
            blockedBy: { nodes: [] },
          },
        ]),
      'gh pr list -R o/r --state open --limit 100 --json number,title,headRefName,createdAt,statusCheckRollup,isCrossRepository': '[]',
      'git worktree list --porcelain': [
        `worktree ${repo}`,
        'HEAD abc',
        'branch refs/heads/trunk',
        '',
        `worktree ${loose}`,
        'HEAD def',
        'detached',
        '',
      ].join('\n'),
      [`git -c core.fsmonitor=false --no-optional-locks -C ${repo} rev-parse HEAD`]: 'abc',
      [`git -c core.fsmonitor=false --no-optional-locks -C ${repo} status --porcelain --ignore-submodules=all`]: ' M a.txt',
      [`git -c core.fsmonitor=false --no-optional-locks -C ${repo} diff-index -p --ignore-submodules=all HEAD`]: 'diff a.txt',
    };
    /** @type {Record<string, number | undefined>} */
    const buffers = {};
    const read = (/** @type {string[]} */ command, /** @type {number | undefined} */ maxBuffer) => {
      const key = command.join(' ');
      reads.push(key);
      buffers[key] = maxBuffer;
      const answer = table[key];
      if (answer === undefined) throw new Error(`unexpected read: ${key}`);
      return typeof answer === 'function' ? answer() : answer;
    };
    const env = { CLAUDE_CODE_SESSION_ID: ownId, XDG_STATE_HOME: process.env.XDG_STATE_HOME };
    const flow = () => cli(['tick', '--root', repo], env, read);
    const home = stateHome(commonDir, env) ?? '';
    return { repo, loose, stateRoot: join(commonDir, fixture.stateDir), home, dir, table, reads, buffers, read, flow };
  }

  it('keeps a skip verdict on a second run with the same facts', () => {
    const { repo, loose, stateRoot, reads, read, flow } = tickRepo();
    expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 9 home #9 [] Nine']);
    const stored = JSON.parse(readFileSync(join(stateRoot, 'pick.json'), 'utf8'));
    expect(stored.key).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.parts.candidates).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.parts.trees[repo]).toMatch(/^[0-9a-f]{64}$/);
    expect(reads).toEqual(
      expect.arrayContaining([
        `git -c core.fsmonitor=false --no-optional-locks -C ${repo} rev-parse HEAD`,
        `git -c core.fsmonitor=false --no-optional-locks -C ${repo} status --porcelain --ignore-submodules=all`,
        `git -c core.fsmonitor=false --no-optional-locks -C ${repo} diff-index -p --ignore-submodules=all HEAD`,
      ]),
    );
    expect(reads.filter((key) => key.startsWith(`git -C ${loose}`))).toEqual([]);
    cli(['note', 'skip', '9', 'same config file as #3', 'chore/3-x', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read);
    const second = flow().split('\n');
    expect(starting(second, 'kept')).toEqual(['kept 9 same config file as #3']);
    expect(starting(second, 'candidate')).toEqual([]);
  });

  it('keeps an issue title with a line break on one candidate line', () => {
    const { table, flow } = tickRepo();
    table['make order --json'] = JSON.stringify({ issues: [{ number: 9, title: 'Nine\nx', labels: [] }], closable: [] });
    expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 9 home #9 [] Nine x']);
  });

  it('asks for judgment again after a changed diff', () => {
    const { repo, table, read, flow } = tickRepo();
    flow();
    cli(['note', 'skip', '9', 'same config file as #3', 'chore/3-x', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read);
    table[`git -c core.fsmonitor=false --no-optional-locks -C ${repo} diff-index -p --ignore-submodules=all HEAD`] = 'diff a.txt b.txt';
    expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 9 home #9 [] Nine']);
  });

  it('fails the tick when a tree read of a listed path fails', () => {
    const { repo, table, stateRoot, flow } = tickRepo();
    table[`git -c core.fsmonitor=false --no-optional-locks -C ${repo} diff-index -p --ignore-submodules=all HEAD`] = () => {
      throw new Error('diff failed');
    };
    expect(flow).toThrow('diff failed');
    expect(existsSync(join(stateRoot, 'pick.json'))).toBe(false);
  });

  it('reads a diff larger than the default buffer of a command read', () => {
    const { repo, buffers, flow } = tickRepo();
    flow();
    const maxBuffer = buffers[`git -c core.fsmonitor=false --no-optional-locks -C ${repo} diff-index -p --ignore-submodules=all HEAD`];
    expect(
      [`rev-parse HEAD`, 'status --porcelain --ignore-submodules=all'].map(
        (args) => buffers[`git -c core.fsmonitor=false --no-optional-locks -C ${repo} ${args}`],
      ),
    ).toEqual([maxBuffer, maxBuffer]);
    const size = 2 * 1024 * 1024;
    expect(readCommand([process.execPath, '-e', `process.stdout.write('x'.repeat(${size}))`], undefined, maxBuffer)).toHaveLength(size);
    expect(() => readCommand([process.execPath, '-e', `process.stdout.write('x'.repeat(${size}))`])).toThrow();
  });

  it('reads the trees of a listed path with a nested repository entry only in its own repository', () => {
    const { repo, stateRoot, table, read } = tickRepo();
    const tree = nestedTree();
    try {
      table['git worktree list --porcelain'] = [
        `worktree ${repo}`,
        'HEAD abc',
        'branch refs/heads/trunk',
        '',
        `worktree ${tree.outer}`,
        'HEAD def',
        'detached',
        '',
      ].join('\n');
      const env = { CLAUDE_CODE_SESSION_ID: 'own', XDG_STATE_HOME: process.env.XDG_STATE_HOME };
      cli(['tick', '--root', repo], env, (command, maxBuffer) => (command.includes(tree.outer) ? tree.read(command) : read(command, maxBuffer)));
      expect(tree.runs.filter(({ status, calls }) => status !== 0 || calls.length > 0)).toEqual([]);
      expect(tree.runs).toHaveLength(3);
      expect(tree.holds()).toEqual({ entry: true, monitor: true, filter: true });
      expect(JSON.parse(readFileSync(join(stateRoot, 'pick.json'), 'utf8')).parts.trees[tree.outer]).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      tree.remove();
    }
  });

  it('prints the lines and writes the marks, the log and the notices', () => {
    const { repo, stateRoot, dir, table, flow } = tickRepo();
    const soon = new Date(Date.now() + 60 * minute).toISOString();
    table['claude auth status --json'] = JSON.stringify({ loginExpiresAt: soon });
    const held = JSON.parse(readFileSync(join(dir, '4.json'), 'utf8'));
    writeFileSync(join(dir, '4.json'), JSON.stringify({ ...held, question: '{"questions":[]}', questionAt: held.heartbeat }));
    expect(flow().split('\n')).toEqual([
      'ask 3 busy, heartbeat 31m old',
      'question 4',
      `push login expires at ${soon}`,
      'candidate 9 home #9 [] Nine',
      `work #3 [urgent] chore/3-x ${join(repo, '.claude/worktrees/chore+3-x')}`,
      `work #4 [paused] chore/4-x ${join(repo, '.claude/worktrees/chore+4-x')}`,
      'upkeep 2',
    ]);
    const slots = listSlots(dir);
    expect(slots[0]?.askedAt).toBeDefined();
    expect(slots[0]?.askedFor).toBe('busy');
    expect(slots[1]?.questionAskedAt).toBeDefined();
    const log = readFileSync(join(stateRoot, 'log.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(log.map((entry) => [entry.action, entry.issue])).toEqual([
      ['ask', 3],
      ['turn', 9],
      ['push', null],
    ]);
    expect(Object.keys(log[0]).sort()).toEqual(['action', 'evidence', 'issue', 'reason', 'time']);
    expect(JSON.parse(readFileSync(join(stateRoot, 'notices.json'), 'utf8'))).toEqual({
      login: soon,
      ownerQueue: { '#4': expect.any(String), '#12': expect.any(String) },
    });
    expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8'))).toEqual({
      slots: [3, 4],
      waiting: [4],
      gone: [],
      idleTabs: [],
      stale: [3, 4],
      questions: [`#4 ${held.heartbeat}`],
      busy: [3],
      stop: false,
      stopDue: false,
      login: true,
    });
    expect(starting(flow().split('\n'), 'ask')).toEqual([]);
    expect(starting(flow().split('\n'), 'push')).toEqual([]);
  });

  it('prints no question line after the worker tab got the answer', () => {
    const { repo, dir, read, flow } = tickRepo();
    const held = JSON.parse(readFileSync(join(dir, '4.json'), 'utf8'));
    writeFileSync(join(dir, '4.json'), JSON.stringify({ ...held, question: '{"questions":[]}', questionAt: held.heartbeat }));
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
    const runner = {
      start: () => undefined,
      send() {},
      kill() {},
      foreground: () => undefined,
      self: () => undefined,
      disableRevive() {},
      rename() {},
    };
    actions.answered?.(['4'], {
      config,
      commonDir: join(repo, '.git'),
      dir,
      read: (command) => read(command, undefined),
      env: { CLAUDE_CODE_SESSION_ID: 'own' },
      runner,
      tracker,
      sessions: { list: () => [], loginExpiresAt: () => undefined },
      now: Date.now(),
      dryRun: false,
      usage: 'usage',
    });
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'o/r', '4', '--remove-label', 'asks']]);
    expect(starting(flow().split('\n'), 'question')).toEqual([]);
    expect(listSlots(dir).find((slot) => slot.issue === 4)).not.toHaveProperty('question');
  });

  it('prints unknown without reading the tracker when the own session is not listed', () => {
    const { reads, flow, stateRoot } = tickRepo('other');
    expect(flow()).toBe('unknown');
    expect(reads).toEqual(['git rev-parse --path-format=absolute --git-common-dir', 'claude agents --json']);
    expect(existsSync(join(stateRoot, 'watch-facts.json'))).toBe(false);
  });

  it('stores a lost claim between ticks and prints its resume line 31 minutes later', () => {
    const { repo, stateRoot, table, flow } = tickRepo();
    const claimed = join(repo, '.claude/worktrees/chore+12-x');
    const unassigned = join(repo, '.claude/worktrees/chore+9-x');
    const missing = join(repo, '.claude/worktrees/chore+7-x');
    for (const path of [claimed, unassigned]) {
      mkdirSync(path, { recursive: true });
      table[`git -c core.fsmonitor=false --no-optional-locks -C ${path} rev-parse HEAD`] = 'abc';
      table[`git -c core.fsmonitor=false --no-optional-locks -C ${path} status --porcelain --ignore-submodules=all`] = '';
      table[`git -c core.fsmonitor=false --no-optional-locks -C ${path} diff-index -p --ignore-submodules=all HEAD`] = '';
    }
    table['git worktree list --porcelain'] = [
      `worktree ${repo}`,
      'HEAD abc',
      'branch refs/heads/trunk',
      '',
      `worktree ${claimed}`,
      'HEAD abc',
      'branch refs/heads/chore/12-x',
      '',
      `worktree ${unassigned}`,
      'HEAD abc',
      'branch refs/heads/chore/9-x',
      '',
      `worktree ${missing}`,
      'HEAD abc',
      'branch refs/heads/chore/7-x',
      '',
    ].join('\n');
    const open = (/** @type {number} */ number, /** @type {string} */ title, /** @type {string[]} */ labels, assigned = true) => ({
      number,
      title,
      body: `${title} body`,
      comments: [],
      assignees: assigned ? [{ login: 'a' }] : [],
      labels: labels.map((name) => ({ name })),
      parent: null,
      blockedBy: { nodes: [] },
    });
    table['gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems'] =
      JSON.stringify([open(7, 'Seven', []), open(9, 'Nine', [], false), open(10, 'Ten', [], false), open(12, 'Twelve', ['urgent'])]);
    table['make order --json'] = JSON.stringify({
      issues: [
        { number: 9, title: 'Nine', labels: [] },
        { number: 10, title: 'Ten', labels: [] },
      ],
      closable: [],
    });
    expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 10 home #10 [] Ten']);
    expect(JSON.parse(readFileSync(join(stateRoot, 'notices.json'), 'utf8')).lost).toEqual({ 12: new Date(now).toISOString() });
    vi.setSystemTime(now + 31 * minute);
    expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 12 resume [urgent] Twelve', 'candidate 10 home #10 [] Ten']);
  });

  describe('owner wait', () => {
    const scopesKey =
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems';
    const agentsKey = 'claude agents --json';

    /** @param {{ name: string }[]} labels */
    function seven(labels) {
      return [
        { number: 7, title: 'Seven', body: 'Seven body', comments: [], assignees: [{ login: 'a' }], labels, parent: null, blockedBy: { nodes: [] } },
        { number: 9, title: 'Nine', body: 'Nine body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } },
      ];
    }

    /** @param {Partial<Slot>} [fields] */
    function waitRepo(fields = {}) {
      const setup = tickRepo();
      const { repo, stateRoot, home, dir, table } = setup;
      writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ ...fixture, slotCap: 3 }));
      const tree = join(repo, '.claude/worktrees/chore+7-x');
      mkdirSync(tree, { recursive: true });
      table[`git -c core.fsmonitor=false --no-optional-locks -C ${tree} rev-parse HEAD`] = 'abc';
      table[`git -c core.fsmonitor=false --no-optional-locks -C ${tree} status --porcelain --ignore-submodules=all`] = '';
      table[`git -c core.fsmonitor=false --no-optional-locks -C ${tree} diff-index -p --ignore-submodules=all HEAD`] = '';
      table['git worktree list --porcelain'] = [
        `worktree ${repo}`,
        'HEAD abc',
        'branch refs/heads/trunk',
        '',
        `worktree ${tree}`,
        'HEAD abc',
        'branch refs/heads/chore/7-x',
        '',
      ].join('\n');
      table[scopesKey] = JSON.stringify(seven([{ name: 'asks' }]));
      table['gh issue view -R o/r 7 --json title,state,assignees,labels,url,projectItems,parent'] = JSON.stringify({
        state: 'OPEN',
        assignees: [{ login: 'a' }],
        labels: [{ name: 'asks' }],
        url: '',
        projectItems: [],
      });
      const agents = JSON.parse(/** @type {string} */ (table[agentsKey]));
      table[agentsKey] = JSON.stringify([...agents, { pid: 17, cwd: tree, sessionId: 's7', name: '7-x', status: 'idle' }]);
      const questionAt = new Date(now).toISOString();
      writeFileSync(
        join(dir, '7.json'),
        JSON.stringify({
          issue: 7,
          branch: 'chore/7-x',
          claimedAt: new Date(now - 60 * minute).toISOString(),
          ready: true,
          pid: 1,
          sessionId: 's7',
          phase: 'planned',
          question: '{"questions":[]}',
          questionAt,
          questionAskedAt: new Date(now + minute).toISOString(),
          ...fields,
        }),
      );
      writeFileSync(join(stateRoot, 'HOLD'), JSON.stringify({ at: new Date(now - minute).toISOString(), issues: [7] }));
      const waitFile = join(home, 'waits', '7.json');
      const readLogFile = () =>
        readFileSync(join(stateRoot, 'log.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line));
      return { ...setup, tree, questionAt, waitFile, readLogFile };
    }

    /** @param {number} minutes */
    function at(minutes) {
      vi.setSystemTime(now + minutes * minute);
    }

    it('gives the slot back after ownerWaitMinutes and keeps the question and the hold', () => {
      const { stateRoot, dir, flow, questionAt, waitFile, readLogFile } = waitRepo();
      at(20);
      expect(flow().split('\n')).toContain('wait full 3 of 3');
      expect(existsSync(join(dir, '7.json'))).toBe(true);
      expect(existsSync(waitFile)).toBe(false);
      at(21);
      const lines = flow().split('\n');
      expect(existsSync(join(dir, '7.json'))).toBe(false);
      expect(JSON.parse(readFileSync(waitFile, 'utf8'))).toMatchObject({ issue: 7, question: '{"questions":[]}', questionAt, sessionId: 's7' });
      const log = readLogFile();
      expect(log.filter((entry) => entry.issue === 7 && ['owner-wait', 'release'].includes(entry.action))).toEqual([
        {
          time: new Date(now + 21 * minute).toISOString(),
          action: 'owner-wait',
          issue: 7,
          reason: 'slot given back',
          evidence: `question at ${questionAt}`,
        },
      ]);
      expect(existsSync(join(stateRoot, 'HOLD'))).toBe(true);
      expect(lines).toContain('close-tab 7-x idle');
      expect(starting(lines, 'wait full')).toEqual([]);
      expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8')).slots).toEqual([3, 4]);
      expect(JSON.parse(readFileSync(join(stateRoot, 'status-facts.json'), 'utf8')).ownerQueue).toContainEqual(
        expect.objectContaining({ kind: 'question', key: '#7', since: questionAt }),
      );
      at(32);
      expect(starting(flow().split('\n'), 'question')).toEqual(['question 7']);
      expect(JSON.parse(readFileSync(waitFile, 'utf8')).questionAskedAt).toBe(new Date(now + 32 * minute).toISOString());
    });

    it('gives back the due slot next to a record whose issue is not the number of its file name and writes only that wait record', () => {
      const { stateRoot, home, dir, flow, waitFile } = waitRepo();
      const other = { ...JSON.parse(readFileSync(join(dir, '7.json'), 'utf8')), issue: '/../gate/abc' };
      writeFileSync(join(dir, '8.json'), JSON.stringify(other));
      mkdirSync(join(stateRoot, 'gate'));
      writeFileSync(join(stateRoot, 'gate', 'abc.json'), JSON.stringify(other));
      mkdirSync(join(home, 'gate'), { recursive: true });
      at(21);
      const lines = flow().split('\n');
      expect(readdirSync(home, { recursive: true }).sort()).toEqual(['gate', 'waits', join('waits', '7.json')]);
      expect(JSON.parse(readFileSync(waitFile, 'utf8'))).toMatchObject({ issue: 7, branch: 'chore/7-x' });
      expect(existsSync(join(dir, '7.json'))).toBe(false);
      expect(existsSync(join(dir, '8.json'))).toBe(true);
      expect(existsSync(join(stateRoot, 'gate', 'abc.json'))).toBe(true);
      expect(lines).toContain('close-tab 7-x idle');
      expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8')).slots).toEqual([3, 4]);
    });

    it('keeps the slot of a question the tick has not printed yet and prints it', () => {
      const { dir, flow, waitFile } = waitRepo({ questionAskedAt: undefined });
      at(21);
      expect(starting(flow().split('\n'), 'question')).toEqual(['question 7']);
      expect(existsSync(join(dir, '7.json'))).toBe(true);
      expect(existsSync(waitFile)).toBe(false);
    });

    it('keeps the slot under STOP', () => {
      const { stateRoot, dir, flow, waitFile } = waitRepo();
      writeFileSync(join(stateRoot, 'STOP'), JSON.stringify({ at: new Date(now).toISOString() }));
      at(21);
      flow();
      expect(existsSync(join(dir, '7.json'))).toBe(true);
      expect(existsSync(waitFile)).toBe(false);
    });

    it('prints the resume line of an answered wait record before the candidate of the order command', () => {
      const { stateRoot, table, flow, waitFile } = waitRepo();
      at(21);
      flow();
      const stored = JSON.parse(readFileSync(waitFile, 'utf8'));
      writeFileSync(waitFile, JSON.stringify({ ...stored, answer: 'Option A', answerAt: new Date(now + 22 * minute).toISOString() }));
      table[scopesKey] = JSON.stringify(seven([]));
      table[agentsKey] = JSON.stringify(
        JSON.parse(/** @type {string} */ (table[agentsKey])).filter((/** @type {{ pid: number }} */ entry) => entry.pid !== 17),
      );
      for (const number of [7, 9]) table[`gh api repos/o/r/issues/${number}/dependencies/blocked_by?per_page=100`] = '[]';
      writeFileSync(join(stateRoot, 'HOLD'), JSON.stringify({ at: new Date(now - minute).toISOString(), issues: [7, 9] }));
      at(23);
      expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 7 resume [] Seven', 'candidate 9 home #9 [] Nine']);
    });

    it('drops the wait record of a closed issue', () => {
      const { table, flow, waitFile, readLogFile } = waitRepo();
      at(21);
      flow();
      table[scopesKey] = JSON.stringify(seven([]).filter((entry) => entry.number !== 7));
      at(22);
      flow();
      expect(existsSync(waitFile)).toBe(false);
      expect(
        readLogFile()
          .filter((entry) => entry.action === 'owner-wait')
          .map((entry) => entry.reason),
      ).toEqual(['slot given back', 'dropped']);
    });
  });

  describe('hold', () => {
    const blockersKey = 'gh api repos/o/r/issues/12/dependencies/blocked_by?per_page=100';
    const repoView = 'git remote get-url upstream';

    /**
     * @param {string} stateRoot
     * @param {number[]} issues
     * @param {string} at
     */
    function writeHoldFile(stateRoot, issues, at = new Date(Date.now() - minute).toISOString()) {
      writeFileSync(join(stateRoot, 'HOLD'), JSON.stringify({ at, issues }));
    }

    it('reads no blockers and the repository only for the role read without a hold', () => {
      const { reads, flow } = tickRepo();
      flow();
      expect(reads.filter((key) => key === repoView || key.includes('blocked_by'))).toEqual([repoView]);
    });

    it('removes the hold after its issues closed, one of them as not planned, with one push', () => {
      const { stateRoot, reads, flow } = tickRepo();
      writeHoldFile(stateRoot, [5, 6]);
      const lines = flow().split('\n');
      expect(starting(lines, 'push')).toEqual(['push hold lifted, #5 closed, #6 closed']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 home #9 [] Nine']);
      expect(existsSync(join(stateRoot, 'HOLD'))).toBe(false);
      expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8')).hold).toBeUndefined();
      expect(reads.filter((key) => key === repoView || key.includes('blocked_by'))).toEqual([repoView]);
      expect(starting(flow().split('\n'), 'push')).toEqual([]);
    });

    it('reads the blockers of an open held issue missing from the queue once and pushes it as blocked', () => {
      const { stateRoot, table, reads, flow } = tickRepo();
      table[blockersKey] = JSON.stringify([{ state: 'open', html_url: 'https://example.test/1' }]);
      writeHoldFile(stateRoot, [12]);
      const lines = flow().split('\n');
      expect(starting(lines, 'push')).toEqual(['push held #12 cannot start: blocked']);
      expect(starting(lines, 'wait hold')).toEqual(['wait hold 12']);
      expect(starting(lines, 'candidate')).toEqual([]);
      expect(reads.filter((key) => key === repoView)).toHaveLength(1);
      expect(reads.filter((key) => key === blockersKey)).toHaveLength(1);
      expect(existsSync(join(stateRoot, 'HOLD'))).toBe(true);
    });

    it('removes the hold after a held issue released its slot without a merge, with one push naming it', () => {
      const { repo, stateRoot, dir, table, read, flow } = tickRepo();
      const claimedAt = new Date(Date.now() - 10 * minute).toISOString();
      writeFileSync(
        join(dir, '7.json'),
        JSON.stringify({ issue: 7, branch: 'chore/7-x', claimedAt, ready: true, pid: 1, sessionId: 's7', phase: 'started' }),
      );
      table['gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems'] =
        JSON.stringify([
          { number: 7, body: 'Seven body', comments: [], assignees: [{ login: 'a' }], labels: [], parent: null, blockedBy: { nodes: [] } },
          { number: 9, body: 'Nine body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } },
        ]);
      table['gh api repos/o/r/issues/7/dependencies/blocked_by?per_page=100'] = '[]';
      writeHoldFile(stateRoot, [7]);
      cli(['release', '7', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read);
      const lines = flow().split('\n');
      expect(starting(lines, 'push')).toEqual(['push hold lifted, #7 released without a merge']);
      expect(existsSync(join(stateRoot, 'HOLD'))).toBe(false);
    });

    it('keeps a hold rewritten with a new time between its read and its removal', () => {
      const { stateRoot } = tickRepo();
      const path = join(stateRoot, 'HOLD');
      writeHoldFile(stateRoot, [5], '2026-12-02T10:00:00.000Z');
      writeHoldFile(stateRoot, [6], '2026-12-02T11:00:00.000Z');
      expect(clearHold(path, { at: '2026-12-02T10:00:00.000Z', issues: [5] })).toBe(false);
      expect(readHold(path)).toEqual({ at: '2026-12-02T11:00:00.000Z', issues: [6] });
      expect(clearHold(path, { at: '2026-12-02T11:00:00.000Z', issues: [6] })).toBe(true);
      expect(existsSync(path)).toBe(false);
    });
  });

  describe('queue', () => {
    const scopesKey =
      'gh issue list -R o/r --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems';
    const viewKey = 'gh issue view -R o/r 15 --json title,state,assignees,labels,url,projectItems,parent';
    const repoView = 'git remote get-url upstream';
    const blockersKey = 'gh api repos/o/r/issues/15/dependencies/blocked_by?per_page=100';
    const nineViewKey = 'gh issue view -R o/r 9 --json title,state,assignees,labels,url,projectItems,parent';
    const nineBlockersKey = 'gh api repos/o/r/issues/9/dependencies/blocked_by?per_page=100';
    const localKey = 'git branch --format=%(refname:short)';
    const remoteKey = 'git branch -r --format=%(refname:short)';

    /**
     * @param {number[]} issues
     * @param {string} [blockers]
     */
    function queueRepo(issues, blockers = '[]') {
      const repo = tickRepo();
      repo.table[scopesKey] = JSON.stringify([
        { number: 9, title: 'Nine', body: 'Nine body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } },
        { number: 15, title: 'Fifteen', body: 'Fifteen body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } },
      ]);
      repo.table[viewKey] = JSON.stringify({ state: 'OPEN', assignees: [], labels: [], url: '', projectItems: [] });
      repo.table[nineViewKey] = repo.table[viewKey];
      repo.table[blockersKey] = blockers;
      repo.table[nineBlockersKey] = '[]';
      repo.table[localKey] = 'trunk';
      repo.table[remoteKey] = 'origin/trunk';
      writeFileSync(join(repo.stateRoot, 'QUEUE'), JSON.stringify({ issues }));
      return repo;
    }

    /** @param {string} stateRoot */
    function queueFile(stateRoot) {
      const path = join(stateRoot, 'QUEUE');
      return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).issues : undefined;
    }

    it('prints a queued backlog issue outside the order output first and reads its facts only', () => {
      const { reads, flow } = queueRepo([15]);
      expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 15 queued [] Fifteen', 'candidate 9 home #9 [] Nine']);
      expect(reads.filter((key) => key.startsWith('gh issue view')).sort()).toEqual([
        'gh issue view -R o/r 15 --json title,state,assignees,labels,url,projectItems,parent',
        'gh issue view -R o/r 3 --json title,state,assignees,labels,url,projectItems,parent',
        'gh issue view -R o/r 4 --json title,state,assignees,labels,url,projectItems,parent',
      ]);
      expect(reads.filter((key) => key.includes('blocked_by'))).toEqual([blockersKey]);
      expect(reads.filter((key) => key === localKey || key === remoteKey)).toEqual([localKey, remoteKey]);
    });

    it('prints a blocked queued issue with its blocker and gives it no slot', () => {
      const { stateRoot, dir, flow } = queueRepo([15], JSON.stringify([{ state: 'open', html_url: 'https://example.test/1' }]));
      const lines = flow().split('\n');
      expect(starting(lines, 'queued')).toEqual(['queued 15 blocked by open https://example.test/1']);
      expect(starting(lines, 'candidate')).toEqual(['candidate 9 home #9 [] Nine']);
      expect(listSlots(dir).map((held) => held.issue)).toEqual([3, 4]);
      expect(queueFile(stateRoot)).toEqual([15]);
    });

    it('reads the issue facts of a queued issue in the order output only', () => {
      const { reads, flow } = queueRepo([9]);
      expect(starting(flow().split('\n'), 'candidate')).toEqual(['candidate 9 queued [] Nine']);
      expect(reads.filter((key) => key === viewKey || key === nineViewKey || key.includes('blocked_by'))).toEqual([nineViewKey, nineBlockersKey]);
    });

    it('reads no issue facts without a queue and reads the refs and the repository once', () => {
      const { reads, flow } = tickRepo();
      flow();
      expect(reads.filter((key) => key.includes('blocked_by'))).toEqual([]);
      expect(reads.filter((key) => key === localKey || key === remoteKey || key === repoView).sort()).toEqual([localKey, remoteKey, repoView].sort());
      expect(reads.filter((key) => key.startsWith('gh issue view')).sort()).toEqual([
        'gh issue view -R o/r 3 --json title,state,assignees,labels,url,projectItems,parent',
        'gh issue view -R o/r 4 --json title,state,assignees,labels,url,projectItems,parent',
      ]);
      expect(reads.filter((key) => key.startsWith('gh issue list')).sort()).toEqual([
        scopesKey,
        'gh issue list -R o/r --state open --limit 500 --json number,title,subIssuesSummary,subIssues',
      ]);
    });

    it('drops a closed queued issue, logs it and writes the queue after the drop to the watch facts', () => {
      const { stateRoot, flow } = queueRepo([40, 9]);
      flow();
      expect(queueFile(stateRoot)).toEqual([9]);
      const log = readFileSync(join(stateRoot, 'log.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      expect(log.filter((entry) => entry.action === 'queue-rm').map((entry) => [entry.issue, entry.reason])).toEqual([[40, 'closed']]);
      expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8')).queue).toBe('#9');
    });

    it('keeps an entry added after the open issues read', () => {
      const { stateRoot, table, flow } = queueRepo([15]);
      const scopes = table[scopesKey];
      table[scopesKey] = () => {
        writeFileSync(join(stateRoot, 'QUEUE'), JSON.stringify({ issues: [15, 40] }));
        return String(scopes);
      };
      flow();
      expect(queueFile(stateRoot)).toEqual([15, 40]);
      const log = readFileSync(join(stateRoot, 'log.jsonl'), 'utf8');
      expect(log).not.toContain('"queue-rm"');
    });

    it('drops a queued issue that holds a slot, marks the slot and removes the empty queue', () => {
      const { repo, stateRoot, dir, table, flow } = queueRepo([3]);
      table[scopesKey] = JSON.stringify([
        { number: 3, title: 'Three', body: 'Three body', comments: [], assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } },
      ]);
      const lines = flow().split('\n');
      expect(starting(lines, 'work #3')).toEqual([`work #3 queued [urgent] chore/3-x ${join(repo, '.claude/worktrees/chore+3-x')}`]);
      expect(queueFile(stateRoot)).toBeUndefined();
      expect(listSlots(dir).find((held) => held.issue === 3)?.queued).toBe(true);
      expect(JSON.parse(readFileSync(join(stateRoot, 'watch-facts.json'), 'utf8')).queue).toBeUndefined();
    });
  });
});

/** @param {import('./tick.mjs').TickPlan} plan */
function candidates(plan) {
  return plan.lines.flatMap((line) => {
    const match = /^candidate (\d+) (?!next )/.exec(line);
    return match ? [Number(match[1])] : [];
  });
}

/** @param {import('./tick.mjs').LogEntry[]} log */
function turnLog(log) {
  return log.filter((entry) => entry.action === 'turn');
}

/**
 * @param {number} slotCap
 * @param {number} [activeGroups]
 */
function simulation(slotCap, activeGroups = slotCap) {
  const flowConfig = parseConfig(JSON.stringify({ ...fixture, slotCap, activeGroups }), 'fixture.json');
  const root = mkdtempSync(join(tmpdir(), 'flow-turns-'));
  const dir = slotsDir(root, 'state');
  mkdirSync(dir, { recursive: true });
  /** @type {import('./tick.mjs').QueueIssue[]} */
  const queue = [];
  /** @type {TickState['scopes']} */
  const scopes = {};
  /** @type {Record<number, string[]>} */
  const labels = {};
  /** @type {number[]} */
  const blocked = [];
  /** @type {import('./tick.mjs').LogEntry[]} */
  const log = [];
  /** @type {import('./tick.mjs').PickKey | undefined} */
  let pick;
  let clock = now;
  const step = () => {
    clock += minute;
    vi.setSystemTime(clock);
    return clock;
  };
  const slots = () => listSlots(dir);
  return {
    dir,
    root,
    blocked,
    log,
    slots,
    groups: () => readGroups(dir),
    numberOf: (/** @type {number} */ number) => slots().find((held) => held.issue === number)?.number,
    /**
     * @param {number} number
     * @param {string} [key]
     * @param {string[]} [issueLabels]
     */
    add(number, key, issueLabels = []) {
      queue.push(issue(number, issueLabels));
      scopes[number] = {
        title: `Issue ${number}`,
        scope: `s${number}`,
        labels: issueLabels,
        ...(key !== undefined && { group: { key, name: `Group ${key}` } }),
      };
      labels[number] = issueLabels;
    },
    /** @param {Partial<TickState>} [fields] */
    tick(fields = {}) {
      const time = step();
      const groups = readGroups(dir);
      const held = slots();
      const sessions = [own, ...held.map((record) => session(record.issue, 'busy'))];
      const open = queue.filter((entry) => !blocked.includes(entry.number));
      const plan = planTick(state({ slots: held, sessions, queue: open, scopes, labels, blocked, groups, log, pick, ...fields }), flowConfig, time);
      for (const { issue: number, fields: changed } of plan.marks) changeSlot(dir, number, (record) => ({ ...record, ...changed }));
      if (plan.groups !== undefined) writeTurns(dir, groups, plan.groups);
      log.push(...plan.log);
      pick = plan.pick;
      return plan;
    },
    /** @param {number} number */
    claim(number) {
      step();
      const scope = scopes[number];
      const group = scope?.group ?? { key: `issue:${number}`, name: `Issue ${number}` };
      const chosen = claimGroup(
        dir,
        number,
        (scope?.labels ?? []).map((name) => ({ name })),
        group,
        flowConfig.labels.priority,
      );
      return claim(dir, number, `chore/${number}-x`, () => false, slotCap, false, `s${number}`, false, chosen).status;
    },
    /**
     * @param {import('./tick.mjs').TickPlan} plan
     * @param {number} [limit]
     */
    start(plan, limit = slotCap) {
      const numbers = candidates(plan).slice(0, Math.min(slotCap - slots().length, limit));
      for (const number of numbers) expect(this.claim(number)).toBe('claimed');
      return numbers;
    },
    /** @param {number} number */
    skip(number) {
      log.push({ time: new Date(step()).toISOString(), action: 'skip', issue: number, reason: 'same file as a slot', evidence: 'test' });
    },
    /** @param {number} number */
    close(number) {
      step();
      release(dir, number);
      queue.splice(
        queue.findIndex((entry) => entry.number === number),
        1,
      );
      delete scopes[number];
      delete labels[number];
    },
  };
}

/** @typedef {ReturnType<typeof simulation>} Simulation */

/**
 * @param {number} count
 * @returns {number[]}
 */
function groupNumbers(count) {
  return Array.from({ length: count }, (_, index) => (index + 1) * 10);
}

/**
 * @param {number} slotCap
 * @param {Partial<TickState>} fields
 */
function turnEndRun(slotCap, fields) {
  const sim = simulation(slotCap);
  for (const group of groupNumbers(slotCap + 1)) sim.add(group + 1, `parent:${group}`);
  sim.start(sim.tick());
  sim.close(11);
  return { sim, plan: sim.tick(fields) };
}

/**
 * @param {number} slotCap
 * @param {boolean} asked
 */
function questionRun(slotCap, asked) {
  const sim = simulation(slotCap);
  for (const number of [11, 12, 13]) sim.add(number, 'parent:10');
  for (const number of [21, 22]) sim.add(number, 'parent:20');
  expect(sim.start(sim.tick(), 2)).toEqual([11, 21]);
  if (asked) updateSlot(sim.dir, 11, { question: '{"questions":[]}', questionAt: new Date().toISOString() });
  return candidates(sim.tick());
}

describe('group turns', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each([3, 5])('at slotCap %s', (slotCap) => {
    it('starts A, C and D of one group with A in the home number, and B takes that number after A', () => {
      const sim = simulation(slotCap);
      for (const number of [11, 12, 13, 14]) sim.add(number, 'parent:10');
      sim.blocked.push(12);
      expect(sim.start(sim.tick())).toEqual([11, 13, 14]);
      const home = sim.groups()['parent:10']?.home;
      expect(home).toBeDefined();
      expect(sim.numberOf(11)).toBe(home);
      const runners = [sim.numberOf(13), sim.numberOf(14)];
      expect(new Set([home, ...runners]).size).toBe(3);
      sim.close(11);
      sim.blocked.splice(0);
      expect(sim.start(sim.tick())).toEqual([12]);
      expect(sim.numberOf(12)).toBe(home);
      expect([sim.numberOf(13), sim.numberOf(14)]).toEqual(runners);
      expect(sim.slots().map((held) => held.group)).toEqual(['parent:10', 'parent:10', 'parent:10']);
    });

    it('gives each of slotCap groups with 2 ready issues one slot', () => {
      const sim = simulation(slotCap);
      const groups = groupNumbers(slotCap);
      for (const group of groups) {
        sim.add(group + 1, `parent:${group}`);
        sim.add(group + 2, `parent:${group}`);
      }
      expect(sim.start(sim.tick())).toEqual(groups.map((group) => group + 1));
      const slots = sim.slots();
      expect(slots.map((held) => held.group).sort()).toEqual(groups.map((group) => `parent:${group}`).sort());
      expect(new Set(slots.map((held) => held.number)).size).toBe(slotCap);
      expect(candidates(sim.tick())).toEqual([]);
    });

    it('lets group slotCap + 1 wait until a turn group has no ready issue and no slot record', () => {
      const sim = simulation(slotCap);
      const groups = groupNumbers(slotCap + 1);
      for (const group of groups) sim.add(group + 1, `parent:${group}`);
      const last = /** @type {number} */ (groups.at(-1));
      const waitLine = `wait group #${last} Group parent:${last}`;
      const first = sim.tick();
      expect(first.lines).toContain(waitLine);
      expect(sim.start(first)).toEqual(groups.slice(0, -1).map((group) => group + 1));
      const full = sim.tick();
      expect(full.lines).toContain(waitLine);
      expect(turnLog(full.log)).toEqual([]);
      expect(sim.groups()[`parent:${last}`]?.turnAt).toBeUndefined();
      sim.close(11);
      const freed = sim.tick();
      expect(turnLog(freed.log).map((entry) => [entry.issue, entry.reason])).toEqual([
        [10, 'end'],
        [last, 'start'],
      ]);
      expect(freed.lines).not.toContain(waitLine);
      expect(sim.start(freed)).toEqual([last + 1]);
    });

    it('gives a blocked group no turn while slotCap ready groups get one', () => {
      const sim = simulation(slotCap);
      sim.add(91, 'parent:90');
      sim.blocked.push(91);
      const groups = groupNumbers(slotCap);
      for (const group of groups) sim.add(group + 1, `parent:${group}`);
      const plan = sim.tick();
      expect(sim.groups()['parent:90']).toBeUndefined();
      expect(starting(plan.lines, 'wait group')).toEqual([]);
      expect(turnLog(plan.log).map((entry) => entry.issue)).toEqual(groups);
      expect(sim.start(plan)).toEqual(groups.map((group) => group + 1));
    });

    it('lends no slot to a group with a stored question', () => {
      expect(questionRun(slotCap, false)[0]).toBe(12);
      expect(questionRun(slotCap, true)).toEqual([22]);
    });

    it('prints a priority issue of a group first and records no group for its claim', () => {
      const sim = simulation(slotCap);
      sim.add(11, 'parent:10');
      sim.add(12, 'parent:10');
      sim.add(13, 'parent:10', ['urgent']);
      const plan = sim.tick();
      expect(candidates(plan)[0]).toBe(13);
      expect(sim.start(plan)).toEqual([13, 11, 12]);
      const slotOf = (/** @type {number} */ number) => sim.slots().find((held) => held.issue === number);
      expect(slotOf(13)?.group).toBeUndefined();
      expect(slotOf(11)?.group).toBe('parent:10');
      expect(sim.groups()['parent:10']?.home).toBe(slotOf(11)?.number);
      expect(slotOf(13)?.number).not.toBe(slotOf(11)?.number);
    });

    it.each([
      ['STOP', { stop: { at: new Date(now).toISOString() } }],
      ['a pause', { pause: { at: new Date(now).toISOString(), reason: 'main red' } }],
    ])('changes no turn under %s', (_name, fields) => {
      const plain = turnEndRun(slotCap, {});
      expect(turnLog(plain.plan.log).map((entry) => [entry.issue, entry.reason])).toEqual([
        [10, 'end'],
        [(slotCap + 1) * 10, 'start'],
      ]);
      const held = turnEndRun(slotCap, fields);
      expect(candidates(held.plan)).toEqual([]);
      expect(held.sim.groups()).toEqual(plain.sim.groups());
      expect(turnLog(held.sim.log)).toEqual(turnLog(plain.sim.log));
      expect(turnLog(held.sim.tick().log)).toEqual([]);
      expect(held.sim.groups()).toEqual(plain.sim.groups());
    });
  });

  describe.each([3, 5])('property at slotCap %s', (slotCap) => {
    it('starts no issue twice and holds at most slotCap slots in 50 seeded runs of 8 steps', () => {
      const random = mulberry32(5490 + slotCap);
      const seen = { keptTicks: 0, ticksAfterClose: 0, ticksWithQuestion: 0 };
      for (let run = 0; run < 50; run += 1) randomRun(random, slotCap, seen);
      expect(seen.keptTicks).toBeGreaterThan(0);
      expect(seen.ticksAfterClose).toBeGreaterThan(0);
      expect(seen.ticksWithQuestion).toBeGreaterThan(0);
    });
  });
});

/** @param {number} seed */
function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {() => number} random
 * @param {number} n
 */
function below(random, n) {
  return Math.floor(random() * n);
}

/** @typedef {{ keptTicks: number, ticksAfterClose: number, ticksWithQuestion: number }} Seen */

/**
 * @param {() => number} random
 * @param {number} slotCap
 * @param {Seen} seen
 */
function randomRun(random, slotCap, seen) {
  const activeGroups = 1 + below(random, slotCap);
  const sim = simulation(slotCap, activeGroups);
  const count = 1 + below(random, 10);
  for (let number = 1; number <= count; number += 1) {
    sim.add(number, random() < 0.8 ? `parent:${100 + below(random, 4)}` : undefined, random() < 0.1 ? ['urgent'] : []);
    if (random() < 0.2) sim.blocked.push(number);
  }
  const run = { slotCap, activeGroups, started: /** @type {Set<number>} */ (new Set()), closed: false };
  for (let step = 0; step < 8; step += 1) randomStep(sim, random, run, seen);
  rmSync(sim.root, { recursive: true, force: true });
}

/**
 * @param {Simulation} sim
 * @param {() => number} random
 * @param {{ slotCap: number, activeGroups: number, started: Set<number>, closed: boolean }} run
 * @param {Seen} seen
 */
function randomStep(sim, random, run, seen) {
  const roll = random();
  const slots = sim.slots();
  const chosen = slots[below(random, slots.length)];
  if (roll < 0.25 && chosen) {
    sim.close(chosen.issue);
    run.closed = true;
    return;
  }
  if (roll < 0.35 && chosen) return void updateSlot(sim.dir, chosen.issue, { question: '{"questions":[]}' });
  if (roll < 0.45 && sim.blocked.length > 0) return void sim.blocked.splice(below(random, sim.blocked.length), 1);
  const stopped = roll >= 0.45 && roll < 0.5;
  if (run.closed) seen.ticksAfterClose += 1;
  if (slots.some((held) => held.question !== undefined)) seen.ticksWithQuestion += 1;
  const plan = sim.tick(stopped ? { stop: { at: new Date().toISOString() } } : {});
  const numbers = candidates(plan);
  const slotted = slots.map((held) => held.issue);
  const free = run.slotCap - slots.length;
  expect(numbers.length).toBeLessThanOrEqual(stopped || free <= 0 ? 0 : free + 2);
  expect(new Set(numbers).size).toBe(numbers.length);
  expect(numbers.filter((number) => slotted.includes(number) || run.started.has(number))).toEqual([]);
  startSome(sim, random, numbers, run);
  checkSlots(sim, run);
  if (plan.lines.some((line) => line.startsWith('kept '))) seen.keptTicks += 1;
}

/**
 * @param {Simulation} sim
 * @param {() => number} random
 * @param {number[]} numbers
 * @param {{ slotCap: number, started: Set<number> }} run
 */
function startSome(sim, random, numbers, run) {
  let free = run.slotCap - sim.slots().length;
  for (const number of numbers) {
    if (free <= 0) return;
    if (random() < 0.2) {
      sim.skip(number);
      continue;
    }
    expect(run.started.has(number)).toBe(false);
    expect(sim.claim(number)).toBe('claimed');
    run.started.add(number);
    free -= 1;
  }
}

/**
 * @param {Simulation} sim
 * @param {{ slotCap: number, activeGroups: number }} run
 */
function checkSlots(sim, { slotCap, activeGroups }) {
  const slots = sim.slots();
  expect(slots.length).toBeLessThanOrEqual(slotCap);
  const numbers = slots.map((held) => held.number ?? 0);
  expect(new Set(numbers).size).toBe(slots.length);
  expect(numbers.filter((number) => number < 1 || number > slotCap)).toEqual([]);
  const turns = Object.values(sim.groups()).filter((entry) => entry.turnAt !== undefined);
  expect(turns.length).toBeLessThanOrEqual(activeGroups);
}
