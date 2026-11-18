import { readFileSync } from 'node:fs';
import { createScheduler } from '@repentitor/core/srs/scheduler';
import { describe, expect, test } from 'vitest';
import { type Collection, mapExport } from './map.ts';
import { type StoredDocs, verifyExport } from './verify.ts';

type Entry = Record<string, unknown>;
type Export = Entry & {
  lessons: (Entry & { title: string; items: Entry[]; exercises: Entry[] })[];
  srs: Record<string, Entry & { history: Entry[] }>;
  hard: Record<string, (Entry & { explain: unknown }) | null>;
  days: Record<string, Entry>;
};

const UID = 'learner-1';
const SENTINEL = 'SENTINEL42';

const fixture = (): Export => JSON.parse(readFileSync(new URL('../../seed/legacy-export.json', import.meta.url), 'utf8')) as Export;

const scheduler = await createScheduler();

const empty = (): StoredDocs => ({ lessons: {}, progress: {}, reviewLog: {}, stats: {} });

const imported = (data: unknown): Record<Collection, Record<string, Entry>> => {
  const stored: Record<Collection, Record<string, Entry>> = { lessons: {}, progress: {}, reviewLog: {}, stats: {} };
  for (const doc of mapExport({ uid: UID, data, timeZone: 'Europe/Berlin', scheduler, serverTime: 'server-time' }).docs) {
    stored[doc.collection][doc.path.split('/').at(-1) ?? ''] = structuredClone(doc.data);
  }
  return stored;
};

const withExport = (patch: (data: Export) => void): Export => {
  const data = fixture();
  patch(data);
  return data;
};

const at = <T>(value: T | null | undefined): T => {
  if (value === undefined || value === null) throw new Error('missing fixture value');
  return value;
};

describe('verifyExport', () => {
  test('a correct import of the fixture gives no differences', () => {
    expect(verifyExport(fixture(), imported(fixture()))).toEqual([]);
  });

  test('an account with no import reports each expected entry, day and count', () => {
    expect(verifyExport(fixture(), empty())).toEqual([
      'L01:L01-v01 state: export present, stored missing',
      'L01:L01-c01 state: export present, stored missing',
      'L01:ex:L01-e01 state: export present, stored missing',
      'L01:ex:L01-e02 state: export present, stored missing',
      'H01:H01-v01 state: export present, stored missing',
      'H01:ex:H01-e01 state: export present, stored missing',
      '2026-11-03 day: export present, stored missing',
      '2026-11-05 day: export present, stored missing',
      'count lessons: export 2, stored 0',
      'count progress: export 6, stored 0',
      'count reviewLog: export 10, stored 0',
      'count days: export 2, stored 0',
    ]);
  });

  test('a missing legacy day counter counts as 0', () => {
    const data = withExport((each) => {
      delete at(each.days['2026-11-03']).hint;
    });
    expect(verifyExport(data, imported(data))).toEqual([]);
  });

  test('a legacy day without boxes expects no stored buckets', () => {
    const data = withExport((each) => {
      delete at(each.days['2026-11-05']).boxes;
    });
    expect(verifyExport(data, imported(data))).toEqual([]);
  });

  test('expects only the recent answers of a long history as review log records', () => {
    const data = withExport((each) => {
      const entry = at(each.srs['L01:L01-v01']);
      entry.history = Array.from({ length: 12 }, (_, i) => ({ t: 1792483200000 + i * 60000, o: 'correct' }));
      entry.seen = 12;
      entry.right = 12;
      entry.updatedAt = 1792483200000 + 11 * 60000;
    });
    expect(verifyExport(data, imported(data))).toEqual([]);
  });

  test('a stored hard flag on an entry without answers is a difference', () => {
    const stored = imported(fixture());
    const progress = stored.progress.L01 as { exercises: Record<string, Entry> };
    at(progress.exercises['L01-e02']).hard = { state: 'hard', at: 1792483200000, auto: false };
    expect(verifyExport(fixture(), stored)).toEqual(['L01:ex:L01-e02 hard: export null, stored "hard"']);
  });

  test('a stored day before 2026-11-02 without approx is a difference', () => {
    const stored = imported(fixture());
    const days = (stored.stats['2026-10'] as { days: Record<string, Entry> }).days;
    const [day, counters] = at(Object.entries(days)[0]);
    delete counters.approx;
    expect(verifyExport(fixture(), stored)).toEqual([`2026-10-${day} approx: export true, stored missing`]);
  });

  test('a changed day category is a difference', () => {
    const stored = imported(fixture());
    const days = (stored.stats['2026-11'] as { days: Record<string, Entry> }).days;
    at(days['05']).cat = { vocab: { n: 2, ok: 2 } };
    expect(verifyExport(fixture(), stored)).toEqual([
      '2026-11-05 cat: export {"vocab":{"n":1,"ok":1},"gram":{"n":1,"ok":1}}, stored {"vocab":{"n":2,"ok":2}}',
    ]);
  });

  test('ignores the stats summary document', () => {
    const stored = imported(fixture());
    stored.stats.summary = { schemaVersion: 1, streak: 2 };
    expect(verifyExport(fixture(), stored)).toEqual([]);
  });

  test('prints no lesson text and no explain', () => {
    const data = withExport((each) => {
      const lesson = at(each.lessons[0]);
      lesson.title = SENTINEL;
      at(lesson.items[0]).en = SENTINEL;
      at(each.hard['L01:L01-c01']).explain = { memo: SENTINEL };
    });
    const stored = imported(data);
    const progress = stored.progress.L01 as { items: Record<string, Entry> };
    at(progress.items['L01-c01']).hard = null;
    const lines = [...verifyExport(data, empty()), ...verifyExport(data, stored)];
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((line) => line.includes(SENTINEL))).toEqual([]);
  });

  test('skips an srs key that is not an entry key', () => {
    const data = withExport((each) => {
      each.srs['X1:foo'] = { seen: 0, right: 0, box: 0, history: [] };
    });
    const lines = [...verifyExport(data, empty()), ...verifyExport(data, imported(data))];
    expect(lines.filter((line) => line.includes('X1:foo'))).toEqual([]);
  });

  test('rejects an export without the lessons, srs, hard and days shape', () => {
    expect(() => verifyExport({ schemaVersion: 1, lessons: {}, srs: {}, hard: {}, days: {} }, empty())).toThrow(
      'the export has no lessons, srs, hard and days',
    );
  });
});
