import { readFileSync } from 'node:fs';
import { createScheduler } from '@repentitor/core/srs/scheduler';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { progressSchema } from '@repentitor/core/store/progress';
import { reviewLogDaySchema } from '@repentitor/core/store/review-log';
import { statsMonthSchema } from '@repentitor/core/store/stats';
import { describe, expect, test } from 'vitest';
import { mapExport } from './map.ts';

type Entry = Record<string, unknown>;
type LegacyLesson = Entry & { items: Entry[]; grammar: Entry[]; exercises: Entry[] };
type Export = Entry & {
  lessons: LegacyLesson[];
  srs: Record<string, Entry & { history: Entry[] }>;
  hard: Record<string, Entry | null>;
  days: Record<string, Entry>;
};

const UID = 'learner-1';
const BERLIN = 'Europe/Berlin';
const SERVER_TIME = 'server-time';
const LEARNER = `learners/${UID}`;
const SENTINEL = 'SENTINEL42';

const fixture = (): Export => JSON.parse(readFileSync(new URL('../../seed/legacy-export.json', import.meta.url), 'utf8')) as Export;

const scheduler = await createScheduler();

const map = (data: unknown = fixture()) => mapExport({ uid: UID, data, timeZone: BERLIN, scheduler, serverTime: SERVER_TIME });

const docOf = (data: unknown, path: string) => map(data).docs.find((doc) => doc.path === `${LEARNER}/${path}`)?.data;

const at = <T>(list: readonly T[], index: number): T => {
  const value = list[index];
  if (value === undefined) throw new Error(`missing index ${index}`);
  return value;
};

const withExport = (patch: (data: Export) => void): Export => {
  const data = fixture();
  patch(data);
  return data;
};

describe('mapExport', () => {
  test('maps the fixture without failures', () => {
    expect(map().report.failures).toEqual({});
  });

  test('accepts an export by schemaVersion and shape, whatever its format id', () => {
    const data = withExport((each) => {
      each.format = 'another-format';
    });
    expect(map(data).report.failures).toEqual({});
    expect(map(data).docs).toEqual(map().docs);
  });

  test('rejects an export whose schemaVersion is not 1 and maps nothing', () => {
    const data = withExport((each) => {
      each.schemaVersion = 2;
    });
    expect(map(data)).toEqual({
      docs: [],
      report: {
        counts: { lessons: 0, progress: 0, reviewLog: 0, stats: 0 },
        dropped: { entries: 0, hardFlags: 0 },
        own: { entries: 0, hardFlags: 0 },
        failures: { 'export: schemaVersion must be 1': 1 },
      },
    });
  });

  test('rejects an export without the lessons, srs, hard and days shape', () => {
    expect(map({ schemaVersion: 1, lessons: {}, srs: [], hard: null }).report.failures).toEqual({
      'export: lessons must be an array': 1,
      'export: srs must be a map': 1,
      'export: hard must be a map': 1,
      'export: days must be a map': 1,
    });
  });

  test('renames pl to native in items and translate exercises', () => {
    const lesson = docOf(fixture(), 'lessons/L01');
    expect(lesson).toMatchObject({
      items: [
        { id: 'L01-v01', native: 'NATIVE: to wake up' },
        { id: 'L01-c01', native: 'NATIVE: She works in an office.' },
      ],
      exercises: [{ id: 'L01-e01' }, { id: 'L01-e02', native: 'NATIVE: I wake up early.' }],
    });
    expect(JSON.stringify(lesson)).not.toContain('"pl"');
  });

  test('maps an item or grammar source outside the lesson schema to tutor', () => {
    expect(docOf(fixture(), 'lessons/L01')).toMatchObject({
      items: [{ source: 'tutor' }, { source: 'tutor' }],
      grammar: [{ source: 'tutor' }],
    });
    expect(docOf(fixture(), 'lessons/H01')).toMatchObject({ items: [{ source: 'homework' }] });
  });

  test('maps a missing source to tutor, as legacy reads it', () => {
    const data = withExport((each) => {
      delete at(at(each.lessons, 1).items, 0).source;
    });
    expect(docOf(data, 'lessons/H01')).toMatchObject({ items: [{ source: 'tutor' }] });
  });

  test('gives an item without alt an empty alt list, as legacy reads it', () => {
    const data = withExport((each) => {
      delete at(at(each.lessons, 0).items, 1).alt;
      delete at(at(each.lessons, 0).items, 0).alt;
    });
    expect(map(data).report.failures).toEqual({});
    expect(docOf(data, 'lessons/L01')).toMatchObject({
      items: [
        { id: 'L01-v01', alt: [] },
        { id: 'L01-c01', alt: [] },
      ],
    });
  });

  test('drops an empty accept list of a choice exercise, as legacy checks only the answer', () => {
    const data = withExport((each) => {
      at(at(each.lessons, 1).exercises, 0).accept = [];
    });
    expect(map(data).report.failures).toEqual({});
    const lesson = lessonDocSchema.parse(docOf(data, 'lessons/H01'));
    expect(at(lesson.exercises, 0)).toMatchObject({ id: 'H01-e01', type: 'choice' });
    expect(at(lesson.exercises, 0)).not.toHaveProperty('accept');
  });

  test('drops an empty context of an item, as legacy reads it', () => {
    const data = withExport((each) => {
      at(at(each.lessons, 0).items, 0).context = '';
      at(at(each.lessons, 0).items, 1).context = '';
    });
    expect(map(data).report.failures).toEqual({});
    const lesson = lessonDocSchema.parse(docOf(data, 'lessons/L01'));
    expect(at(lesson.items, 0)).not.toHaveProperty('context');
    expect(at(lesson.items, 1)).not.toHaveProperty('context');
    expect(docOf(data, 'lessons/H01')).toMatchObject({ items: [{ context: 'My luggage is heavy.' }] });
  });

  test('reports a lesson outside the lesson schema as a failure kind', () => {
    const data = withExport((each) => {
      at(at(each.lessons, 0).items, 1).extra = SENTINEL;
      at(each.lessons, 1).order = 0;
    });
    expect(map(data).report.failures).toEqual({ 'lesson: items.* unrecognized_keys': 1, 'lesson: order must be above 0': 1 });
  });

  test('reports a repeated lesson id', () => {
    const data = withExport((each) => {
      each.lessons.push(at(each.lessons, 0));
    });
    expect(map(data).report.failures).toEqual({ 'lesson: repeated id': 1 });
  });

  test('gives a lesson the server time as updatedAt and no promptVersion', () => {
    const lesson = docOf(fixture(), 'lessons/H01');
    expect(lesson).toMatchObject({ schemaVersion: 1, id: 'H01', updatedAt: SERVER_TIME });
    expect(lesson).not.toHaveProperty('promptVersion');
    expect(lesson).not.toHaveProperty('explanations');
  });

  test('writes one progress document per lesson with the mapped entries', () => {
    expect(docOf(fixture(), 'progress/H01')).toEqual({
      schemaVersion: 1,
      updatedAt: SERVER_TIME,
      items: { 'H01-v01': expect.objectContaining({ state: 2, stability: 3, dueAt: 1794128460000, lastReviewAt: 1793872860000, hard: null }) },
      exercises: { 'H01-e01': expect.objectContaining({ state: 2, stability: 1, reps: 1, lapses: 0 }) },
    });
  });

  test('drops an entry whose item or exercise is not in its lesson and counts it', () => {
    const { docs, report } = map();
    expect(report.dropped.entries).toBe(1);
    expect(JSON.stringify(docs)).not.toContain('L01-gone01');
  });

  test('drops a hard flag on an entry with no answers and its explain, and counts it', () => {
    const progress = docOf(fixture(), 'progress/L01');
    expect(progress).toMatchObject({ exercises: { 'L01-e02': { state: 0, hard: null } } });
    expect(docOf(fixture(), 'lessons/L01')).not.toHaveProperty('explanations.exercises.L01-e02');
    expect(map().report.dropped.hardFlags).toBe(1);
  });

  test('counts a hard flag without an srs entry as a dropped flag', () => {
    const data = withExport((each) => {
      each.hard['H01:H01-v02'] = { state: 'hard', at: 1793700000000, auto: false };
    });
    expect(map(data).report.dropped).toEqual({ entries: 1, hardFlags: 2 });
  });

  test('counts a hard flag on a dropped entry as a dropped flag', () => {
    const data = withExport((each) => {
      each.hard['L01:L01-gone01'] = { state: 'hard', at: 1792483380000, auto: false };
    });
    expect(map(data).report.dropped).toEqual({ entries: 1, hardFlags: 2 });
  });

  test('counts no entry or flag of a lesson that fails the lesson schema as a drop', () => {
    const data = withExport((each) => {
      at(each.lessons, 1).order = 0;
      each.hard['H01:H01-v02'] = { state: 'hard', at: 1793700000000, auto: false };
    });
    const { report } = map(data);
    expect(report.failures).toEqual({ 'lesson: order must be above 0': 1 });
    expect(report.dropped).toEqual({ entries: 1, hardFlags: 1 });
  });

  test('drops the own entries and own hard flags and counts them apart', () => {
    const { docs, report } = map();
    expect(report.own).toEqual({ entries: 1, hardFlags: 1 });
    expect(JSON.stringify(docs)).not.toContain('own:');
    expect(JSON.stringify(docs)).not.toContain('3f2a9c1e');
    expect(JSON.stringify(docs)).not.toContain('umbrella');
  });

  test('counts and drops own entries with legacy UUID ids, and their answers reach a rebuilt day', () => {
    const data = withExport((each) => {
      each.srs['own:9b1c2d3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e'] = {
        box: 0,
        due: Date.parse('2026-10-25T10:00:00Z'),
        seen: 1,
        right: 0,
        history: [{ t: Date.parse('2026-10-25T10:00:00Z'), o: 'wrong' }],
        updatedAt: Date.parse('2026-10-25T10:00:00Z'),
      };
      each.hard['own:9b1c2d3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e'] = { state: 'hard', at: Date.parse('2026-10-25T10:00:00Z'), auto: true };
    });
    const { docs, report } = map(data);
    expect(report.failures).toEqual({});
    expect(report.own).toEqual({ entries: 2, hardFlags: 2 });
    expect(JSON.stringify(docs)).not.toContain('own:');
    expect(docOf(data, 'stats/2026-10')).toMatchObject({
      activeDays: ['2026-10-20', '2026-10-21', '2026-10-25', '2026-10-27'],
      days: { '25': { n: 1, ok: 0, typo: 0, wrong: 1, hint: 0, ms: 0, skip: 0, cat: { vocab: { n: 1, ok: 0 } }, approx: true } },
    });
  });

  test('reports a failed own entry mapping as a failure', () => {
    const data = withExport((each) => {
      each.srs['own:3f2a9c1e-7b4d-4e8a-9c6f-1a2b3c4d5e6f'] = { box: 1, due: 1, seen: 1, right: 2, history: [], updatedAt: 1 };
    });
    expect(map(data).report.failures).toEqual({ 'entry: right above seen': 1 });
  });

  test('reports an answer time outside the date range as a failure', () => {
    const data = withExport((each) => {
      for (const key of ['H01:H01-v01', 'own:3f2a9c1e-7b4d-4e8a-9c6f-1a2b3c4d5e6f']) {
        const entry = each.srs[key];
        if (entry === undefined) throw new Error('missing fixture entry');
        at(entry.history, 0).t = 1e20;
      }
    });
    expect(map(data).report.failures).toEqual({ 'entry: answer time out of range': 2 });
  });

  test('reports a kept entry answer after year 9999 as a failure', () => {
    const data = withExport((each) => {
      const entry = each.srs['H01:H01-v01'];
      if (entry === undefined) throw new Error('missing fixture entry');
      at(entry.history, 0).t = 3e15;
    });
    expect(map(data).report.failures).toEqual({ 'entry: answer time out of range': 1 });
  });

  test('reports a negative own entry answer time as a failure', () => {
    const data = withExport((each) => {
      const entry = each.srs['own:3f2a9c1e-7b4d-4e8a-9c6f-1a2b3c4d5e6f'];
      if (entry === undefined) throw new Error('missing fixture entry');
      at(entry.history, 0).t = -5e12;
    });
    const { docs, report } = map(data);
    expect(report.failures).toEqual({ 'entry: answer time out of range': 1 });
    expect(docs.map(({ path }) => path)).not.toContain(`${LEARNER}/stats/1811-07`);
  });

  test('reports a due date the scheduler rejects as an invalid date', () => {
    const data = withExport((each) => {
      const entry = each.srs['H01:H01-v01'];
      if (entry === undefined) throw new Error('missing fixture entry');
      entry.due = 0.5;
    });
    expect(map(data).report.failures).toEqual({ 'entry: invalid date': 1 });
  });

  test('reports a hard flag key that is not an entry key', () => {
    const data = withExport((each) => {
      each.hard['L01:not a key'] = { state: 'hard', at: 1793700000000, auto: false };
    });
    expect(map(data).report.failures).toEqual({ 'hard: not an entry key': 1 });
  });

  test('writes the explain of a kept hard or off flag into the lesson', () => {
    expect(docOf(fixture(), 'lessons/L01')).toMatchObject({
      explanations: {
        items: { 'L01-c01': { memo: 'Add -s after he, she or it.' } },
        exercises: { 'L01-e01': { examples: ['He drinks tea.', 'She drinks milk.'] } },
      },
    });
    expect(docOf(fixture(), 'progress/L01')).toMatchObject({
      items: { 'L01-c01': { hard: { state: 'hard', at: 1793091660000, auto: true } } },
      exercises: { 'L01-e01': { hard: { state: 'off', at: 1792535520000, auto: false } } },
    });
  });

  test('groups the review log records by their day in the account timezone', () => {
    const paths = map()
      .docs.map(({ path }) => path)
      .filter((path) => path.includes('/reviewLog/'));
    expect(paths).toEqual(['2026-10-20', '2026-10-21', '2026-10-27', '2026-11-03', '2026-11-05'].map((day) => `${LEARNER}/reviewLog/${day}`));
    expect(docOf(fixture(), 'reviewLog/2026-10-21')).toEqual({
      schemaVersion: 1,
      r: {
        'L01:L01-v01@1792535400000': { k: 'L01:L01-v01', t: 1792535400000, g: 1, o: 'wrong', ms: null, fix: null },
        'L01:ex:L01-e01@1792535520000': { k: 'L01:ex:L01-e01', t: 1792535520000, g: 3, o: 'correct', ms: null, fix: null },
      },
    });
  });

  test('rebuilds the days before 2026-11-02 from every srs entry, own and orphan ones included', () => {
    expect(docOf(fixture(), 'stats/2026-10')).toMatchObject({
      days: {
        '20': { n: 4, ok: 3, typo: 1, wrong: 0, hint: 0, ms: 0, skip: 0, cat: { vocab: { n: 3, ok: 3 }, corr: { n: 1, ok: 0 } }, approx: true },
        '21': { n: 2, ok: 1, typo: 0, wrong: 1, hint: 0, ms: 0, skip: 0, cat: { vocab: { n: 1, ok: 0 }, gram: { n: 1, ok: 1 } }, approx: true },
        '27': { n: 2, ok: 1, typo: 0, wrong: 1, hint: 0, ms: 0, skip: 0, cat: { vocab: { n: 1, ok: 1 }, corr: { n: 1, ok: 0 } }, approx: true },
      },
    });
  });

  test('copies the stored days from 2026-11-02 on with boxes as buckets and no updatedAt', () => {
    expect(docOf(fixture(), 'stats/2026-11')).toEqual({
      schemaVersion: 1,
      activeDays: ['2026-11-03', '2026-11-05'],
      days: {
        '03': { n: 2, ok: 2, typo: 0, wrong: 0, hint: 0, ms: 15000, skip: 0, cat: { vocab: { n: 2, ok: 2 } }, buckets: [1, 2, 1, 1, 0, 0, 0] },
        '05': {
          n: 2,
          ok: 2,
          typo: 0,
          wrong: 0,
          hint: 1,
          ms: 21000,
          skip: 0,
          cat: { vocab: { n: 1, ok: 1 }, gram: { n: 1, ok: 1 } },
          buckets: [1, 1, 2, 1, 0, 0, 0],
        },
      },
    });
  });

  test('fills the missing counters of a copied day', () => {
    const data = withExport((each) => {
      each.days['2026-11-03'] = { n: 2, ok: 2, boxes: [1, 2, 1, 1, 0, 0, 0] };
    });
    expect(docOf(data, 'stats/2026-11')).toMatchObject({
      days: { '03': { n: 2, ok: 2, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: {}, buckets: [1, 2, 1, 1, 0, 0, 0] } },
    });
  });

  test('keeps no rebuilt day from 2026-11-02 on', () => {
    const data = withExport((each) => {
      const entry = each.srs['H01:ex:H01-e01'];
      if (entry === undefined) throw new Error('missing fixture entry');
      entry.history.unshift({ t: Date.parse('2026-11-01T22:30:00Z'), o: 'correct' }, { t: Date.parse('2026-11-01T23:30:00Z'), o: 'wrong' });
      delete each.days['2026-11-05'];
    });
    expect(docOf(data, 'stats/2026-11')).toEqual({
      schemaVersion: 1,
      activeDays: ['2026-11-01', '2026-11-03'],
      days: {
        '01': { n: 1, ok: 1, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: { gram: { n: 1, ok: 1 } }, approx: true },
        '03': { n: 2, ok: 2, typo: 0, wrong: 0, hint: 0, ms: 15000, skip: 0, cat: { vocab: { n: 2, ok: 2 } }, buckets: [1, 2, 1, 1, 0, 0, 0] },
      },
    });
  });

  test('fills activeDays with every imported day key with answers', () => {
    const data = withExport((each) => {
      each.days['2026-11-07'] = { n: 0, ok: 0, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: {} };
    });
    expect(docOf(data, 'stats/2026-10')).toMatchObject({ activeDays: ['2026-10-20', '2026-10-21', '2026-10-27'] });
    expect(docOf(data, 'stats/2026-11')).toMatchObject({ activeDays: ['2026-11-03', '2026-11-05'], days: { '07': { n: 0 } } });
  });

  test('reports a stored day outside the day schema or with a bad key', () => {
    const data = withExport((each) => {
      each.days['2026-11-03'] = { n: 1.5, [SENTINEL]: 1 };
      each.days[SENTINEL] = { n: 1 };
    });
    expect(map(data).report.failures).toEqual({ 'stats: n invalid_type': 1, 'stats: unrecognized_keys': 1, 'stats: not a day key': 1 });
  });

  test('reports a fractional time of a kept entry as a failure', () => {
    const data = withExport((each) => {
      const entry = each.srs['H01:H01-v01'];
      if (entry === undefined) throw new Error('missing fixture entry');
      at(entry.history, 0).t = 1793700060000.5;
    });
    expect(map(data).report.failures).toEqual({ 'progress: recent.*.t invalid_type': 1, 'reviewLog: t invalid_type': 1 });
  });

  test('reduces a legacy entry error to a kind without input values', () => {
    const data = withExport((each) => {
      each.srs['L01:L01-v01'] = { box: 1, due: 1, seen: 1, right: 4, history: [], updatedAt: 1 };
      each.srs['H01:H01-v01'] = { box: 2, due: 1, seen: 0, history: [] };
      each.srs['H01:ex:H01-e01'] = { box: 0, due: 1, seen: 1, right: 1, history: [] };
      each.srs['L01:L01-c01'] = { box: SENTINEL, due: 1, history: [] };
      each.srs[`${SENTINEL} key`] = { box: 0, due: 1, history: [] };
    });
    expect(map(data).report.failures).toEqual({
      'entry: right above seen': 1,
      'entry: box above 0 with no answers': 1,
      'entry: answers without updatedAt': 1,
      'entry: invalid legacy record': 1,
      'entry: not an entry key': 1,
    });
  });

  test('puts no input value into any failure kind', () => {
    const shape = map({ schemaVersion: SENTINEL, lessons: SENTINEL, srs: SENTINEL, hard: SENTINEL, days: SENTINEL });
    const content = withExport((each) => {
      at(each.lessons, 0).title = 7;
      at(at(each.lessons, 0).items, 0).kind = SENTINEL;
      each.srs['L01:L01-v01'] = { box: SENTINEL, due: SENTINEL, history: [{ t: SENTINEL, o: SENTINEL }] };
      each.srs[`own:${SENTINEL}`] = { box: 0, due: 0.5, seen: SENTINEL, history: [] };
      each.hard[`${SENTINEL}:x`] = { state: 'hard' };
      each.days['2026-11-03'] = { cat: { [SENTINEL]: { n: 1, ok: 1 } }, boxes: [SENTINEL] };
      const entry = each.srs['H01:H01-v01'];
      if (entry === undefined) throw new Error('missing fixture entry');
      at(entry.history, 0).t = 1793700060000.5;
    });
    const failures = [map(shape).report.failures, map(content).report.failures];
    for (const each of failures) expect(Object.keys(each).length).toBeGreaterThan(0);
    expect(JSON.stringify(failures)).not.toContain(SENTINEL);
  });

  test('counts the documents per collection', () => {
    expect(map().report.counts).toEqual({ lessons: 2, progress: 2, reviewLog: 5, stats: 2 });
  });

  test('parses every document with its store schema', () => {
    const schemas = [
      ['/lessons/', lessonDocSchema],
      ['/progress/', progressSchema],
      ['/reviewLog/', reviewLogDaySchema],
      ['/stats/', statsMonthSchema],
    ] as const;
    const { docs } = map();
    expect(docs).toHaveLength(11);
    for (const { path, data } of docs) {
      const schema = schemas.find(([part]) => path.includes(part))?.[1];
      expect(schema?.safeParse(data).success).toBe(true);
    }
  });

  test('maps the same export to the same documents twice', () => {
    expect(map()).toEqual(map());
  });
});
