import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DayRow } from './port.ts';
import { dailyOf, dayWindow, funnelOf, OUTCOMES, totalsOf } from './telemetry-sums.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

const row = (day: string, extra: Partial<DayRow> = {}): DayRow => ({ day, active: 1, telemetry: {}, ...extra });

const FUNNEL = { created: 10, onboarded: 8, answered: 6, finished: 4 };

describe('dayWindow', () => {
  it('ends on the UTC day before now', () => {
    vi.setSystemTime(new Date('2026-12-14T00:30:00+01:00'));
    const days = dayWindow();
    expect(days).toHaveLength(30);
    expect(days[0]).toBe('2026-11-13');
    expect(days[29]).toBe('2026-12-12');
  });

  it('lists consecutive days in ascending order', () => {
    vi.setSystemTime(new Date('2026-12-14T09:00:00Z'));
    const days = dayWindow();
    expect(days[0]).toBe('2026-11-14');
    expect(days[29]).toBe('2026-12-13');
    expect([...days].sort()).toEqual(days);
    expect(new Set(days).size).toBe(30);
  });
});

describe('dailyOf', () => {
  const days = ['2026-12-10', '2026-12-11', '2026-12-12'];

  it('gives one all-zero entry for a missing day', () => {
    expect(dailyOf([], days)).toEqual(days.map((day) => ({ day, sessions: 0, answers: 0, l1: 0, l2: 0, ask: 0, reports: 0 })));
  });

  it('sums every mode, card type and outcome of a day', () => {
    const rows = [
      row('2026-12-11', {
        telemetry: {
          sessions: { quick: 2, hard: 1 },
          answers: { vocab: { correct: 3, skip: 1 }, translate: { initials: 2, wrong: 1 } },
          hints: { l1: 4, l2: 5 },
          ask: 6,
          reports: 7,
        },
      }),
    ];
    expect(dailyOf(rows, days)[1]).toEqual({ day: '2026-12-11', sessions: 3, answers: 7, l1: 4, l2: 5, ask: 6, reports: 7 });
  });

  it('defaults absent counters to 0', () => {
    expect(dailyOf([row('2026-12-12', { telemetry: { ask: 2 } })], days)[2]).toEqual({
      day: '2026-12-12',
      sessions: 0,
      answers: 0,
      l1: 0,
      l2: 0,
      ask: 2,
      reports: 0,
    });
  });
});

describe('totalsOf', () => {
  const rows = [
    row('2026-12-10', {
      telemetry: { sessions: { quick: 1, hard: 2 }, answers: { vocab: { correct: 1, wrong: 2 } }, hints: { l1: 1 }, ask: 1 },
    }),
    row('2026-12-11', {
      telemetry: { sessions: { quick: 3 }, answers: { vocab: { correct: 4, skip: 1 }, gap: { typo: 2 } }, hints: { l1: 2, l2: 3 }, reports: 5 },
    }),
  ];

  it('sums the figures of all rows', () => {
    expect(totalsOf(rows)).toMatchObject({ sessions: 6, answers: 10, l1: 3, l2: 3, ask: 1, reports: 5 });
  });

  it('lists the modes in SESSION_MODES order with zeros', () => {
    expect(totalsOf(rows).modes).toEqual([
      { mode: 'quick', count: 4 },
      { mode: 'review', count: 0 },
      { mode: 'random', count: 0 },
      { mode: 'lesson', count: 0 },
      { mode: 'redo', count: 0 },
      { mode: 'own', count: 0 },
      { mode: 'weak', count: 0 },
      { mode: 'hard', count: 2 },
    ]);
  });

  it('lists the 6 card types with the 7 outcomes in order', () => {
    const { types } = totalsOf(rows);
    expect(types.map(({ type }) => type)).toEqual(['vocab', 'cloze', 'fix', 'gap', 'choice', 'translate']);
    expect(OUTCOMES).toEqual(['correct', 'alt', 'typo', 'initials', 'hint', 'wrong', 'skip']);
    expect(types[0]).toEqual({ type: 'vocab', total: 8, counts: [5, 0, 0, 0, 0, 2, 1] });
    expect(types[3]).toEqual({ type: 'gap', total: 2, counts: [0, 0, 2, 0, 0, 0, 0] });
    expect(types[1]).toEqual({ type: 'cloze', total: 0, counts: [0, 0, 0, 0, 0, 0, 0] });
  });

  it('gives all zeros for no rows', () => {
    const totals = totalsOf([]);
    expect(totals).toMatchObject({ sessions: 0, answers: 0, l1: 0, l2: 0, ask: 0, reports: 0 });
    expect(totals.modes.every(({ count }) => count === 0)).toBe(true);
  });
});

describe('funnelOf', () => {
  it('returns null without rows', () => {
    expect(funnelOf([])).toBeNull();
  });

  it('returns null when the last row has no funnel', () => {
    expect(funnelOf([row('2026-12-11', { funnel: FUNNEL }), row('2026-12-12')])).toBeNull();
  });

  it('takes the funnel of the highest day', () => {
    const newer = { created: 20, onboarded: 15, answered: 12, finished: 9 };
    expect(funnelOf([row('2026-12-11', { funnel: FUNNEL }), row('2026-12-13', { funnel: newer })])).toEqual({ day: '2026-12-13', funnel: newer });
  });
});
