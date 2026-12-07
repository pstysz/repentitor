import type { ReviewLogRecord } from '@repentitor/core/log/record';
import type { EntryState } from '@repentitor/core/srs/state';
import { emptyCounters } from '@repentitor/core/stats/day';
import type { Buckets } from '@repentitor/core/stats/interval';
import { wordPagePath } from '@repentitor/core/store/paths';
import { type Report, reportSchema } from '@repentitor/core/store/report';
import type { StatsSummary } from '@repentitor/core/store/stats';
import type { Word, WordPage } from '@repentitor/core/store/words';
import { describe, expect, it } from 'vitest';
import type { WriteOp } from './port.ts';
import { answerOps, flushOps, hardOps, type Known, type ReportFields, removalOps, reportOps, summaryOp, wordOps } from './writes.ts';

const state = (reps: number): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 3,
  stabilityFast: 2,
  difficulty: 5,
  dueAt: 1_000,
  lastReviewAt: 500,
  reps,
  lapses: 0,
  scheduledDays: 3,
  learningStep: 0,
  v: 1,
  recent: [],
  hard: null,
});

const record = (k: string): ReviewLogRecord => ({ k, t: 500, g: 3, o: 'correct', ms: 900, fix: null });

const nothingKnown: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
const everythingKnown: Known = {
  progress: new Set(['L01']),
  months: new Set(['2026-11']),
  logDays: new Set(['2026-11-26']),
  removed: new Set(['L01']),
  words: new Set(['2026-12']),
};
const buckets: Buckets = [1, 0, 0, 0, 0, 0, 0];
const day = '2026-11-26';

const word = (en: string): Word => ({ native: 'n', en, example: '', note: '', accept: [], at: 100 });
const page = (words: Record<string, Word>, items: Record<string, EntryState> = {}): WordPage => ({
  schemaVersion: 1,
  updatedAt: null,
  words,
  items,
});
const updatedAt = { path: ['updatedAt'], value: { kind: 'serverTime' } };
const orphanDeletes = [
  { path: ['items', 'x'], value: { kind: 'delete' } },
  { path: ['explanations', 'x'], value: { kind: 'delete' } },
];

describe('answerOps', () => {
  it('updates a known progress document without a schema version', () => {
    const ops = answerOps({ uid: 'u1', day, states: { 'L01:c01': state(1) }, records: {}, pages: {}, known: everythingKnown });
    expect(ops).toEqual([
      {
        path: 'learners/u1/progress/L01',
        mode: 'update',
        fields: [
          { path: ['items', 'c01'], value: { kind: 'value', value: state(1) } },
          { path: ['updatedAt'], value: { kind: 'serverTime' } },
        ],
      },
    ]);
  });

  it('merges an unknown progress document with the schema version', () => {
    const [op] = answerOps({ uid: 'u1', day, states: { 'L01:c01': state(1) }, records: {}, pages: {}, known: nothingKnown });
    expect(op).toEqual({
      path: 'learners/u1/progress/L01',
      mode: 'merge',
      fields: [
        { path: ['items', 'c01'], value: { kind: 'value', value: state(1) } },
        { path: ['updatedAt'], value: { kind: 'serverTime' } },
        { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
      ],
    });
  });

  it('puts an exercise under exercises and keeps it with its linked item in one op', () => {
    const ops = answerOps({
      uid: 'u1',
      day,
      states: { 'L01:ex:e01': state(2), 'L01:c01': state(1) },
      records: {},
      pages: {},
      known: everythingKnown,
    });
    expect(ops).toHaveLength(1);
    expect(ops[0]?.fields.map((field) => field.path)).toEqual([['exercises', 'e01'], ['items', 'c01'], ['updatedAt']]);
  });

  it('writes one op per lesson', () => {
    const ops = answerOps({ uid: 'u1', day, states: { 'L01:c01': state(1), 'L02:c01': state(1) }, records: {}, pages: {}, known: everythingKnown });
    expect(ops.map((op) => [op.path, op.mode])).toEqual([
      ['learners/u1/progress/L01', 'update'],
      ['learners/u1/progress/L02', 'merge'],
    ]);
  });

  it('updates a known day of the review log, one field per record', () => {
    const ops = answerOps({
      uid: 'u1',
      day,
      states: {},
      records: { rv1: record('L01:c01'), rv2: record('L01:c02') },
      pages: {},
      known: everythingKnown,
    });
    expect(ops).toEqual([
      {
        path: 'learners/u1/reviewLog/2026-11-26',
        mode: 'update',
        fields: [
          { path: ['r', 'rv1'], value: { kind: 'value', value: record('L01:c01') } },
          { path: ['r', 'rv2'], value: { kind: 'value', value: record('L01:c02') } },
        ],
      },
    ]);
  });

  it('merges an unknown day of the review log with the schema version', () => {
    const [op] = answerOps({ uid: 'u1', day, states: {}, records: { rv1: record('L01:c01') }, pages: {}, known: nothingKnown });
    expect(op?.mode).toBe('merge');
    expect(op?.fields.at(-1)).toEqual({ path: ['schemaVersion'], value: { kind: 'value', value: 1 } });
  });

  it('puts the progress op first and the log op second', () => {
    const ops = answerOps({
      uid: 'u1',
      day,
      states: { 'L01:c01': state(1) },
      records: { rv1: record('L01:c01') },
      pages: {},
      known: everythingKnown,
    });
    expect(ops.map((op) => op.path)).toEqual(['learners/u1/progress/L01', 'learners/u1/reviewLog/2026-11-26']);
  });

  it('updates the known page of an own word with its state', () => {
    const pages = { '2026-12': page({ w1: word('cat') }) };
    expect(answerOps({ uid: 'u1', day, states: { 'own:w1': state(1) }, records: {}, pages, known: everythingKnown })).toEqual([
      {
        path: wordPagePath('u1', '2026-12'),
        mode: 'update',
        fields: [{ path: ['items', 'w1'], value: { kind: 'value', value: state(1) } }, updatedAt],
      },
    ]);
  });

  it('merges an unknown page of an own word with the schema version', () => {
    const pages = { '2026-12': page({ w1: word('cat') }) };
    expect(answerOps({ uid: 'u1', day, states: { 'own:w1': state(1) }, records: {}, pages, known: nothingKnown })).toEqual([
      {
        path: wordPagePath('u1', '2026-12'),
        mode: 'merge',
        fields: [
          { path: ['items', 'w1'], value: { kind: 'value', value: state(1) } },
          updatedAt,
          { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
        ],
      },
    ]);
  });

  it('writes no page op for an own key without a word', () => {
    const pages = { '2026-12': page({ w1: word('cat') }) };
    expect(answerOps({ uid: 'u1', day, states: { 'own:w2': state(1) }, records: {}, pages, known: everythingKnown })).toEqual([]);
  });

  it('deletes the orphan states of the page it answers on', () => {
    const pages = { '2026-12': page({ w1: word('cat') }, { w1: state(1), x: state(2) }) };
    const [op] = answerOps({ uid: 'u1', day, states: { 'own:w1': state(3) }, records: {}, pages, known: everythingKnown });
    expect(op?.fields).toEqual([{ path: ['items', 'w1'], value: { kind: 'value', value: state(3) } }, ...orphanDeletes, updatedAt]);
  });

  it('puts the progress op first, the page op second and the log op last', () => {
    const pages = { '2026-12': page({ w1: word('cat') }) };
    const ops = answerOps({
      uid: 'u1',
      day,
      states: { 'own:w1': state(1), 'L01:c01': state(1) },
      records: { rv1: record('own:w1') },
      pages,
      known: everythingKnown,
    });
    expect(ops.map((op) => op.path)).toEqual(['learners/u1/progress/L01', wordPagePath('u1', '2026-12'), 'learners/u1/reviewLog/2026-11-26']);
  });

  it('writes nothing for a call without states and records', () => {
    expect(answerOps({ uid: 'u1', day, states: {}, records: {}, pages: {}, known: nothingKnown })).toEqual([]);
  });
});

describe('flushOps', () => {
  const counters = { ...emptyCounters(), n: 1, ok: 1, ms: 900, cat: { vocab: { n: 1, ok: 1 } } };

  it('increments each counter, sets the buckets and unions the active day', () => {
    const [op] = flushOps({ uid: 'u1', day, counters, buckets, telemetry: null, known: everythingKnown });
    expect(op?.path).toBe('learners/u1/stats/2026-11');
    expect(op?.mode).toBe('update');
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'n'], value: { kind: 'increment', by: 1 } });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'ms'], value: { kind: 'increment', by: 900 } });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'cat', 'vocab', 'ok'], value: { kind: 'increment', by: 1 } });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'buckets'], value: { kind: 'value', value: buckets } });
    expect(op?.fields).toContainEqual({ path: ['activeDays'], value: { kind: 'union', values: ['2026-11-26'] } });
  });

  it('merges an unknown month with the schema version', () => {
    const [op] = flushOps({ uid: 'u1', day, counters, buckets, telemetry: null, known: nothingKnown });
    expect(op?.mode).toBe('merge');
    expect(op?.fields.at(-1)).toEqual({ path: ['schemaVersion'], value: { kind: 'value', value: 1 } });
  });

  it('leaves the active days alone when only skips were counted', () => {
    const [op] = flushOps({ uid: 'u1', day, counters: { ...emptyCounters(), skip: 1 }, buckets, telemetry: null, known: everythingKnown });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'skip'], value: { kind: 'increment', by: 1 } });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'buckets'], value: { kind: 'value', value: buckets } });
    expect(op?.fields.some((field) => field.path[0] === 'activeDays')).toBe(false);
  });

  it('writes nothing when every counter is 0', () => {
    expect(flushOps({ uid: 'u1', day, counters: emptyCounters(), buckets, telemetry: null, known: nothingKnown })).toEqual([]);
  });

  it('adds one increment per telemetry leaf beside the day counters', () => {
    const telemetry = { answers: { vocab: { correct: 1 } }, hints: { l1: 2 } };
    const [op] = flushOps({ uid: 'u1', day, counters, buckets, telemetry, known: everythingKnown });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'telemetry', 'answers', 'vocab', 'correct'], value: { kind: 'increment', by: 1 } });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'telemetry', 'hints', 'l1'], value: { kind: 'increment', by: 2 } });
    expect(op?.fields).toContainEqual({ path: ['days', '26', 'buckets'], value: { kind: 'value', value: buckets } });
    expect(op?.fields).toContainEqual({ path: ['activeDays'], value: { kind: 'union', values: ['2026-11-26'] } });
  });

  it('writes only the telemetry increments when every counter is 0', () => {
    const [op, ...rest] = flushOps({
      uid: 'u1',
      day,
      counters: emptyCounters(),
      buckets,
      telemetry: { sessions: { quick: 1 } },
      known: everythingKnown,
    });
    expect(rest).toEqual([]);
    expect(op?.fields).toEqual([{ path: ['days', '26', 'telemetry', 'sessions', 'quick'], value: { kind: 'increment', by: 1 } }]);
  });
});

describe('removalOps', () => {
  const at = Date.parse('2026-11-27T21:00:00+01:00');
  const updatedAt = { path: ['updatedAt'], value: { kind: 'serverTime' } };

  it('merges an unknown removal document with the schema version and the server time', () => {
    expect(removalOps('u1', { 'L01:c01': at }, nothingKnown)).toEqual([
      {
        path: 'learners/u1/removed/L01',
        mode: 'merge',
        fields: [
          { path: ['items', 'c01'], value: { kind: 'value', value: at } },
          updatedAt,
          { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
        ],
      },
    ]);
  });

  it('updates a known removal document by field path', () => {
    expect(removalOps('u1', { 'L01:ex:e01': at }, everythingKnown)).toEqual([
      {
        path: 'learners/u1/removed/L01',
        mode: 'update',
        fields: [{ path: ['exercises', 'e01'], value: { kind: 'value', value: at } }, updatedAt],
      },
    ]);
  });

  it('deletes the mark of a restore with a delete field', () => {
    expect(removalOps('u1', { 'L01:c01': null }, everythingKnown)).toEqual([
      { path: 'learners/u1/removed/L01', mode: 'update', fields: [{ path: ['items', 'c01'], value: { kind: 'delete' } }, updatedAt] },
    ]);
  });

  it('writes one op per lesson', () => {
    const ops = removalOps('u1', { 'L01:c01': at, 'L02:c01': at, 'L01:c02': null }, everythingKnown);
    expect(ops.map((op) => [op.path, op.mode, op.fields.length])).toEqual([
      ['learners/u1/removed/L01', 'update', 3],
      ['learners/u1/removed/L02', 'merge', 3],
    ]);
  });

  it('rejects an own word key', () => {
    expect(() => removalOps('u1', { 'own:w1': at }, nothingKnown)).toThrow('own:w1: not a lesson entry key');
  });
});

describe('wordOps', () => {
  const path = wordPagePath('u1', '2026-12');

  it('updates the word on a known page', () => {
    expect(wordOps('u1', '2026-12', 'w1', word('cat'), page({}), everythingKnown)).toEqual({
      path,
      mode: 'update',
      fields: [{ path: ['words', 'w1'], value: { kind: 'value', value: word('cat') } }, updatedAt],
    });
  });

  it('merges the word on an unknown page with the schema version', () => {
    expect(wordOps('u1', '2026-12', 'w1', word('cat'), undefined, nothingKnown)).toEqual({
      path,
      mode: 'merge',
      fields: [
        { path: ['words', 'w1'], value: { kind: 'value', value: word('cat') } },
        updatedAt,
        { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
      ],
    });
  });

  it('deletes the word, its state and its explanation', () => {
    expect(wordOps('u1', '2026-12', 'w1', null, page({ w1: word('cat') }, { w1: state(1) }), everythingKnown)).toEqual({
      path,
      mode: 'update',
      fields: [
        { path: ['words', 'w1'], value: { kind: 'delete' } },
        { path: ['items', 'w1'], value: { kind: 'delete' } },
        { path: ['explanations', 'w1'], value: { kind: 'delete' } },
        updatedAt,
      ],
    });
  });

  it('a save deletes the orphan states of the cached page', () => {
    const op = wordOps('u1', '2026-12', 'w1', word('cat'), page({}, { x: state(1) }), everythingKnown);
    expect(op.fields).toEqual([{ path: ['words', 'w1'], value: { kind: 'value', value: word('cat') } }, ...orphanDeletes, updatedAt]);
  });

  it('a delete deletes the orphan states of the cached page', () => {
    const op = wordOps('u1', '2026-12', 'w1', null, page({ w1: word('cat') }, { w1: state(1), x: state(2) }), everythingKnown);
    expect(op.fields.map((field) => field.path)).toEqual([
      ['words', 'w1'],
      ['items', 'w1'],
      ['explanations', 'w1'],
      ['items', 'x'],
      ['explanations', 'x'],
      ['updatedAt'],
    ]);
  });

  it('never sets a page', () => {
    const modes = [word('cat'), null].flatMap((each) =>
      [nothingKnown, everythingKnown].map((known) => wordOps('u1', '2026-12', 'w1', each, undefined, known).mode),
    );
    expect(modes).not.toContain('set');
  });
});

describe('hardOps', () => {
  const hard = { state: 'hard' as const, at: Date.parse('2026-12-04T12:00:00+01:00'), auto: false };
  const flag = (path: string[]) => ({ path, value: { kind: 'value', value: hard } });
  const schemaVersion = { path: ['schemaVersion'], value: { kind: 'value', value: 1 } };
  const marked = { ...state(1), hard };
  const whole = { path: ['items', 'w1'], value: { kind: 'value', value: marked } };
  const pages = { '2026-12': page({ w1: word('cat') }, { w1: state(1) }) };
  const withOrphan = { '2026-12': page({ w1: word('cat') }, { w1: state(1), x: state(2) }) };

  it('updates the hard field of a progress item on a known document', () => {
    expect(hardOps('u1', 'L01:c01', marked, {}, everythingKnown)).toEqual([
      { path: 'learners/u1/progress/L01', mode: 'update', fields: [flag(['items', 'c01', 'hard']), updatedAt] },
    ]);
  });

  it('merges the hard field of an exercise on an unknown document with the schema version', () => {
    expect(hardOps('u1', 'L01:ex:e01', marked, {}, nothingKnown)).toEqual([
      { path: 'learners/u1/progress/L01', mode: 'merge', fields: [flag(['exercises', 'e01', 'hard']), updatedAt, schemaVersion] },
    ]);
  });

  it('updates the whole state of an own word on its known page', () => {
    expect(hardOps('u1', 'own:w1', marked, pages, everythingKnown)).toEqual([
      { path: wordPagePath('u1', '2026-12'), mode: 'update', fields: [whole, updatedAt] },
    ]);
  });

  it('merges the whole state of an own word on an unknown page with the schema version', () => {
    expect(hardOps('u1', 'own:w1', marked, pages, nothingKnown)).toEqual([
      { path: wordPagePath('u1', '2026-12'), mode: 'merge', fields: [whole, updatedAt, schemaVersion] },
    ]);
  });

  it('deletes the orphan states of the page of an own word', () => {
    expect(hardOps('u1', 'own:w1', marked, withOrphan, everythingKnown)).toEqual([
      { path: wordPagePath('u1', '2026-12'), mode: 'update', fields: [whole, ...orphanDeletes, updatedAt] },
    ]);
  });

  it('writes nothing for an own key without a word', () => {
    expect(hardOps('u1', 'own:w2', marked, pages, everythingKnown)).toEqual([]);
  });
});

describe('summaryOp', () => {
  it('sets the summary document with one field per key', () => {
    const summary: StatsSummary = { schemaVersion: 1, at: 1_000, streak: 4, lastDay: '2026-11-26', due: 7, hard: 2 };
    expect(summaryOp('u1', summary)).toEqual({
      path: 'learners/u1/stats/summary',
      mode: 'set',
      fields: [
        { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
        { path: ['at'], value: { kind: 'value', value: 1_000 } },
        { path: ['streak'], value: { kind: 'value', value: 4 } },
        { path: ['lastDay'], value: { kind: 'value', value: '2026-11-26' } },
        { path: ['due'], value: { kind: 'value', value: 7 } },
        { path: ['hard'], value: { kind: 'value', value: 2 } },
      ],
    });
  });
});

describe('reportOps', () => {
  const counters = { openReports: 2, reportSeq: 4 };
  const base = { reason: 'accept', comment: 'Mine is right too.', userAnswer: 'went', verdict: 'wrong' } as const;
  const item: ReportFields = { ...base, key: 'L01:L01-v1', lessonId: 'L01', kind: 'item', targetId: 'L01-v1', snapshot: { en: 'go' } };
  const exercise: ReportFields = {
    ...base,
    key: 'L01:ex:L01-e01',
    lessonId: 'L01',
    kind: 'exercise',
    targetId: 'L01-e01',
    snapshot: { answer: 'went' },
  };
  const own: ReportFields = { ...base, key: 'own:w1', pageId: '2026-11-2', kind: 'own', targetId: 'w1', snapshot: { en: 'go' } };
  const unanswered: ReportFields = { ...item, userAnswer: null, verdict: null, snapshot: null };
  const at = 1_790_000_000;

  const stored = (op: WriteOp | undefined): Report => {
    const fields = Object.fromEntries(
      (op?.fields ?? []).map(({ path, value }) => [path.join('.'), value.kind === 'serverTime' ? at : (value as { value: unknown }).value]),
    );
    return reportSchema.parse(fields);
  };

  it.each([
    ['an item', item],
    ['an exercise', exercise],
    ['an own word', own],
    ['a report without an answer', unanswered],
  ])('returns the counter update and the report for %s', (_, fields) => {
    const [update, set, ...rest] = reportOps('u1', fields, counters);
    expect(rest).toEqual([]);
    expect(update).toEqual({
      path: 'learners/u1',
      mode: 'update',
      fields: [
        { path: ['openReports'], value: { kind: 'value', value: 3 } },
        { path: ['reportSeq'], value: { kind: 'value', value: 5 } },
      ],
    });
    expect(set?.path).toBe('learners/u1/reports/r5');
    expect(set?.mode).toBe('set');
  });

  it.each([
    ['an item', item],
    ['an exercise', exercise],
    ['an own word', own],
    ['a report without an answer', unanswered],
  ])('writes fields of %s that parse under the report schema', (_, fields) => {
    const set = reportOps('u1', fields, counters)[1];
    expect(stored(set)).toEqual({ ...fields, status: 'open', createdAt: at });
  });

  it('writes null for the answer, the verdict and the snapshot of a report without an answer', () => {
    const set = reportOps('u1', unanswered, counters)[1];
    for (const name of ['userAnswer', 'verdict', 'snapshot']) {
      expect(set?.fields).toContainEqual({ path: [name], value: { kind: 'value', value: null } });
    }
  });

  it('stamps the creation time with the server time and opens the report', () => {
    const set = reportOps('u1', item, counters)[1];
    expect(set?.fields).toContainEqual({ path: ['createdAt'], value: { kind: 'serverTime' } });
    expect(set?.fields).toContainEqual({ path: ['status'], value: { kind: 'value', value: 'open' } });
  });

  it('numbers the report after the first one from zero', () => {
    const [update, set] = reportOps('u1', item, { openReports: 0, reportSeq: 0 });
    expect(set?.path).toBe('learners/u1/reports/r1');
    expect(update?.fields.map((field) => field.value)).toEqual([
      { kind: 'value', value: 1 },
      { kind: 'value', value: 1 },
    ]);
  });
});
