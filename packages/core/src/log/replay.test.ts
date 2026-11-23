import { describe, expect, test } from 'vitest';
import { overrideAnswer, reviewAnswer, skipAnswer } from '../srs/answer.ts';
import type { RatedOutcome } from '../srs/outcome.ts';
import { createScheduler, type Scheduler } from '../srs/scheduler.ts';
import type { EntryState } from '../srs/state.ts';
import { DAY } from '../srs/time.ts';
import { importFixture, NOW, srsMap } from '../test-support.ts';
import type { ReviewLogRecord } from './record.ts';
import { replayEntry } from './replay.ts';

type Answer = { readonly reviewId: string; readonly outcome: RatedOutcome; readonly now: number };

const imported = (scheduler: Scheduler, key: string) => importFixture(scheduler, key, srsMap[key]);

const answerAll = (scheduler: Scheduler, key: string, start: EntryState | null, answers: readonly Answer[]) => {
  let state = start;
  const records: Record<string, ReviewLogRecord> = {};
  for (const { reviewId, outcome, now } of answers) {
    const result = reviewAnswer(scheduler, { targets: [{ key, state, reviewId }], outcome, now, ms: 2000 });
    state = result.states[key] ?? null;
    Object.assign(records, result.records);
  }
  return { state, records };
};

const threeAnswers: readonly Answer[] = [
  { reviewId: 'r1', outcome: 'correct', now: NOW },
  { reviewId: 'r2', outcome: 'wrong', now: NOW + 4 * DAY },
  { reviewId: 'r3', outcome: 'typo', now: NOW + 5 * DAY },
];

const TRUSTED = [
  'state',
  'scheduleStatus',
  'stability',
  'stabilityFast',
  'difficulty',
  'reps',
  'lapses',
  'learningStep',
  'lastReviewAt',
  'recent',
] as const;

const trusted = (state: EntryState) => Object.fromEntries(TRUSTED.map((field) => [field, state[field]]));

describe('replayEntry', () => {
  test('rebuilds a mapped entry from its live answers', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'L01:ex:L01-e04';
    const start = imported(scheduler, key);
    const live = answerAll(scheduler, key, start.state, threeAnswers);
    expect(replayEntry(scheduler, key, start.state, { ...start.records, ...live.records })).toEqual(live.state);
  });

  test('replays a log with skip records as the log without them', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'L01:ex:L01-e04';
    const start = imported(scheduler, key).state;
    const rated = answerAll(scheduler, key, start, [
      { reviewId: 'r1', outcome: 'correct', now: NOW },
      { reviewId: 'r3', outcome: 'wrong', now: NOW + 4 * DAY },
    ]);
    const skipped = skipAnswer({ targets: [{ key, state: null, reviewId: 'r2' }], now: NOW + 2 * DAY, ms: 1500 });
    const withSkip = { ...rated.records, ...skipped.records };
    expect(Object.keys(withSkip)).toHaveLength(3);
    expect(replayEntry(scheduler, key, start, withSkip)).toEqual(replayEntry(scheduler, key, start, rated.records));
  });

  test('throws on a null start with only skip records', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'L01:ex:L01-e04';
    const { records } = skipAnswer({ targets: [{ key, state: null, reviewId: 'r1' }], now: NOW, ms: 1500 });
    expect(() => replayEntry(scheduler, key, null, records)).toThrow('no start state and no records to replay');
  });

  test('skips imported records', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'H01:H01-c01';
    const start = imported(scheduler, key);
    expect(replayEntry(scheduler, key, start.state, start.records)).toEqual(start.state);
  });

  test('replays the override instead of the corrected answer', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'L01:ex:L01-e02';
    const start = imported(scheduler, key);
    const first = answerAll(scheduler, key, start.state, [{ reviewId: 'r1', outcome: 'correct', now: NOW }]);
    const wrong = answerAll(scheduler, key, first.state, [{ reviewId: 'r2', outcome: 'wrong', now: NOW + 5 * DAY }]);
    const override = overrideAnswer(scheduler, {
      targets: [{ key, before: first.state, hard: null, corrects: 'r2', reviewId: 'r3' }],
      answeredAt: NOW + 5 * DAY,
      ms: 4000,
    });
    const log = { ...start.records, ...first.records, ...wrong.records, ...override.records };
    expect(replayEntry(scheduler, key, start.state, log)).toEqual(override.states[key]);
  });

  test('ignores other keys and the map order', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const own = 'L01:ex:L01-e01';
    const linked = 'L01:L01-c01';
    const starts = { [own]: imported(scheduler, own).state, [linked]: imported(scheduler, linked).state };
    const first = reviewAnswer(scheduler, {
      targets: [
        { key: own, state: starts[own] ?? null, reviewId: 'r1' },
        { key: linked, state: starts[linked] ?? null, reviewId: 'r2' },
      ],
      outcome: 'wrong',
      now: NOW,
      ms: 3000,
    });
    const override = overrideAnswer(scheduler, {
      targets: [
        { key: own, before: starts[own] ?? null, hard: null, corrects: 'r1', reviewId: 'r3' },
        { key: linked, before: starts[linked] ?? null, hard: null, corrects: 'r2', reviewId: 'r4' },
      ],
      answeredAt: NOW,
      ms: 4000,
    });
    const later = answerAll(scheduler, own, override.states[own] ?? null, [{ reviewId: 'r5', outcome: 'correct', now: NOW + 3 * DAY }]);
    const ordered = { ...first.records, ...override.records, ...later.records };
    const shuffled = Object.fromEntries(Object.entries(ordered).reverse());
    expect(Object.keys(shuffled).indexOf('r3')).toBeLessThan(Object.keys(shuffled).indexOf('r1'));
    expect(replayEntry(scheduler, own, starts[own] ?? null, shuffled)).toEqual(later.state);
    expect(replayEntry(scheduler, own, starts[own] ?? null, shuffled)).toEqual(replayEntry(scheduler, own, starts[own] ?? null, ordered));
  });

  test('replays records of one time in reviewId order, not in answer order', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'L01:ex:L01-e04';
    const start = imported(scheduler, key).state;
    const live = answerAll(scheduler, key, start, [
      { reviewId: 'r3', outcome: 'correct', now: NOW + DAY },
      { reviewId: 'r2', outcome: 'wrong', now: NOW },
      { reviewId: 'r1', outcome: 'typo', now: NOW - DAY },
    ]);
    expect(new Set(Object.values(live.records).map(({ t }) => t)).size).toBe(1);
    const idOrder = answerAll(scheduler, key, start, [
      { reviewId: 'r1', outcome: 'typo', now: NOW + DAY },
      { reviewId: 'r2', outcome: 'wrong', now: NOW },
      { reviewId: 'r3', outcome: 'correct', now: NOW - DAY },
    ]);
    const replayed = replayEntry(scheduler, key, start, live.records);
    expect(replayed).toEqual(idOrder.state);
    expect(replayed).not.toEqual(live.state);
    const reversed = Object.fromEntries(Object.entries(live.records).reverse());
    expect(replayEntry(scheduler, key, start, reversed)).toEqual(replayed);
  });

  test('a hard start and an unflagged start give equal trusted fields', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'H01:ex:H01-e02';
    const hard = imported(scheduler, key).state;
    const plain = { ...hard, hard: null };
    const { records } = answerAll(scheduler, key, plain, [
      { reviewId: 'r1', outcome: 'correct', now: NOW },
      { reviewId: 'r2', outcome: 'correct', now: NOW + 10 * DAY },
      { reviewId: 'r3', outcome: 'correct', now: NOW + 40 * DAY },
    ]);
    const fromHard = replayEntry(scheduler, key, hard, records);
    const fromPlain = replayEntry(scheduler, key, plain, records);
    expect(fromHard.dueAt).not.toBe(fromPlain.dueAt);
    expect(trusted(fromHard)).toEqual(trusted(fromPlain));
  });

  test('a missing start replays like live answers on a new entry', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    const key = 'L01:i1';
    const live = answerAll(scheduler, key, null, threeAnswers);
    expect(replayEntry(scheduler, key, null, live.records)).toEqual(live.state);
  });

  test('a missing start with no records throws with the key', async () => {
    const scheduler = await createScheduler({ fuzz: false });
    expect(() => replayEntry(scheduler, 'L01:i1', null, {})).toThrow('L01:i1');
  });
});
