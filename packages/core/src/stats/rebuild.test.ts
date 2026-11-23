import { describe, expect, test } from 'vitest';
import h01 from '../../../../seed/H01.json' with { type: 'json' };
import l01 from '../../../../seed/L01.json' with { type: 'json' };
import { itemKey } from '../entry/key.ts';
import type { RatedOutcome } from '../srs/outcome.ts';
import { createScheduler } from '../srs/scheduler.ts';
import { type EntryState, newEntry } from '../srs/state.ts';
import { BERLIN, importFixture, srsMap } from '../test-support.ts';
import { type Category, emptyCounters, type ItemKind } from './day.ts';
import { dayKey, type StoredDay } from './flush.ts';
import { rebuildDays } from './rebuild.ts';

const T0 = 1_788_249_600_000;

const kinds: Record<string, ItemKind> = Object.fromEntries(
  [l01, h01].flatMap((lesson) => lesson.items.map((item): [string, ItemKind] => [itemKey(lesson.id, item.id), item.kind as ItemKind])),
);

const fixtureEntries = async (): Promise<Record<string, EntryState>> => {
  const scheduler = await createScheduler();
  return Object.fromEntries(
    await Promise.all(
      Object.entries(srsMap).map(async ([key, legacy]): Promise<[string, EntryState]> => [key, (await importFixture(scheduler, key, legacy)).state]),
    ),
  );
};

const entryWith = async (key: string, recent: readonly { t: number; o: RatedOutcome }[]): Promise<EntryState> => ({
  ...newEntry(await createScheduler(), key, T0),
  recent,
});

const rebuild = (entries: Record<string, EntryState>, stored: Record<string, StoredDay> = {}) =>
  rebuildDays({ entries, stored, timeZone: BERLIN, kinds });

const legacyDay = (n: number, ok: number, typo: number, wrong: number, cat: Partial<Record<Category, readonly [number, number]>>) => ({
  n,
  ok,
  typo,
  wrong,
  hint: 0,
  ms: 0,
  skip: 0,
  approx: true,
  cat: Object.fromEntries(Object.entries(cat).map(([name, [catN, catOk]]) => [name, { n: catN, ok: catOk }])),
});

const LEGACY_DAYS = {
  '2026-09-01': legacyDay(8, 7, 0, 1, { gram: [7, 6], corr: [1, 1] }),
  '2026-09-02': legacyDay(6, 4, 1, 1, { gram: [4, 3], corr: [2, 1] }),
  '2026-09-03': legacyDay(2, 2, 0, 0, { gram: [1, 1], corr: [1, 1] }),
  '2026-09-04': legacyDay(1, 1, 0, 0, { gram: [1, 1] }),
  '2026-09-05': legacyDay(2, 1, 1, 0, { gram: [2, 1] }),
  '2026-09-06': legacyDay(2, 2, 0, 0, { gram: [1, 1], corr: [1, 1] }),
  '2026-09-07': legacyDay(1, 1, 0, 0, { gram: [1, 1] }),
  '2026-09-08': legacyDay(1, 1, 0, 0, { gram: [1, 1] }),
  '2026-09-12': legacyDay(1, 1, 0, 0, { gram: [1, 1] }),
  '2026-09-13': legacyDay(2, 2, 0, 0, { gram: [1, 1], corr: [1, 1] }),
  '2026-09-15': legacyDay(1, 1, 0, 0, { gram: [1, 1] }),
  '2026-09-22': legacyDay(2, 1, 0, 1, { gram: [2, 1] }),
  '2026-09-23': legacyDay(1, 1, 0, 0, { gram: [1, 1] }),
  '2026-09-28': legacyDay(1, 1, 0, 0, { vocab: [1, 1] }),
  '2026-09-29': legacyDay(1, 1, 0, 0, { corr: [1, 1] }),
  '2026-11-03': legacyDay(1, 1, 0, 0, { corr: [1, 1] }),
};

describe('rebuildDays', () => {
  test('the fixture rebuilds the legacy days', async () => {
    expect(rebuild(await fixtureEntries())).toEqual(LEGACY_DAYS);
  });

  test('an item answer just before its exercise second counts once', async () => {
    const entries = {
      'L01:L01-v01': await entryWith('L01:L01-v01', [{ t: 1_788_249_600_400, o: 'correct' }]),
      'L01:ex:L01-e01': await entryWith('L01:ex:L01-e01', [{ t: 1_788_249_600_600, o: 'correct' }]),
    };
    expect(rebuild(entries)[dayKey(T0, BERLIN)]?.n).toBe(1);
  });

  test('an item answer one second after an exercise counts', async () => {
    const entries = {
      'L01:L01-v01': await entryWith('L01:L01-v01', [{ t: 1_788_253_201_000, o: 'correct' }]),
      'L01:ex:L01-e01': await entryWith('L01:ex:L01-e01', [{ t: 1_788_253_200_000, o: 'correct' }]),
    };
    expect(rebuild(entries)[dayKey(1_788_253_200_000, BERLIN)]?.n).toBe(2);
  });

  test('a port answer and its linked item count once', async () => {
    const entries = {
      'L01:L01-v01': await entryWith('L01:L01-v01', [{ t: T0, o: 'correct' }]),
      'L01:ex:L01-e01': await entryWith('L01:ex:L01-e01', [{ t: T0, o: 'correct' }]),
    };
    const day = rebuild(entries)[dayKey(T0, BERLIN)];
    expect(day?.n).toBe(1);
    expect(day?.cat).toEqual({ gram: { n: 1, ok: 1 } });
  });

  test('port outcomes count as their legacy outcome', async () => {
    const entries = {
      'L01:ex:L01-e01': await entryWith('L01:ex:L01-e01', [
        { t: T0, o: 'alt' },
        { t: T0 + 10_000, o: 'hint' },
        { t: T0 + 20_000, o: 'wrong' },
      ]),
    };
    const day = rebuild(entries)[dayKey(T0, BERLIN)];
    expect(day).toMatchObject({ n: 3, ok: 1, typo: 1, wrong: 1, hint: 1 });
  });

  test('an initials answer counts as typo and hint', async () => {
    const entries = { 'L01:ex:L01-e01': await entryWith('L01:ex:L01-e01', [{ t: T0, o: 'initials' }]) };
    expect(rebuild(entries)[dayKey(T0, BERLIN)]).toMatchObject({ n: 1, typo: 1, hint: 1, ok: 0, wrong: 0 });
  });

  test('a stored day replaces the rebuilt day', async () => {
    const stored: StoredDay = { ...emptyCounters(), n: 99 };
    const days = rebuild(await fixtureEntries(), { '2026-09-01': stored });
    expect(days['2026-09-01']).toEqual(stored);
    expect(days['2026-09-01']).not.toHaveProperty('approx');
    expect(days['2026-09-02']).toEqual(LEGACY_DAYS['2026-09-02']);
  });

  test('throws on a key that is not an entry key', async () => {
    const entries = { 'L01:a:b': await entryWith('L01:a:b', [{ t: T0, o: 'correct' }]) };
    expect(() => rebuild(entries)).toThrow('L01:a:b: not an entry key');
  });
});
