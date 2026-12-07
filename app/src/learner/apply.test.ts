import type { EntryState } from '@repentitor/core/srs/state';
import { answerCounters, emptyCounters } from '@repentitor/core/stats/day';
import type { Buckets } from '@repentitor/core/stats/interval';
import type { Word } from '@repentitor/core/store/words';
import { describe, expect, it } from 'vitest';
import {
  entryKeysOf,
  itemKeysOf,
  pageOfWord,
  removedKeysOf,
  statesOf,
  trainable,
  withDay,
  withNewer,
  withRemovals,
  withStates,
  withWord,
} from './apply.ts';
import type { LearnerData } from './port.ts';

const state = (reps: number, lastReviewAt: number | null = 500): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 3,
  stabilityFast: 2,
  difficulty: 5,
  dueAt: 1_000,
  lastReviewAt,
  reps,
  lapses: 0,
  scheduledDays: 3,
  learningStep: 0,
  v: 1,
  recent: [],
  hard: null,
});

const lesson = (id: string, itemIds: string[], exerciseIds: string[] = []) =>
  ({
    id,
    items: itemIds.map((item) => ({ id: item })),
    exercises: exerciseIds.map((exercise) => ({ id: exercise })),
  }) as unknown as LearnerData['lessons'][string];

const empty = (): LearnerData => ({ lessons: {}, progress: {}, words: {}, removed: {}, stats: {} });

const word = (patch: Partial<Word> = {}): Word => ({ native: 'dom', en: 'house', example: '', note: '', accept: [], at: 1, ...patch });

const withOwn = (words: Record<string, Word>, items: Record<string, EntryState> = {}): LearnerData => ({
  ...empty(),
  words: { '2026-12': { schemaVersion: 1, updatedAt: 7, words, items } },
});

const buckets: Buckets = [1, 0, 0, 0, 0, 0, 0];
const right = answerCounters({ outcome: 'correct', hinted: false, ms: 1_000, category: 'vocab' });

describe('statesOf', () => {
  it('keys the items and exercises of every progress document', () => {
    const data: LearnerData = {
      ...empty(),
      progress: {
        L01: { schemaVersion: 1, updatedAt: null, items: { c01: state(1) }, exercises: { e01: state(2) } },
        L02: { schemaVersion: 1, updatedAt: null, items: { c05: state(3) } },
        L03: { schemaVersion: 1, updatedAt: null },
      },
    };
    expect(statesOf(data)).toEqual({ 'L01:c01': state(1), 'L01:ex:e01': state(2), 'L02:c05': state(3) });
  });

  it('keys the state of a trainable own word', () => {
    expect(statesOf(withOwn({ w1: word() }, { w1: state(1) }))).toEqual({ 'own:w1': state(1) });
  });

  it('leaves out the state of a word without English and of a state without its word', () => {
    expect(statesOf(withOwn({ w1: word({ en: ' ' }) }, { w1: state(1), w2: state(2) }))).toEqual({});
  });
});

describe('entryKeysOf', () => {
  it('lists the item and exercise keys of every lesson', () => {
    const data: LearnerData = { ...empty(), lessons: { L01: lesson('L01', ['c01'], ['e01']), L02: lesson('L02', ['c01']) } };
    expect(entryKeysOf(data)).toEqual(['L01:c01', 'L01:ex:e01', 'L02:c01']);
  });

  it('leaves out a removed entry', () => {
    const data: LearnerData = {
      ...empty(),
      lessons: { L01: lesson('L01', ['c01', 'c02'], ['e01']) },
      removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: 5 }, exercises: { e01: 6 } } },
    };
    expect(entryKeysOf(data)).toEqual(['L01:c02']);
  });

  it('ends with the key of a trainable own word and leaves out a blank one', () => {
    const data: LearnerData = { ...withOwn({ w1: word(), w2: word({ en: '' }) }), lessons: { L01: lesson('L01', ['c01']) } };
    expect(entryKeysOf(data)).toEqual(['L01:c01', 'own:w1']);
  });
});

describe('removedKeysOf', () => {
  it('lists the marked items and exercises of loaded lessons', () => {
    const data: LearnerData = {
      ...empty(),
      lessons: { L01: lesson('L01', ['c01', 'c02'], ['e01', 'e02']) },
      removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c02: 5 }, exercises: { e01: 6 } } },
    };
    expect(removedKeysOf(data)).toEqual(new Set(['L01:c02', 'L01:ex:e01']));
  });

  it('leaves out a mark of an unloaded lesson and of an entry id the lesson lacks', () => {
    const data: LearnerData = {
      ...empty(),
      lessons: { L01: lesson('L01', ['c01'], ['e01']) },
      removed: {
        L01: { schemaVersion: 1, updatedAt: null, items: { c09: 5 }, exercises: { e09: 6 } },
        L02: { schemaVersion: 1, updatedAt: null, items: { c01: 5 } },
      },
    };
    expect(removedKeysOf(data)).toEqual(new Set());
  });
});

describe('itemKeysOf', () => {
  it('lists the key of every lesson item', () => {
    const data: LearnerData = { ...empty(), lessons: { L01: lesson('L01', ['c01', 'c02']), L02: lesson('L02', ['c01']) } };
    expect(itemKeysOf(data)).toEqual(['L01:c01', 'L01:c02', 'L02:c01']);
  });

  it('leaves out a removed entry', () => {
    const data: LearnerData = {
      ...empty(),
      lessons: { L01: lesson('L01', ['c01', 'c02']) },
      removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c02: 5 } } },
    };
    expect(itemKeysOf(data)).toEqual(['L01:c01']);
  });

  it('ends with the key of a trainable own word and leaves out a blank one', () => {
    const data: LearnerData = { ...withOwn({ w1: word(), w2: word({ en: '' }) }), lessons: { L01: lesson('L01', ['c01']) } };
    expect(itemKeysOf(data)).toEqual(['L01:c01', 'own:w1']);
  });
});

describe('withStates', () => {
  it('creates a missing progress document with a pending update time', () => {
    const data = empty();
    const next = withStates(data, { 'L01:c01': state(1), 'L01:ex:e01': state(2) });
    expect(next.progress.L01).toEqual({ schemaVersion: 1, updatedAt: null, items: { c01: state(1) }, exercises: { e01: state(2) } });
    expect(data).toEqual(empty());
  });

  it('replaces one entry and keeps the others', () => {
    const data: LearnerData = {
      ...empty(),
      progress: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: state(1), c02: state(4) } } },
    };
    const before = structuredClone(data);
    const next = withStates(data, { 'L01:c01': state(9) });
    expect(next.progress.L01).toEqual({ schemaVersion: 1, updatedAt: 7, items: { c01: state(9), c02: state(4) } });
    expect(data).toEqual(before);
  });

  it('puts the state of an own word into the page that holds it', () => {
    const data = withOwn({ w1: word() }, { w2: state(4) });
    const before = structuredClone(data);
    const next = withStates(data, { 'own:w1': state(1) });
    expect(next.words['2026-12']).toEqual({ schemaVersion: 1, updatedAt: 7, words: { w1: word() }, items: { w1: state(1), w2: state(4) } });
    expect(data).toEqual(before);
  });

  it('returns the data unchanged for an own key without its word', () => {
    expect(withStates(empty(), { 'own:w1': state(1) })).toEqual(empty());
  });
});

describe('trainable', () => {
  it('needs English text', () => {
    expect([trainable(word()), trainable(word({ en: '' })), trainable(word({ en: '  ' }))]).toEqual([true, false, false]);
  });
});

describe('pageOfWord', () => {
  it('finds the page that holds the word', () => {
    expect([pageOfWord(withOwn({ w1: word() }), 'w1'), pageOfWord(withOwn({ w1: word() }), 'w2')]).toEqual(['2026-12', undefined]);
  });
});

describe('withWord', () => {
  it('sets a word and creates a missing page with a pending update time', () => {
    const data = empty();
    const next = withWord(data, '2026-12', 'w1', word());
    expect(next.words['2026-12']).toEqual({ schemaVersion: 1, updatedAt: null, words: { w1: word() } });
    expect(data).toEqual(empty());
  });

  it('sets a word on a stored page and keeps the others', () => {
    const next = withWord(withOwn({ w1: word() }), '2026-12', 'w2', word({ en: 'car' }));
    expect(next.words['2026-12']?.words).toEqual({ w1: word(), w2: word({ en: 'car' }) });
  });

  it('removes the word, its state and its explanation and keeps the rest', () => {
    const page = {
      schemaVersion: 1 as const,
      updatedAt: 7,
      words: { w1: word(), w2: word() },
      items: { w1: state(1), w2: state(2) },
      explanations: { w1: 'x', w2: 'y' },
    };
    const data: LearnerData = { ...empty(), words: { '2026-12': page } };
    const before = structuredClone(data);
    const next = withWord(data, '2026-12', 'w1', null);
    expect(next.words['2026-12']).toEqual({ ...page, words: { w2: word() }, items: { w2: state(2) }, explanations: { w2: 'y' } });
    expect(data).toEqual(before);
  });
});

describe('withRemovals', () => {
  it('sets a mark and creates a missing document with a pending update time', () => {
    const data = empty();
    const next = withRemovals(data, { 'L01:c01': 5, 'L01:ex:e01': 6 });
    expect(next.removed.L01).toEqual({ schemaVersion: 1, updatedAt: null, items: { c01: 5 }, exercises: { e01: 6 } });
    expect(data).toEqual(empty());
  });

  it('deletes a mark and keeps the document', () => {
    const data: LearnerData = { ...empty(), removed: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: 5, c02: 6 } } } };
    const before = structuredClone(data);
    const next = withRemovals(data, { 'L01:c01': null });
    expect(next.removed.L01).toEqual({ schemaVersion: 1, updatedAt: 7, items: { c02: 6 } });
    expect(withRemovals(next, { 'L01:c02': null }).removed.L01).toEqual({ schemaVersion: 1, updatedAt: 7, items: {} });
    expect(data).toEqual(before);
  });

  it('rejects an own word key', () => {
    expect(() => withRemovals(empty(), { 'own:w1': 5 })).toThrow('own:w1: not a lesson entry key');
  });
});

describe('withDay', () => {
  it('creates a missing month with the day, its buckets and one active day', () => {
    const data = empty();
    const next = withDay(data, '2026-11-26', right, buckets, null);
    expect(next.stats['2026-11']).toEqual({ schemaVersion: 1, activeDays: ['2026-11-26'], days: { '26': { ...right, buckets } } });
    expect(data).toEqual(empty());
  });

  it('sums two answers of one day and keeps one active day', () => {
    const newer: Buckets = [0, 1, 0, 0, 0, 0, 0];
    const next = withDay(withDay(empty(), '2026-11-26', right, buckets, null), '2026-11-26', right, newer, null);
    const month = next.stats['2026-11'];
    expect(month?.activeDays).toEqual(['2026-11-26']);
    expect(month?.days?.['26']).toMatchObject({ n: 2, ok: 2, ms: 2_000, cat: { vocab: { n: 2, ok: 2 } }, buckets: newer });
  });

  it('adds onto a stored day that lacks counters and keeps other days', () => {
    const data: LearnerData = {
      ...empty(),
      stats: { '2026-11': { schemaVersion: 1, activeDays: ['2026-11-25'], days: { '25': { n: 3 }, '26': { ok: 1 } } } },
    };
    const next = withDay(data, '2026-11-26', right, buckets, null);
    expect(next.stats['2026-11']?.activeDays).toEqual(['2026-11-25', '2026-11-26']);
    expect(next.stats['2026-11']?.days?.['25']).toEqual({ n: 3 });
    expect(next.stats['2026-11']?.days?.['26']).toMatchObject({ n: 1, ok: 2, wrong: 0, buckets });
  });

  it('returns the data unchanged when every counter is zero', () => {
    const data = empty();
    expect(withDay(data, '2026-11-26', emptyCounters(), buckets, null)).toBe(data);
  });

  it('adds telemetry to a stored day with zero counters and keeps its counters and buckets', () => {
    const data: LearnerData = {
      ...empty(),
      stats: { '2026-11': { schemaVersion: 1, days: { '26': { n: 3, buckets } } } },
    };
    const next = withDay(data, '2026-11-26', emptyCounters(), [0, 0, 0, 0, 0, 0, 9], { hints: { l1: 2 } });
    expect(next.stats['2026-11']?.days?.['26']).toEqual({ n: 3, buckets, telemetry: { hints: { l1: 2 } } });
  });

  it('sums telemetry into the stored one on an answered day', () => {
    const data: LearnerData = {
      ...empty(),
      stats: { '2026-11': { schemaVersion: 1, days: { '26': { n: 1, telemetry: { hints: { l1: 1 } } } } } },
    };
    const next = withDay(data, '2026-11-26', right, buckets, { hints: { l1: 2 }, ask: 1 });
    expect(next.stats['2026-11']?.days?.['26']?.telemetry).toEqual({ hints: { l1: 3 }, ask: 1 });
  });

  it('returns the data unchanged when every counter is zero and telemetry is null', () => {
    const data: LearnerData = { ...empty(), stats: { '2026-11': { schemaVersion: 1, days: { '26': { n: 3 } } } } };
    expect(withDay(data, '2026-11-26', emptyCounters(), buckets, null)).toBe(data);
  });

  it('counts a category change as a write', () => {
    const next = withDay(empty(), '2026-11-26', { ...emptyCounters(), cat: { gram: { n: 0, ok: 1 } } }, buckets, null);
    expect(next.stats['2026-11']?.days?.['26']).toMatchObject({ cat: { gram: { n: 0, ok: 1 } }, buckets });
  });

  it('leaves an absent active days list absent when only skips were counted', () => {
    const next = withDay(empty(), '2026-11-26', { ...emptyCounters(), skip: 1 }, buckets, null);
    expect(next.stats['2026-11']).toEqual({ schemaVersion: 1, days: { '26': { ...emptyCounters(), skip: 1, buckets } } });
  });

  it('keeps the category counters of a stored day', () => {
    const data: LearnerData = {
      ...empty(),
      stats: { '2026-11': { schemaVersion: 1, days: { '26': { n: 1, cat: { gram: { n: 1, ok: 0 } } } } } },
    };
    const next = withDay(data, '2026-11-26', right, buckets, null);
    expect(next.stats['2026-11']?.days?.['26']?.cat).toEqual({ vocab: { n: 1, ok: 1 }, gram: { n: 1, ok: 0 } });
  });
});

describe('withNewer', () => {
  const base: LearnerData = {
    ...empty(),
    progress: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: state(1, 500), c02: state(2, 900), c03: state(3, null) } } },
  };

  it('takes a written state with a later review', () => {
    expect(withNewer(base, { 'L01:c01': state(8, 600) }).progress.L01?.items?.c01).toEqual(state(8, 600));
  });

  it('keeps the data state when it is newer', () => {
    const next = withNewer(base, { 'L01:c02': state(8, 600) });
    expect(next.progress.L01?.items).toEqual(base.progress.L01?.items);
  });

  it('takes a written state with the same review time', () => {
    expect(withNewer(base, { 'L01:c01': state(9, 500) }).progress.L01?.items?.c01).toEqual(state(9, 500));
  });

  it('takes a written state when the data has no review or no state', () => {
    const next = withNewer(base, { 'L01:c03': state(8, 100), 'L01:c04': state(5, 100) });
    expect(next.progress.L01?.items?.c03).toEqual(state(8, 100));
    expect(next.progress.L01?.items?.c04).toEqual(state(5, 100));
  });

  it('keeps the data state when the written one was never reviewed', () => {
    expect(withNewer(base, { 'L01:c01': state(8, null) }).progress.L01?.items?.c01).toEqual(state(1, 500));
  });

  const flagged = (reps: number, at: number | null): EntryState => ({
    ...state(reps, 500),
    hard: at === null ? null : { state: 'hard', at, auto: false },
  });
  const tied = (data: EntryState): LearnerData => ({ ...empty(), progress: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: data } } } });

  it('takes a written state with an equal review and a later hard time', () => {
    const next = withNewer(tied(flagged(1, 100)), { 'L01:c01': flagged(1, 200) });
    expect(next.progress.L01?.items?.c01).toEqual(flagged(1, 200));
  });

  it('takes a written state with an equal review and a hard flag where the data has none', () => {
    const next = withNewer(tied(flagged(1, null)), { 'L01:c01': flagged(1, 200) });
    expect(next.progress.L01?.items?.c01).toEqual(flagged(1, 200));
  });

  it('keeps the data state with an equal review when its hard time is later', () => {
    expect(withNewer(tied(flagged(1, 300)), { 'L01:c01': flagged(2, 200) }).progress.L01?.items?.c01).toEqual(flagged(1, 300));
  });

  it('takes a written state with an equal review and an equal hard time', () => {
    expect(withNewer(tied(flagged(1, 200)), { 'L01:c01': flagged(2, 200) }).progress.L01?.items?.c01).toEqual(flagged(2, 200));
  });

  it('keeps the data state with an equal review when the written one has no hard flag', () => {
    expect(withNewer(tied(flagged(1, 100)), { 'L01:c01': flagged(2, null) }).progress.L01?.items?.c01).toEqual(flagged(1, 100));
  });

  it('never mutates its inputs', () => {
    const before = structuredClone(base);
    const written = { 'L01:c01': state(8, 600) };
    withNewer(base, written);
    expect(base).toEqual(before);
    expect(written).toEqual({ 'L01:c01': state(8, 600) });
  });
});
