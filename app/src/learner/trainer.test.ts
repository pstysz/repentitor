import type { SessionCard } from '@repentitor/core/session/card';
import { createScheduler } from '@repentitor/core/srs/scheduler';
import type { EntryState } from '@repentitor/core/srs/state';
import { wordPagePath } from '@repentitor/core/store/paths';
import { describe, expect, it } from 'vitest';
import { removedKeysOf } from './apply.ts';
import type { LearnerData, WriteOp } from './port.ts';
import { createTrainer, FLUSH_EVERY } from './trainer.ts';
import type { ReportFields } from './writes.ts';

const berlin = (iso: string): number => Date.parse(iso);

const card = (key: string, linkedKey: string | null = null): SessionCard => ({
  key,
  type: linkedKey === null ? 'vocab' : 'gap',
  prompt: 'p',
  cue: null,
  answer: 'a',
  target: { accept: ['a'], alt: [], strictPunct: false, strictSpelling: false },
  options: null,
  reveal: null,
  explain: '',
  linkedKey,
  category: linkedKey === null ? 'vocab' : 'gram',
});

const vocab = card('L01:c01');
const exercise = card('L01:ex:e01', 'L01:c01');

const lesson = (id: string, itemIds: string[], exerciseIds: string[] = []) =>
  ({
    id,
    items: itemIds.map((item) => ({ id: item })),
    exercises: exerciseIds.map((exercise) => ({ id: exercise })),
  }) as unknown as LearnerData['lessons'][string];

const hardState = (dueAt: number): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 3,
  stabilityFast: 2,
  difficulty: 5,
  dueAt,
  lastReviewAt: berlin('2026-03-01T12:00:00+01:00'),
  reps: 4,
  lapses: 1,
  scheduledDays: 3,
  learningStep: 0,
  v: 1,
  recent: [],
  hard: { state: 'hard', at: berlin('2026-03-05T12:00:00+01:00'), auto: true },
});

const setup = async (initial: Partial<LearnerData> = {}, pending = false, reportWrite?: () => Promise<void>) => {
  let data: LearnerData = { lessons: { L01: lesson('L01', ['c01', 'c02']) }, progress: {}, words: {}, removed: {}, stats: {}, ...initial };
  let now = berlin('2026-03-10T12:00:00+01:00');
  let id = 0;
  let fill = 0;
  const writes: (readonly WriteOp[])[] = [];
  const tracked: Promise<void>[] = [];
  const trainer = createTrainer({
    uid: 'u1',
    timeZone: 'Europe/Berlin',
    scheduler: await createScheduler({ fuzz: false }),
    now: () => now,
    newId: () => `r${++id}`,
    randomBytes: () => new Uint8Array(12).fill(++fill),
    write: (ops) => {
      writes.push(ops);
      if (reportWrite !== undefined && ops.some((op) => op.path.includes('/reports/'))) return reportWrite();
      return pending ? new Promise<void>(() => {}) : Promise.resolve();
    },
    track: (write) => {
      tracked.push(write);
    },
    data: () => data,
    update: (change) => {
      data = change(data);
    },
  });
  return {
    trainer,
    writes,
    tracked,
    data: () => data,
    setData: (next: LearnerData) => {
      data = next;
    },
    change: (edit: (current: LearnerData) => LearnerData) => {
      data = edit(data);
    },
    setNow: (t: number) => {
      now = t;
    },
  };
};

const paths = (ops: readonly WriteOp[]): string[] => ops.map((op) => op.path);
const statsWrites = (writes: (readonly WriteOp[])[]): WriteOp[] =>
  writes.flat().filter((op) => op.path.includes('/stats/') && !op.path.endsWith('/summary'));

describe('answer', () => {
  it('merges on the first answer to a lesson and updates on the second', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    trainer.answer(vocab, 'correct', false, 900);
    expect(writes[0]?.map((op) => [op.path, op.mode])).toEqual([
      ['learners/u1/progress/L01', 'merge'],
      ['learners/u1/reviewLog/2026-03-10', 'merge'],
    ]);
    expect(writes[1]?.map((op) => [op.path, op.mode])).toEqual([
      ['learners/u1/progress/L01', 'update'],
      ['learners/u1/reviewLog/2026-03-10', 'update'],
    ]);
  });

  it('returns the states and applies them to the learner data at once', async () => {
    const { trainer, data } = await setup();
    const states = trainer.answer(vocab, 'correct', false, 900);
    expect(Object.keys(states)).toEqual(['L01:c01']);
    expect(data().progress.L01?.items?.c01).toEqual(states['L01:c01']);
  });

  it('writes two states and two records for an exercise with a linked item and buffers one answer', async () => {
    const { trainer, writes } = await setup();
    const states = trainer.answer(exercise, 'correct', false, 900);
    expect(Object.keys(states)).toEqual(['L01:ex:e01', 'L01:c01']);
    const [progress, log] = writes[0] ?? [];
    expect(progress?.fields.map((field) => field.path)).toEqual([['exercises', 'e01'], ['items', 'c01'], ['updatedAt'], ['schemaVersion']]);
    expect(log?.fields.map((field) => field.path)).toEqual([['r', 'r1'], ['r', 'r2'], ['schemaVersion']]);
    trainer.end(null);
    const flush = statsWrites(writes)[0];
    expect(flush?.fields).toContainEqual({ path: ['days', '10', 'n'], value: { kind: 'increment', by: 1 } });
    expect(flush?.fields).toContainEqual({ path: ['days', '10', 'cat', 'gram', 'n'], value: { kind: 'increment', by: 1 } });
  });

  it('continues from a state already in the learner data', async () => {
    const first = await setup();
    const states = first.trainer.answer(vocab, 'correct', false, 900);
    const { trainer, writes } = await setup({ progress: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: states['L01:c01'] as never } } } });
    trainer.answer(vocab, 'correct', false, 900);
    expect(writes[0]?.[0]?.mode).toBe('update');
  });

  it('starts a second answer from the state of the first', async () => {
    const { trainer, setNow } = await setup();
    const first = trainer.answer(vocab, 'correct', false, 900)['L01:c01'];
    setNow(berlin('2026-03-12T12:00:00+01:00'));
    const second = trainer.answer(vocab, 'correct', false, 900)['L01:c01'];
    expect(second?.reps).toBe((first?.reps ?? 0) + 1);
  });

  it('returns before a write promise settles', async () => {
    const { trainer, writes } = await setup({}, true);
    trainer.answer(vocab, 'correct', false, 900);
    trainer.answer(vocab, 'wrong', false, 900);
    expect(writes).toHaveLength(2);
  });
});

describe('skip', () => {
  it('writes only a log record and counts a skip', async () => {
    const { trainer, writes, data } = await setup();
    trainer.skip(vocab, 400);
    expect(paths(writes[0] ?? [])).toEqual(['learners/u1/reviewLog/2026-03-10']);
    expect(data().progress).toEqual({});
    trainer.end(null);
    const flush = statsWrites(writes)[0];
    expect(flush?.fields).toContainEqual({ path: ['days', '10', 'skip'], value: { kind: 'increment', by: 1 } });
    expect(flush?.fields.some((field) => field.path[0] === 'activeDays')).toBe(false);
  });
});

describe('flush', () => {
  it('writes no stats before the 20th call and one flush on it', async () => {
    const { trainer, writes, data } = await setup();
    for (let i = 1; i < FLUSH_EVERY; i++) trainer.answer(vocab, 'correct', false, 900);
    expect(statsWrites(writes)).toEqual([]);
    trainer.answer(vocab, 'correct', false, 900);
    const [flush, ...rest] = statsWrites(writes);
    expect(rest).toEqual([]);
    expect(flush?.path).toBe('learners/u1/stats/2026-03');
    expect(flush?.mode).toBe('merge');
    expect(flush?.fields).toContainEqual({ path: ['days', '10', 'n'], value: { kind: 'increment', by: FLUSH_EVERY } });
    expect(data().stats['2026-03']?.days?.['10']?.n).toBe(FLUSH_EVERY);
  });

  it('counts skips toward the 20 calls and updates a known month afterwards', async () => {
    const { trainer, writes } = await setup();
    for (let i = 0; i < FLUSH_EVERY; i++) trainer.skip(vocab, 100);
    for (let i = 0; i < FLUSH_EVERY; i++) trainer.skip(vocab, 100);
    expect(statsWrites(writes).map((op) => op.mode)).toEqual(['merge', 'update']);
  });

  it('flushes across a month end into two months', async () => {
    const { trainer, writes, setNow } = await setup();
    setNow(berlin('2026-03-31T23:59:00+02:00'));
    trainer.answer(vocab, 'correct', false, 900);
    setNow(berlin('2026-04-01T00:01:00+02:00'));
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    expect(statsWrites(writes).map((op) => op.path)).toEqual(['learners/u1/stats/2026-03', 'learners/u1/stats/2026-04']);
  });

  it('writes the interval histogram of the lesson items', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    const buckets = statsWrites(writes)[0]?.fields.find((field) => field.path.join('.') === 'days.10.buckets');
    expect(buckets?.value).toEqual({ kind: 'value', value: [1, 0, 1, 0, 0, 0, 0] });
  });
});

describe('removed entries', () => {
  const removedItem = (id: string) => ({ L01: { schemaVersion: 1 as const, updatedAt: null, items: { [id]: 5 } } });

  it('the flush histogram leaves out a removed item', async () => {
    const { trainer, writes } = await setup({ removed: removedItem('c02') });
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    const buckets = statsWrites(writes)[0]?.fields.find((field) => field.path.join('.') === 'days.10.buckets');
    expect(buckets?.value).toEqual({ kind: 'value', value: [0, 0, 1, 0, 0, 0, 0] });
  });

  it('an answer to an exercise still writes the state of its removed linked item', async () => {
    const { trainer } = await setup({ lessons: { L01: lesson('L01', ['c01'], ['e01']) }, removed: removedItem('c01') });
    const states = trainer.answer(exercise, 'correct', false, 900);
    expect(Object.keys(states)).toEqual(['L01:ex:e01', 'L01:c01']);
  });
});

describe('remove and restore', () => {
  const marked = berlin('2026-03-10T12:00:00+01:00');
  const updatedAt = { path: ['updatedAt'], value: { kind: 'serverTime' } };

  it('remove merges the mark, applies it at once and writes no log or stats', async () => {
    const { trainer, writes, data } = await setup();
    expect(trainer.remove('L01:c01')).toEqual({ 'L01:c01': marked });
    expect(writes).toEqual([
      [
        {
          path: 'learners/u1/removed/L01',
          mode: 'merge',
          fields: [
            { path: ['items', 'c01'], value: { kind: 'value', value: marked } },
            updatedAt,
            { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
          ],
        },
      ],
    ]);
    expect(removedKeysOf(data())).toEqual(new Set(['L01:c01']));
    trainer.end(null);
    expect(writes.flat().some((op) => op.path.includes('/reviewLog/') || (op.path.includes('/stats/') && !op.path.endsWith('/summary')))).toBe(false);
  });

  it('restore after a remove updates the known document with a delete field', async () => {
    const { trainer, writes, data } = await setup();
    trainer.remove('L01:c01');
    expect(trainer.restore('L01:c01')).toEqual({ 'L01:c01': null });
    expect(writes[1]).toEqual([
      { path: 'learners/u1/removed/L01', mode: 'update', fields: [{ path: ['items', 'c01'], value: { kind: 'delete' } }, updatedAt] },
    ]);
    expect(removedKeysOf(data())).toEqual(new Set());
  });

  it('remove does not advance the flush count', async () => {
    const { trainer, writes } = await setup();
    for (let i = 1; i < FLUSH_EVERY; i++) trainer.answer(vocab, 'correct', false, 900);
    trainer.remove('L01:c02');
    expect(statsWrites(writes)).toEqual([]);
  });

  it('hide after a remove writes a summary without the removed entry', async () => {
    const { trainer, writes } = await setup({
      progress: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: hardState(berlin('2026-03-09T12:00:00+01:00')) } } },
    });
    trainer.start();
    expect(writes[0]?.[0]?.fields).toContainEqual({ path: ['due'], value: { kind: 'value', value: 1 } });
    trainer.remove('L01:c01');
    trainer.hide();
    const summary = writes[2]?.[0];
    expect(summary?.path).toBe('learners/u1/stats/summary');
    expect(summary?.fields).toContainEqual({ path: ['due'], value: { kind: 'value', value: 0 } });
    expect(summary?.fields).toContainEqual({ path: ['hard'], value: { kind: 'value', value: 0 } });
  });

  it('knows the removal documents of the initial learner data', async () => {
    const { trainer, writes } = await setup({ removed: { L01: { schemaVersion: 1, updatedAt: null } } });
    trainer.remove('L01:c01');
    expect(writes[0]?.[0]?.mode).toBe('update');
  });

  it('remove passes its write to track', async () => {
    const { trainer, tracked } = await setup();
    trainer.remove('L01:c01');
    expect(tracked).toHaveLength(1);
  });
});

const incrementOf = (op: WriteOp | undefined, path: string): number | undefined => {
  const field = op?.fields.find((each) => each.path.join('.') === path);
  return field?.value.kind === 'increment' ? field.value.by : undefined;
};

describe('telemetry', () => {
  it('counts an answer by card type and outcome', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.answers.vocab.correct')).toBe(1);
  });

  it('counts a skip as an answer outcome', async () => {
    const { trainer, writes } = await setup();
    trainer.skip(vocab, 400);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.answers.vocab.skip')).toBe(1);
  });

  it('sums hints and does not advance the flush count', async () => {
    const { trainer, writes } = await setup();
    for (let i = 0; i < FLUSH_EVERY; i++) trainer.hint(vocab);
    expect(statsWrites(writes)).toEqual([]);
    for (let i = 1; i < FLUSH_EVERY; i++) trainer.answer(vocab, 'correct', true, 900);
    expect(statsWrites(writes)).toEqual([]);
    trainer.answer(vocab, 'correct', true, 900);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.hints.l1')).toBe(FLUSH_EVERY);
  });

  it('writes three hints with the next answer', async () => {
    const { trainer, writes } = await setup();
    trainer.hint(vocab);
    trainer.hint(vocab);
    trainer.hint(vocab);
    trainer.answer(vocab, 'correct', true, 900);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.hints.l1')).toBe(3);
  });

  it('writes two level 2 hints with the next answer and no level 1 hint', async () => {
    const { trainer, writes } = await setup();
    trainer.describe();
    trainer.describe();
    trainer.answer(vocab, 'correct', true, 900);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.hints.l2')).toBe(2);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.hints.l1')).toBeUndefined();
  });

  it('counts an ask on the day of the answer and does not advance the flush count', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'wrong', false, 900);
    for (let i = 0; i < FLUSH_EVERY; i++) trainer.ask();
    expect(statsWrites(writes)).toEqual([]);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.ask')).toBe(FLUSH_EVERY);
  });

  it('keeps an ask with no stored day and no answer in the buffer until the next answer', async () => {
    const { trainer, writes, data } = await setup();
    trainer.ask();
    trainer.hide();
    expect(statsWrites(writes)).toEqual([]);
    expect(data().stats).toEqual({});
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.ask')).toBe(1);
  });

  it('drops a hint on a day with no stored day and no answer', async () => {
    const { trainer, writes, data } = await setup();
    trainer.hint(vocab);
    trainer.hide();
    trainer.end(null);
    expect(statsWrites(writes)).toEqual([]);
    expect(data().stats).toEqual({});
  });

  it('sends a hint flushed before the first answer with that answer', async () => {
    const { trainer, writes } = await setup();
    trainer.hint(vocab);
    trainer.hide();
    expect(statsWrites(writes)).toEqual([]);
    trainer.answer(vocab, 'correct', true, 900);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.hints.l1')).toBe(1);
  });

  it('files the session under the day of the last answer after midnight', async () => {
    const { trainer, writes, setNow } = await setup();
    setNow(berlin('2026-03-10T23:58:00+01:00'));
    trainer.answer(vocab, 'correct', false, 900);
    setNow(berlin('2026-03-11T00:02:00+01:00'));
    trainer.end('quick');
    const flushes = statsWrites(writes);
    expect(flushes).toHaveLength(1);
    expect(incrementOf(flushes[0], 'days.10.telemetry.sessions.quick')).toBe(1);
    expect(flushes.some((op) => op.fields.some((field) => field.path.join('.').startsWith('days.11.')))).toBe(false);
  });

  it('keeps a hint on a day that already exists', async () => {
    const { trainer, writes, data } = await setup({ stats: { '2026-03': { schemaVersion: 1, days: { '10': { n: 2 } } } } });
    trainer.hint(vocab);
    trainer.end(null);
    const flush = statsWrites(writes)[0];
    expect(flush?.fields.map((field) => field.path.join('.'))).toEqual(['days.10.telemetry.hints.l1']);
    expect(data().stats['2026-03']?.days?.['10']).toEqual({ n: 2, telemetry: { hints: { l1: 1 } } });
  });

  it('writes the session with no buckets when the answers were flushed before', async () => {
    const { trainer, writes } = await setup();
    for (let i = 0; i < FLUSH_EVERY; i++) trainer.answer(vocab, 'correct', false, 900);
    trainer.end('quick');
    const flush = statsWrites(writes)[1];
    expect(flush?.fields.map((field) => field.path.join('.'))).toEqual(['days.10.telemetry.sessions.quick']);
  });

  it('writes no session field for a null mode', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    expect(statsWrites(writes)[0]?.fields.some((field) => field.path.includes('sessions'))).toBe(false);
  });

  it('drops a session on a day with no stored day and no answer', async () => {
    const { trainer, writes } = await setup();
    trainer.end('quick');
    expect(statsWrites(writes)).toEqual([]);
  });
});

describe('hide, end and start', () => {
  it('hide with nothing new writes nothing', async () => {
    const { trainer, writes } = await setup();
    trainer.hide();
    expect(writes).toEqual([]);
  });

  it('hide after an answer writes a flush and a summary, and a second hide writes nothing', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    trainer.hide();
    expect(writes).toHaveLength(2);
    expect(paths(writes[1] ?? [])).toEqual(['learners/u1/stats/2026-03', 'learners/u1/stats/summary']);
    trainer.hide();
    expect(writes).toHaveLength(2);
  });

  it('end writes the summary with a never practised item not due', async () => {
    const { trainer, writes } = await setup();
    trainer.end(null);
    expect(writes).toHaveLength(1);
    const summary = writes[0]?.[0];
    expect(summary?.path).toBe('learners/u1/stats/summary');
    expect(summary?.mode).toBe('set');
    expect(summary?.fields).toContainEqual({ path: ['due'], value: { kind: 'value', value: 0 } });
  });

  it('end writes a summary that counts a hard exercise of a live lesson and leaves out a removed lesson', async () => {
    const { trainer, writes } = await setup({
      lessons: { L01: lesson('L01', ['c01'], ['e01']) },
      progress: {
        L01: { schemaVersion: 1, updatedAt: null, exercises: { e01: hardState(berlin('2026-03-20T12:00:00+01:00')) } },
        L05: { schemaVersion: 1, updatedAt: null, items: { v1: hardState(berlin('2026-03-09T12:00:00+01:00')) } },
      },
    });
    trainer.end(null);
    const fields = writes[0]?.[0]?.fields;
    expect(fields).toContainEqual({ path: ['hard'], value: { kind: 'value', value: 1 } });
    expect(fields).toContainEqual({ path: ['due'], value: { kind: 'value', value: 0 } });
  });

  it('end writes a summary that leaves out a removed due entry', async () => {
    const { trainer, writes } = await setup({
      progress: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: hardState(berlin('2026-03-09T12:00:00+01:00')) } } },
      removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: 5 } } },
    });
    trainer.end(null);
    const fields = writes[0]?.[0]?.fields;
    expect(fields).toContainEqual({ path: ['due'], value: { kind: 'value', value: 0 } });
    expect(fields).toContainEqual({ path: ['hard'], value: { kind: 'value', value: 0 } });
  });

  it('start writes the summary and makes a following hide silent', async () => {
    const { trainer, writes } = await setup();
    trainer.start();
    trainer.hide();
    expect(writes.map(paths)).toEqual([['learners/u1/stats/summary']]);
  });

  it('start flushes buffered answers before it writes the summary', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    trainer.start();
    const started = writes[1] ?? [];
    expect(paths(started)).toEqual(['learners/u1/stats/2026-03', 'learners/u1/stats/summary']);
    expect(started[1]?.fields).toContainEqual({ path: ['lastDay'], value: { kind: 'value', value: '2026-03-10' } });
    expect(started[1]?.fields).toContainEqual({ path: ['streak'], value: { kind: 'value', value: 1 } });
    trainer.hide();
    expect(writes).toHaveLength(2);
  });

  it('knows the documents of the initial learner data', async () => {
    const { trainer, writes } = await setup({
      progress: { L01: { schemaVersion: 1, updatedAt: null } },
      stats: { '2026-03': { schemaVersion: 1 } },
    });
    trainer.answer(vocab, 'correct', false, 900);
    trainer.end(null);
    expect(writes[0]?.[0]?.mode).toBe('update');
    expect(statsWrites(writes)[0]?.mode).toBe('update');
  });
});

describe('own words', () => {
  const december = Date.parse('2026-11-30T23:30:00Z');
  const fields = { native: 'kot', en: 'cat', example: '', note: '', accept: [] };
  const stored = { ...fields, at: 100 };
  const novemberPage = (words: Record<string, typeof stored>) => ({ '2026-11': { schemaVersion: 1 as const, updatedAt: null, words } });
  const updatedAt = { path: ['updatedAt'], value: { kind: 'serverTime' } };
  const ownCard = card('own:w1');

  it('saveWord with no id adds a word to the page of the Berlin month and merges that page', async () => {
    const { trainer, writes, tracked, data, setNow } = await setup();
    setNow(december);
    const id = trainer.saveWord(null, fields);
    expect(id).toHaveLength(12);
    expect(data().words['2026-12']?.words?.[id]).toEqual({ ...fields, at: december });
    expect(writes).toEqual([
      [
        {
          path: wordPagePath('u1', '2026-12'),
          mode: 'merge',
          fields: [
            { path: ['words', id], value: { kind: 'value', value: { ...fields, at: december } } },
            updatedAt,
            { path: ['schemaVersion'], value: { kind: 'value', value: 1 } },
          ],
        },
      ],
    ]);
    expect(tracked).toHaveLength(1);
  });

  it('a second new word on the same new page updates it', async () => {
    const { trainer, writes, setNow } = await setup();
    setNow(december);
    const first = trainer.saveWord(null, fields);
    const second = trainer.saveWord(null, fields);
    expect(second).not.toBe(first);
    expect(writes[1]?.map((op) => [op.path, op.mode])).toEqual([[wordPagePath('u1', '2026-12'), 'update']]);
  });

  it('saveWord with an id keeps the page and the time of the word', async () => {
    const { trainer, writes, data, setNow } = await setup({ words: novemberPage({ w1: stored }) });
    setNow(december);
    expect(trainer.saveWord('w1', { ...fields, en: 'tomcat' })).toBe('w1');
    expect(data().words['2026-11']?.words?.w1).toEqual({ ...stored, en: 'tomcat' });
    expect(data().words['2026-12']).toBeUndefined();
    expect(writes).toEqual([
      [
        {
          path: wordPagePath('u1', '2026-11'),
          mode: 'update',
          fields: [{ path: ['words', 'w1'], value: { kind: 'value', value: { ...stored, en: 'tomcat' } } }, updatedAt],
        },
      ],
    ]);
  });

  it('deleteWord removes the word locally and writes the delete op', async () => {
    const { trainer, writes, tracked, data } = await setup({ words: novemberPage({ w1: stored }) });
    trainer.deleteWord('w1');
    expect(data().words['2026-11']?.words).toEqual({});
    expect(writes).toEqual([
      [
        {
          path: wordPagePath('u1', '2026-11'),
          mode: 'update',
          fields: [
            { path: ['words', 'w1'], value: { kind: 'delete' } },
            { path: ['items', 'w1'], value: { kind: 'delete' } },
            { path: ['explanations', 'w1'], value: { kind: 'delete' } },
            updatedAt,
          ],
        },
      ],
    ]);
    expect(tracked).toHaveLength(1);
  });

  it('deleteWord also deletes the orphan states of the cached page', async () => {
    const words = novemberPage({ w1: stored });
    const { trainer, writes } = await setup({ words: { '2026-11': { ...words['2026-11'], items: { x: hardState(1) } } } });
    trainer.deleteWord('w1');
    expect(writes[0]?.[0]?.fields).toContainEqual({ path: ['items', 'x'], value: { kind: 'delete' } });
    expect(writes[0]?.[0]?.fields).toContainEqual({ path: ['explanations', 'x'], value: { kind: 'delete' } });
  });

  it('deleteWord of an unknown id does nothing', async () => {
    const initial = { words: novemberPage({ w1: stored }) };
    const { trainer, writes, data } = await setup(initial);
    trainer.deleteWord('w2');
    expect(writes).toEqual([]);
    expect(data().words).toEqual(initial.words);
  });

  it('hide after saveWord writes a summary', async () => {
    const { trainer, writes } = await setup();
    trainer.start();
    trainer.saveWord(null, fields);
    trainer.hide();
    expect(paths(writes[2] ?? [])).toEqual(['learners/u1/stats/summary']);
  });

  it('hide after deleteWord writes a summary', async () => {
    const { trainer, writes } = await setup({ words: novemberPage({ w1: stored }) });
    trainer.start();
    trainer.deleteWord('w1');
    trainer.hide();
    expect(paths(writes[2] ?? [])).toEqual(['learners/u1/stats/summary']);
  });

  it('an answer on an own card writes its state to the page of the word', async () => {
    const { trainer, writes, data } = await setup({ words: novemberPage({ w1: stored }) });
    const states = trainer.answer(ownCard, 'correct', false, 900);
    expect(data().words['2026-11']?.items?.w1).toEqual(states['own:w1']);
    expect(writes[0]?.map((op) => [op.path, op.mode])).toEqual([
      [wordPagePath('u1', '2026-11'), 'update'],
      ['learners/u1/reviewLog/2026-03-10', 'merge'],
    ]);
  });

  it('an answer on an own card adds its page to the known pages', async () => {
    const { trainer, writes, data, setData } = await setup();
    setData({ ...data(), words: novemberPage({ w1: stored }) });
    trainer.answer(ownCard, 'correct', false, 900);
    trainer.answer(ownCard, 'correct', false, 900);
    expect([writes[0]?.[0]?.mode, writes[1]?.[0]?.mode]).toEqual(['merge', 'update']);
  });

  it('end of an own session counts it', async () => {
    const { trainer, writes } = await setup({ words: novemberPage({ w1: stored }) });
    trainer.answer(ownCard, 'correct', false, 900);
    trainer.end('own');
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.sessions.own')).toBe(1);
  });
});

describe('setHard', () => {
  const now = berlin('2026-03-10T12:00:00+01:00');
  const reviewed = { ...hardState(berlin('2026-03-20T12:00:00+01:00')), hard: null };
  const progress = (c01: EntryState) => ({ L01: { schemaVersion: 1 as const, updatedAt: null, items: { c01 } } });
  const fieldOf = (op: WriteOp | undefined) => op?.fields[0];

  it('on marks a reviewed state hard by hand, applies it and keeps the other fields', async () => {
    const { trainer, writes, data } = await setup({ progress: progress(reviewed) });
    const marked = { ...reviewed, hard: { state: 'hard' as const, at: now, auto: false } };
    expect(trainer.setHard('L01:c01', true)).toEqual({ 'L01:c01': marked });
    expect(data().progress.L01?.items?.c01).toEqual(marked);
    expect(writes).toEqual([
      [
        {
          path: 'learners/u1/progress/L01',
          mode: 'update',
          fields: [
            { path: ['items', 'c01', 'hard'], value: { kind: 'value', value: marked.hard } },
            { path: ['updatedAt'], value: { kind: 'serverTime' } },
          ],
        },
      ],
    ]);
  });

  it('off turns an automatic hard flag off by hand', async () => {
    const { trainer, writes } = await setup({ progress: progress(hardState(1)) });
    expect(trainer.setHard('L01:c01', false)).toEqual({ 'L01:c01': { ...hardState(1), hard: { state: 'off', at: now, auto: false } } });
    expect(fieldOf(writes[0]?.[0])).toEqual({
      path: ['items', 'c01', 'hard'],
      value: { kind: 'value', value: { state: 'off', at: now, auto: false } },
    });
  });

  it('writes nothing for a key without a state or a never reviewed state', async () => {
    const { trainer, writes, data } = await setup({ progress: progress({ ...reviewed, lastReviewAt: null }) });
    const before = data();
    trainer.start();
    expect(trainer.setHard('L01:c02', true)).toEqual({});
    expect(trainer.setHard('L01:c01', true)).toEqual({});
    trainer.hide();
    expect(writes.map(paths)).toEqual([['learners/u1/stats/summary']]);
    expect(data().progress).toEqual(before.progress);
  });

  it('merges on a new document and updates on the next toggle', async () => {
    const { trainer, writes, data, setData } = await setup();
    setData({ ...data(), progress: progress(reviewed) });
    trainer.setHard('L01:c01', true);
    trainer.setHard('L01:c01', false);
    expect(writes.map((ops) => ops[0]?.mode)).toEqual(['merge', 'update']);
  });

  it('writes the flag of an own word to its page and adds the page to the known pages', async () => {
    const { trainer, writes, data, setData } = await setup();
    const words = {
      '2026-11': {
        schemaVersion: 1 as const,
        updatedAt: null,
        words: { w1: { native: 'kot', en: 'cat', example: '', note: '', accept: [], at: 100 } },
        items: { w1: reviewed },
      },
    };
    setData({ ...data(), words });
    trainer.setHard('own:w1', true);
    trainer.setHard('own:w1', false);
    expect(writes.map((ops) => [ops[0]?.path, ops[0]?.mode])).toEqual([
      [wordPagePath('u1', '2026-11'), 'merge'],
      [wordPagePath('u1', '2026-11'), 'update'],
    ]);
    expect(writes[1]?.[0]?.fields).toEqual([
      { path: ['items', 'w1'], value: { kind: 'value', value: { ...reviewed, hard: { state: 'off', at: now, auto: false } } } },
      { path: ['updatedAt'], value: { kind: 'serverTime' } },
    ]);
    expect(data().words['2026-11']?.items?.w1?.hard).toEqual({ state: 'off', at: now, auto: false });
  });

  it('the next hide writes a summary with the hard count', async () => {
    const { trainer, writes } = await setup({ progress: progress(reviewed) });
    trainer.start();
    trainer.setHard('L01:c01', true);
    trainer.hide();
    const summary = writes[2]?.[0];
    expect(summary?.path).toBe('learners/u1/stats/summary');
    expect(summary?.fields).toContainEqual({ path: ['hard'], value: { kind: 'value', value: 1 } });
  });

  it('passes its write to track', async () => {
    const { trainer, tracked } = await setup({ progress: progress(reviewed) });
    trainer.setHard('L01:c01', true);
    expect(tracked).toHaveLength(1);
  });
});

describe('track', () => {
  it('answer passes its write to track', async () => {
    const { trainer, tracked } = await setup();
    trainer.answer(vocab, 'correct', false, 900);
    expect(tracked).toHaveLength(1);
  });

  it('skip passes its write to track', async () => {
    const { trainer, tracked } = await setup();
    trainer.skip(vocab, 900);
    expect(tracked).toHaveLength(1);
  });

  it('the flush is not tracked', async () => {
    const { trainer, tracked } = await setup();
    trainer.end(null);
    trainer.hide();
    trainer.start();
    expect(tracked).toHaveLength(0);
  });
});

describe('override', () => {
  const practised = (): Partial<LearnerData> => ({
    lessons: { L01: lesson('L01', ['c01', 'c02'], ['e01']) },
    progress: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: { ...hardState(berlin('2026-03-04T12:00:00+01:00')), hard: null } } } },
  });

  it('recomputes the answered entries from their states before the answer with the outcome alt', async () => {
    const { trainer, writes, data } = await setup(practised());
    trainer.answer(exercise, 'wrong', false, 900);
    const states = trainer.override(exercise);
    const alt = await setup(practised());
    expect(states).toEqual(alt.trainer.answer(exercise, 'alt', false, 900));
    expect(data().progress.L01?.exercises?.e01).toEqual(states['L01:ex:e01']);
    expect(data().progress.L01?.items?.c01).toEqual(states['L01:c01']);
    expect(writes[1]?.[0]?.fields.map((field) => field.value)).toEqual([
      { kind: 'value', value: states['L01:ex:e01'] },
      { kind: 'value', value: states['L01:c01'] },
      { kind: 'serverTime' },
    ]);
  });

  it('writes records whose fix names the answered review', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(exercise, 'wrong', false, 700);
    trainer.override(exercise);
    const log = writes[1]?.[1];
    expect(log?.path).toBe('learners/u1/reviewLog/2026-03-10');
    expect(log?.mode).toBe('update');
    expect(log?.fields).toEqual([
      { path: ['r', 'r3'], value: { kind: 'value', value: expect.objectContaining({ k: 'L01:ex:e01', o: 'alt', ms: 700, fix: 'r1' }) } },
      { path: ['r', 'r4'], value: { kind: 'value', value: expect.objectContaining({ k: 'L01:c01', o: 'alt', ms: 700, fix: 'r2' }) } },
    ]);
  });

  it('keeps the hard flag set after the wrong answer', async () => {
    const { trainer, change } = await setup();
    trainer.answer(vocab, 'wrong', false, 900);
    const flag = { state: 'hard' as const, at: berlin('2026-03-10T12:00:30+01:00'), auto: false };
    change((data) => ({
      ...data,
      progress: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: { ...(data.progress.L01?.items?.c01 as EntryState), hard: flag } } } },
    }));
    expect(trainer.override(vocab)['L01:c01']?.hard).toEqual(flag);
  });

  it('turns the wrong answer of the day into a right one and keeps the answer telemetry', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'wrong', false, 900);
    trainer.override(vocab);
    trainer.end(null);
    const flush = statsWrites(writes)[0];
    expect(incrementOf(flush, 'days.10.n')).toBe(1);
    expect(incrementOf(flush, 'days.10.ok')).toBe(1);
    expect(incrementOf(flush, 'days.10.wrong')).toBe(0);
    expect(incrementOf(flush, 'days.10.cat.vocab.ok')).toBe(1);
    expect(incrementOf(flush, 'days.10.telemetry.answers.vocab.wrong')).toBe(1);
    expect(incrementOf(flush, 'days.10.telemetry.answers.vocab.alt')).toBeUndefined();
  });

  it('corrects an answer day that was already flushed', async () => {
    const { trainer, writes } = await setup();
    trainer.answer(vocab, 'wrong', false, 900);
    trainer.hide();
    trainer.override(vocab);
    trainer.end(null);
    const flush = statsWrites(writes)[1];
    expect(flush?.mode).toBe('update');
    expect(incrementOf(flush, 'days.10.ok')).toBe(1);
    expect(incrementOf(flush, 'days.10.wrong')).toBe(-1);
    expect(incrementOf(flush, 'days.10.n')).toBe(0);
    expect(incrementOf(flush, 'days.10.cat.vocab.ok')).toBe(1);
  });

  it('files the correction under the answer day after midnight', async () => {
    const { trainer, writes, setNow } = await setup();
    setNow(berlin('2026-03-10T23:59:00+01:00'));
    trainer.answer(vocab, 'wrong', false, 900);
    setNow(berlin('2026-03-11T00:01:00+01:00'));
    trainer.override(vocab);
    trainer.end(null);
    expect(writes[1]?.[1]?.path).toBe('learners/u1/reviewLog/2026-03-10');
    const flushes = statsWrites(writes);
    expect(flushes).toHaveLength(1);
    expect(incrementOf(flushes[0], 'days.10.ok')).toBe(1);
    expect(flushes[0]?.fields.some((field) => field.path[1] === '11')).toBe(false);
  });

  it('passes its write to track and makes the next hide write a summary', async () => {
    const { trainer, writes, tracked } = await setup();
    trainer.answer(vocab, 'wrong', false, 900);
    trainer.hide();
    trainer.override(vocab);
    expect(tracked).toHaveLength(2);
    trainer.hide();
    expect(paths(writes.at(-1) ?? [])).toEqual(['learners/u1/stats/2026-03', 'learners/u1/stats/summary']);
  });

  const noOverride = async (act: (trainer: Awaited<ReturnType<typeof setup>>['trainer']) => void, card = vocab) => {
    const { trainer, writes } = await setup();
    act(trainer);
    const before = writes.length;
    expect(trainer.override(card)).toEqual({});
    expect(writes).toHaveLength(before);
    trainer.end(null);
    const control = await setup();
    act(control.trainer);
    control.trainer.end(null);
    expect(writes).toEqual(control.writes);
  };

  it('writes nothing without an answer', async () => {
    await noOverride(() => undefined);
  });

  it('writes nothing a second time', async () => {
    await noOverride((trainer) => {
      trainer.answer(vocab, 'wrong', false, 900);
      trainer.override(vocab);
    });
  });

  it('writes nothing after a hinted wrong answer', async () => {
    await noOverride((trainer) => trainer.answer(vocab, 'wrong', true, 900));
  });

  it('writes nothing after a typo, an alt or a correct answer', async () => {
    for (const outcome of ['typo', 'alt', 'correct'] as const) await noOverride((trainer) => trainer.answer(vocab, outcome, false, 900));
  });

  it('writes nothing for another card', async () => {
    await noOverride((trainer) => trainer.answer(vocab, 'wrong', false, 900), card('L01:c02'));
  });

  it('writes nothing after a skip that follows the wrong answer', async () => {
    await noOverride((trainer) => {
      trainer.answer(vocab, 'wrong', false, 900);
      trainer.skip(vocab, 400);
    });
  });

  it('writes nothing after the session ends', async () => {
    await noOverride((trainer) => {
      trainer.answer(vocab, 'wrong', false, 900);
      trainer.end(null);
    });
  });

  it('writes nothing after the card is removed', async () => {
    await noOverride((trainer) => {
      trainer.answer(vocab, 'wrong', false, 900);
      trainer.remove(vocab.key);
    });
  });
});

describe('report', () => {
  const fields: ReportFields = {
    key: 'L01:c01',
    lessonId: 'L01',
    kind: 'item',
    targetId: 'c01',
    reason: 'accept',
    comment: '',
    userAnswer: 'went',
    verdict: 'wrong',
    snapshot: null,
  };
  const counters = { openReports: 1, reportSeq: 3 };

  it('writes the counter update and the report in one call', async () => {
    const { trainer, writes } = await setup();
    await trainer.report(fields, counters);
    expect(writes).toHaveLength(1);
    expect(paths(writes[0] ?? [])).toEqual(['learners/u1', 'learners/u1/reports/r4']);
  });

  it('tracks the write and returns it', async () => {
    const { trainer, tracked } = await setup({}, true);
    const returned = trainer.report(fields, counters);
    expect(tracked).toEqual([returned]);
  });

  it('rejects when the write rejects', async () => {
    const { trainer } = await setup({}, false, () => Promise.reject(new Error('rules')));
    await expect(trainer.report(fields, counters)).rejects.toThrow('rules');
  });

  it('counts no report for a rejected write before the next flush', async () => {
    const { trainer, writes, data } = await setup({ stats: { '2026-03': { schemaVersion: 1, days: { '10': { n: 2 } } } } }, false, () =>
      Promise.reject(new Error('rules')),
    );
    trainer.hint(vocab);
    await expect(trainer.report(fields, counters)).rejects.toThrow('rules');
    trainer.end(null);
    expect(statsWrites(writes)[0]?.fields.map((field) => field.path.join('.'))).toEqual(['days.10.telemetry.hints.l1']);
    expect(data().stats['2026-03']?.days?.['10']).toEqual({ n: 2, telemetry: { hints: { l1: 1 } } });
  });

  it('takes back a flushed report when its write rejects later', async () => {
    let fail: (error: Error) => void = () => undefined;
    const write = new Promise<void>((_, reject) => {
      fail = reject;
    });
    const { trainer, writes, data } = await setup({ stats: { '2026-03': { schemaVersion: 1, days: { '10': { n: 2 } } } } }, false, () => write);
    const sent = trainer.report(fields, counters);
    trainer.end(null);
    fail(new Error('rules'));
    await expect(sent).rejects.toThrow('rules');
    trainer.end(null);
    const flushes = statsWrites(writes);
    expect(flushes).toHaveLength(2);
    expect(incrementOf(flushes[0], 'days.10.telemetry.reports')).toBe(1);
    expect(flushes[1]?.fields.map((field) => field.path.join('.'))).toEqual(['days.10.telemetry.reports']);
    expect(incrementOf(flushes[1], 'days.10.telemetry.reports')).toBe(-1);
    expect(data().stats['2026-03']?.days?.['10']).toEqual({ n: 2, telemetry: { reports: 0 } });
  });

  it('adds one report to the day of the next flush into a day that exists', async () => {
    const { trainer, writes, data } = await setup({ stats: { '2026-03': { schemaVersion: 1, days: { '10': { n: 2 } } } } });
    await trainer.report(fields, counters);
    trainer.end(null);
    expect(incrementOf(statsWrites(writes)[0], 'days.10.telemetry.reports')).toBe(1);
    expect(data().stats['2026-03']?.days?.['10']).toEqual({ n: 2, telemetry: { reports: 1 } });
  });

  it('writes no stats for a day with no stored day', async () => {
    const { trainer, writes } = await setup();
    await trainer.report(fields, counters);
    trainer.end(null);
    expect(statsWrites(writes)).toEqual([]);
  });
});
