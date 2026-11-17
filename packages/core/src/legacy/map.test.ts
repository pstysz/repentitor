import { describe, expect, test, vi } from 'vitest';
import { review } from '../srs/review.ts';
import { createScheduler } from '../srs/scheduler.ts';
import { DAY } from '../srs/time.ts';
import { importFixture, NOW, srsMap } from '../test-support.ts';
import { importLegacyEntry } from './map.ts';

const legacyOf = (key: string) => {
  const legacy = srsMap[key];
  if (legacy === undefined) throw new Error(`missing fixture entry ${key}`);
  return legacy;
};

const importKey = async (key: string) => importFixture(await createScheduler(), key, legacyOf(key));

describe('importLegacyEntry', () => {
  test('every mapped entry keeps its legacy due date', async () => {
    for (const key of Object.keys(srsMap)) {
      const { state } = await importKey(key);
      expect(state.dueAt).toBe(legacyOf(key).due);
    }
  });

  test.each([
    ['L01:ex:L01-e01', 1],
    ['L01:ex:L01-e02', 3],
    ['L01:ex:L01-e03', 7],
    ['L01:ex:L01-e04', 16],
    ['H01:H01-v01', 35],
    ['H01:H01-c01', 90],
  ])('maps boxes 1 to 6 to review state with the box interval: %s', async (key, days) => {
    const { state } = await importKey(key);
    expect(state).toMatchObject({
      state: 2,
      scheduleStatus: 'review',
      stability: days,
      scheduledDays: days,
      learningStep: 0,
      lastReviewAt: legacyOf(key).updatedAt,
    });
  });

  test('maps box 0 without answers to a new entry', async () => {
    const { state, records } = await importKey('L01:L01-v01');
    expect(state).toMatchObject({ state: 0, difficulty: 0, lastReviewAt: null });
    expect(records).toEqual({});
  });

  test('maps box 0 with answers to relearning', async () => {
    const { state } = await importKey('L01:L01-c01');
    expect(state).toMatchObject({
      state: 3,
      scheduleStatus: 'learning',
      stability: 0.1104,
      stabilityFast: 0.08832,
      difficulty: 7,
      scheduledDays: 0,
      learningStep: 0,
    });
  });

  test('maps the error rate onto difficulty', async () => {
    expect((await importKey('L01:ex:L01-e03')).state.difficulty).toBe(2.5);
    expect((await importKey('L01:ex:L01-e04')).state.difficulty).toBe(1);
    expect((await importKey('H01:H01-c01')).state.difficulty).toBe(2.8);
    expect((await importKey('H01:ex:H01-e01')).state.difficulty).toBe(1);
    expect((await importKey('L01:ex:L01-e01')).state.difficulty).toBe(3.53072398);
    expect((await importKey('L01:ex:L01-e02')).state.difficulty).toBe(3.53072398);
  });

  test('keeps the hard flag and its due date', async () => {
    const hard = await importKey('L01:ex:L01-e03');
    expect(hard.state.hard).toEqual({ state: 'hard', at: 1788251400000, auto: false });
    expect(hard.state.dueAt).toBe(legacyOf('L01:ex:L01-e03').due);
    const off = await importKey('H01:ex:H01-e01');
    expect(off.state.hard).toEqual({ state: 'off', at: 1788760800000, auto: true });
  });

  test('imports the last 8 answers as records', async () => {
    const { state, records } = await importKey('H01:H01-c01');
    expect(state.recent).toHaveLength(8);
    expect(Object.keys(records)).toHaveLength(8);
    for (const answer of state.recent) {
      expect(records[`H01:H01-c01@${answer.t}`]).toEqual({
        k: 'H01:H01-c01',
        t: answer.t,
        g: answer.o === 'wrong' ? 1 : 3,
        o: answer.o,
        ms: null,
        fix: null,
      });
    }
  });

  test('maps typo to rating 2', async () => {
    const { records } = await importKey('L01:ex:L01-e03');
    expect(records['L01:ex:L01-e03@1788336000000']).toMatchObject({ o: 'typo', g: 2 });
  });

  test('a repeated import adds nothing', async () => {
    const first = await importKey('H01:H01-c01');
    const second = await importKey('H01:H01-c01');
    expect(Object.keys(second.records)).toEqual(Object.keys(first.records));
  });

  test('every mapped state holds every field', async () => {
    for (const key of Object.keys(srsMap)) {
      const { state } = await importKey(key);
      expect(Object.keys(state)).toHaveLength(14);
      expect(Object.values(state).every((value) => value !== undefined)).toBe(true);
    }
  });

  test('sets the unmapped card fields', async () => {
    expect(await importKey('L01:ex:L01-e04')).toMatchObject({ state: { stabilityFast: 12.8, reps: 4, lapses: 0 } });
    expect(await importKey('H01:H01-c01')).toMatchObject({ state: { stabilityFast: 72, reps: 10, lapses: 2 } });
  });

  test('keeps the legacy explain or null', async () => {
    expect((await importKey('L01:ex:L01-e03')).explain).toBeNull();
    const scheduler = await createScheduler();
    const hard = { state: 'hard', at: NOW, explain: { why: 'x' } };
    expect(importLegacyEntry(scheduler, 'L01:x', legacyOf('L01:ex:L01-e03'), hard).explain).toEqual({ why: 'x' });
  });

  test('rejects a key that is not an entry key', async () => {
    const scheduler = await createScheduler();
    expect(() => importLegacyEntry(scheduler, 'L01:a:b', legacyOf('L01:ex:L01-e01'), null)).toThrow('L01:a:b: not an entry key');
  });

  test('rejects an unknown legacy outcome', async () => {
    const scheduler = await createScheduler();
    const legacy = { ...legacyOf('L01:ex:L01-e01'), history: [{ t: NOW, o: 'maybe' }] };
    expect(() => importLegacyEntry(scheduler, 'L01:x', legacy, null)).toThrow(/L01:x.*maybe/);
  });

  test('rejects an unknown hard state', async () => {
    const scheduler = await createScheduler();
    expect(() => importLegacyEntry(scheduler, 'L01:x', legacyOf('L01:ex:L01-e01'), { state: 'maybe', at: NOW })).toThrow(/L01:x.*maybe/);
  });

  test.each([-1, 7, 1.5])('rejects the legacy box %s', async (box) => {
    const scheduler = await createScheduler();
    const legacy = { ...legacyOf('L01:ex:L01-e01'), box };
    expect(() => importLegacyEntry(scheduler, 'L01:x', legacy, null)).toThrow(new RegExp(`L01:x.*${box}`));
  });

  test('rejects a box above 0 with no answers', async () => {
    const scheduler = await createScheduler();
    const legacy = { ...legacyOf('L01:L01-v01'), box: 2 };
    expect(() => importLegacyEntry(scheduler, 'L01:x', legacy, null)).toThrow(/L01:x.*box 2/);
  });

  test('a mapped entry reviews normally', async () => {
    const scheduler = await createScheduler();
    const { state } = await importKey('L01:ex:L01-e04');
    const next = review(scheduler, 'L01:ex:L01-e04', state, 'correct', state.dueAt);
    expect(next.state.state).toBe(2);
    expect(next.state.dueAt).toBeGreaterThan(state.dueAt);
  });

  test('defaults a missing history, seen and right to legacy values', async () => {
    const scheduler = await createScheduler();
    const { state, records } = importLegacyEntry(scheduler, 'L01:x', { box: 0, due: NOW }, null);
    expect(state).toMatchObject({ state: 0, lastReviewAt: null, reps: 0, recent: [] });
    expect(records).toEqual({});
  });

  test('a missing right counts every answer as wrong', async () => {
    const scheduler = await createScheduler();
    const { state } = importLegacyEntry(scheduler, 'L01:x', { box: 1, due: NOW, seen: 4, updatedAt: NOW - 1000 }, null);
    expect(state).toMatchObject({ reps: 4, lapses: 4, difficulty: 10 });
  });

  test('a missing hard at is 0', async () => {
    const scheduler = await createScheduler();
    const { state } = importLegacyEntry(scheduler, 'L01:x', legacyOf('L01:ex:L01-e01'), { state: 'hard' });
    expect(state.hard).toEqual({ state: 'hard', at: 0, auto: false });
  });

  test('rejects a missing updatedAt on an entry with answers', async () => {
    const scheduler = await createScheduler();
    expect(() => importLegacyEntry(scheduler, 'L01:x', { box: 1, due: NOW, seen: 2, right: 2 }, null)).toThrow(/L01:x.*updatedAt/);
  });

  test('computes the first ratings once per import', async () => {
    const scheduler = await createScheduler();
    const spy = vi.spyOn(scheduler, 'review');
    importLegacyEntry(scheduler, 'L01:x', { box: 1, due: NOW, seen: 2, right: 2, updatedAt: NOW - 1000 }, null);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  test('rejects more right answers than answers', async () => {
    const scheduler = await createScheduler();
    const legacy = { box: 1, due: NOW, seen: 2, right: 3, updatedAt: NOW - 1000 };
    expect(() => importLegacyEntry(scheduler, 'L01:x', legacy, null)).toThrow(/L01:x.*right 3.*seen 2/);
  });

  test('keeps and logs only the last 8 answers of a longer history', async () => {
    const scheduler = await createScheduler();
    const history = Array.from({ length: 10 }, (_, i) => ({ t: NOW - (10 - i) * DAY, o: 'correct' as const }));
    const legacy = { box: 3, due: NOW + DAY, seen: 10, right: 10, history, updatedAt: NOW - DAY };
    const { state, records } = importLegacyEntry(scheduler, 'L01:x', legacy, null);
    expect(state.recent).toEqual(history.slice(-8));
    expect(Object.keys(records)).toEqual(history.slice(-8).map(({ t }) => `L01:x@${t}`));
  });

  test('drops a hard flag on an entry with no answers and keeps its explain', async () => {
    const scheduler = await createScheduler();
    const hard = { state: 'hard', at: NOW, explain: { why: 'x' } };
    const { state, explain } = importLegacyEntry(scheduler, 'L01:x', { box: 0, due: NOW }, hard);
    expect(state.hard).toBeNull();
    expect(explain).toEqual({ why: 'x' });
  });

  test.each([['x'], [1], [null], [undefined], [[]]])('rejects the legacy record %j', async (srs) => {
    const scheduler = await createScheduler();
    expect(() => importLegacyEntry(scheduler, 'L01:x', srs, null)).toThrow(/L01:x.*object/);
  });

  test('rejects a legacy hard record that is not an object', async () => {
    const scheduler = await createScheduler();
    expect(() => importLegacyEntry(scheduler, 'L01:x', legacyOf('L01:ex:L01-e01'), 'hard')).toThrow(/L01:x.*"hard"/);
  });

  test('a relearning entry reviewed correct moves on from its review time', async () => {
    const scheduler = await createScheduler();
    const { state } = await importKey('L01:L01-c01');
    const now = state.dueAt;
    const next = review(scheduler, 'L01:L01-c01', state, 'correct', now).state;
    expect(next).toMatchObject({ state: 2, scheduleStatus: 'review', reps: state.reps + 1, lastReviewAt: now });
    expect(next.dueAt).toBeGreaterThan(now);
  });
});
