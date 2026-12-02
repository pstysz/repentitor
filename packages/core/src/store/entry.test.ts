import { describe, expect, expectTypeOf, test } from 'vitest';
import type { z } from 'zod';
import type { ReviewLogRecord } from '../log/record.ts';
import { RECENT_LIMIT, review } from '../srs/review.ts';
import { createScheduler } from '../srs/scheduler.ts';
import { type EntryState, newEntry } from '../srs/state.ts';
import { addCounters, answerCounters, overrideCounters } from '../stats/day.ts';
import type { StoredDay } from '../stats/flush.ts';
import { rebuildDays } from '../stats/rebuild.ts';
import { BERLIN, importFixture, NOW, reviewState, srsMap } from '../test-support.ts';
import { entryStateSchema, reviewLogRecordSchema, storedDaySchema } from './entry.ts';
import { statsMonthSchema } from './stats.ts';
import { SCHEMA_VERSION } from './version.ts';

const scheduler = await createScheduler();

const hardState = (): EntryState => reviewState(2.5, { recent: [{ t: NOW, o: 'typo' }], hard: { state: 'hard', at: NOW, auto: true } });

const record: ReviewLogRecord = { k: 'L01:L01-c01', t: NOW, g: 2, o: 'typo', ms: 4200, fix: null };

const fullDay: StoredDay = {
  n: 3,
  ok: 1,
  typo: 1,
  wrong: 1,
  hint: 0,
  ms: 9000,
  cat: { vocab: { n: 2, ok: 1 }, gram: { n: 1, ok: 0 } },
  buckets: [1, 0, 2, 0, 0, 0, 0],
  approx: true,
};

describe('type pins', () => {
  test('each schema infers the core type', () => {
    expectTypeOf<z.infer<typeof entryStateSchema>>().toEqualTypeOf<EntryState>();
    expectTypeOf<ReviewLogRecord>().toExtend<z.infer<typeof reviewLogRecordSchema>>();
    expectTypeOf<z.infer<typeof storedDaySchema>>().branded.toEqualTypeOf<StoredDay>();
  });
});

describe('entryStateSchema', () => {
  test('accepts the states core produces', () => {
    const fresh = newEntry(scheduler, 'L01:L01-c01', NOW);
    const answered = review(scheduler, 'L01:L01-c01', fresh, 'correct', NOW).state;
    const imported = Object.entries(srsMap).map(([key, legacy]) => importFixture(scheduler, key, legacy).state);
    const full = reviewState(3, { recent: Array.from({ length: RECENT_LIMIT }, (_, i) => ({ t: NOW + i, o: 'correct' })) });
    for (const state of [fresh, answered, hardState(), full, ...imported]) expect(entryStateSchema.parse(state)).toEqual(state);
  });

  test('accepts an initials answer in recent', () => {
    const state = { ...hardState(), recent: [{ t: NOW, o: 'initials' }] };
    expect(entryStateSchema.parse(state)).toEqual(state);
  });

  test.each([
    ['an extra field', { ...hardState(), extra: 1 }],
    ['an extra field in a recent answer', { ...hardState(), recent: [{ t: NOW, o: 'typo', extra: 1 }] }],
    ['an extra field in the hard flag', { ...hardState(), hard: { state: 'hard', at: NOW, auto: true, extra: 1 } }],
    ['a missing field', { ...hardState(), hard: undefined }],
    ['state 4', { ...hardState(), state: 4 }],
    ['an unknown schedule status', { ...hardState(), scheduleStatus: 'relearning' }],
    ['shape version 2', { ...hardState(), v: 2 }],
    ['fractional reps', { ...hardState(), reps: 1.5 }],
    ['negative lapses', { ...hardState(), lapses: -1 }],
    ['a negative learning step', { ...hardState(), learningStep: -1 }],
    ['an unknown outcome', { ...hardState(), recent: [{ t: NOW, o: 'maybe' }] }],
    ['an unknown hard state', { ...hardState(), hard: { state: 'on', at: NOW, auto: true } }],
    ['a fractional dueAt', { ...hardState(), dueAt: NOW + 0.5 }],
    ['a negative lastReviewAt', { ...hardState(), lastReviewAt: -1 }],
    ['a fractional recent answer time', { ...hardState(), recent: [{ t: 1.5, o: 'typo' }] }],
    ['a negative hard flag time', { ...hardState(), hard: { state: 'hard', at: -1, auto: true } }],
    [
      `${RECENT_LIMIT + 1} recent answers`,
      { ...hardState(), recent: Array.from({ length: RECENT_LIMIT + 1 }, (_, i) => ({ t: NOW + i, o: 'correct' })) },
    ],
  ])('rejects %s', (_name, input) => {
    expect(entryStateSchema.safeParse(input).success).toBe(false);
  });
});

describe('reviewLogRecordSchema', () => {
  test('accepts the records core produces', () => {
    const answered = review(scheduler, 'L01:L01-c01', newEntry(scheduler, 'L01:L01-c01', NOW), 'wrong', NOW).record;
    const imported = Object.entries(srsMap).flatMap(([key, legacy]) => Object.values(importFixture(scheduler, key, legacy).records));
    const corrected = { ...record, o: 'wrong', g: 1, ms: null, fix: 'L01:L01-c01@1' } as const;
    for (const each of [record, corrected, { ...answered, ms: 1000, fix: null }, ...imported]) {
      expect(reviewLogRecordSchema.parse(each)).toEqual(each);
    }
  });

  test.each([
    ['an extra field', { ...record, extra: 1 }],
    ['a missing ms', { k: record.k, t: record.t, g: record.g, o: record.o, fix: null }],
    ['rating 4', { ...record, g: 4 }],
    ['an unknown outcome', { ...record, o: 'maybe' }],
    ['a numeric fix', { ...record, fix: 1 }],
    ['a key that is not an entry key', { ...record, k: 'L01-c01' }],
    ['a fractional time', { ...record, t: 1.5 }],
    ['a rating that differs from the outcome', { ...record, o: 'wrong', g: 3 }],
  ])('rejects %s', (_name, input) => {
    expect(reviewLogRecordSchema.safeParse(input).success).toBe(false);
  });
});

describe('skip records', () => {
  const skip = { k: 'L01:L01-c01', t: NOW, g: null, o: 'skip', ms: 900, fix: null } as const;

  test('accepts a skip record with a null rating', () => {
    expect(reviewLogRecordSchema.parse(skip)).toEqual(skip);
  });

  test('rejects a null rating on a rated outcome', () => {
    const result = reviewLogRecordSchema.safeParse({ ...skip, o: 'wrong' });
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['g']]);
  });

  test('rejects a rating on a skip', () => {
    const result = reviewLogRecordSchema.safeParse({ ...skip, g: 1 });
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['g']]);
  });

  test('rejects a skip in recent', () => {
    const state = { ...hardState(), recent: [{ t: NOW, o: 'skip' }] };
    expect(entryStateSchema.safeParse(state).success).toBe(false);
  });
});

describe('storedDaySchema', () => {
  test('accepts a full day and an empty day', () => {
    expect(storedDaySchema.parse(fullDay)).toEqual(fullDay);
    expect(storedDaySchema.parse({})).toEqual({});
  });

  test('accepts a day with telemetry', () => {
    const day: StoredDay = {
      ...fullDay,
      telemetry: {
        sessions: { quick: 1, redo: 2 },
        answers: { translate: { skip: 1 } },
        hints: { l1: 3, l2: 1 },
        ask: 1,
        reports: 1,
      },
    };
    expect(storedDaySchema.parse(day)).toEqual(day);
  });

  test('accepts telemetry with an unknown lower-case session mode', () => {
    const day = { ...fullDay, telemetry: { sessions: { own: 1, quick: 2 } } };
    expect(storedDaySchema.parse(day)).toEqual(day);
  });

  test('a stats month with an unknown lower-case session mode parses', () => {
    const month = { schemaVersion: SCHEMA_VERSION, days: { '05': { n: 1, telemetry: { sessions: { weak: 1 } } } } };
    expect(statsMonthSchema.safeParse(month).success).toBe(true);
  });

  test.each([
    ['an upper-case session mode', { sessions: { Own: 1 } }],
    ['a session mode with a digit', { sessions: { own2: 1 } }],
    ['a session mode with an underscore', { sessions: { own_x: 1 } }],
    ['an unknown outcome', { answers: { vocab: { maybe: 1 } } }],
    ['an unknown card type', { answers: { quiz: { correct: 1 } } }],
    ['an unknown hint level', { hints: { l3: 1 } }],
    ['a negative ask', { ask: -1 }],
    ['an extra field', { extra: 1 }],
  ])('rejects telemetry with %s', (_name, telemetry) => {
    expect(storedDaySchema.safeParse({ ...fullDay, telemetry }).success).toBe(false);
  });

  test('accepts a stored day with skip', () => {
    const day = { ...fullDay, skip: 2 };
    expect(storedDaySchema.parse(day)).toEqual(day);
  });

  test('accepts the days core produces', () => {
    const answered = answerCounters({ outcome: 'correct', hinted: false, ms: 1500, category: 'corr' });
    const overridden = addCounters(answered, overrideCounters('vocab'));
    const rebuilt = Object.values(rebuildDays({ entries: { 'L01:L01-c01': hardState() }, stored: {}, timeZone: BERLIN, kinds: {} }));
    for (const day of [answered, overridden, ...rebuilt]) expect(storedDaySchema.parse(day)).toEqual(day);
  });

  test.each([
    ['an extra field', { ...fullDay, extra: 1 }],
    ['an extra field in a category', { ...fullDay, cat: { vocab: { n: 1, ok: 1, extra: 1 } } }],
    ['an unknown category', { ...fullDay, cat: { own: { n: 1, ok: 1 } } }],
    ['a fractional counter', { ...fullDay, n: 1.5 }],
    ['six buckets', { ...fullDay, buckets: [0, 0, 0, 0, 0, 0] }],
    ['a negative bucket', { ...fullDay, buckets: [-1, 0, 0, 0, 0, 0, 0] }],
    ['approx false', { ...fullDay, approx: false }],
  ])('rejects %s', (_name, input) => {
    expect(storedDaySchema.safeParse(input).success).toBe(false);
  });
});
