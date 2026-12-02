import { describe, expect, test } from 'vitest';
import h01 from '../../../../seed/H01.json' with { type: 'json' };
import l01 from '../../../../seed/L01.json' with { type: 'json' };
import { exerciseKey, itemKey } from '../entry/key.ts';
import { createScheduler } from '../srs/scheduler.ts';
import { type EntryState, newEntry } from '../srs/state.ts';
import { importFixture, NOW, srsMap } from '../test-support.ts';
import { buildMix, type CardType, type MixCard, withoutModelCards } from './mix.ts';

const SEQ = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.0];

const lessons = [l01, h01];

const stateOf = async (key: string): Promise<EntryState | null> => {
  const legacy = srsMap[key];
  if (legacy === undefined) return null;
  return (await importFixture(await createScheduler(), key, legacy)).state;
};

const fixtureCards = async (): Promise<{ items: MixCard[]; exercises: MixCard[] }> => {
  const items = await Promise.all(
    lessons.flatMap((lesson) =>
      lesson.items.map(async (item): Promise<MixCard> => {
        const key = itemKey(lesson.id, item.id);
        return { key, type: item.kind === 'vocab' ? 'vocab' : 'cloze', state: await stateOf(key) };
      }),
    ),
  );
  const exercises = await Promise.all(
    lessons.flatMap((lesson) =>
      lesson.exercises.map(async (exercise): Promise<MixCard> => {
        const key = exerciseKey(lesson.id, exercise.id);
        return { key, type: exercise.type as CardType, state: await stateOf(key) };
      }),
    ),
  );
  return { items, exercises };
};

const cycling = () => {
  let draws = 0;
  return {
    random: () => SEQ[draws++ % SEQ.length] as number,
    draws: () => draws,
  };
};

const mixOf = async (minutes: number, modelGrading: boolean) => {
  const { items, exercises } = await fixtureCards();
  const source = cycling();
  const mix = buildMix({ items, exercises, minutes, now: NOW, modelGrading }, source.random);
  return { keys: mix.cards.map((card) => card.key), seconds: mix.seconds, draws: source.draws(), types: mix.cards.map((card) => card.type) };
};

describe('buildMix', () => {
  test.each([
    {
      name: 'model off, 3 minutes',
      minutes: 3,
      modelGrading: false,
      keys: ['L01:L01-c01', 'L01:ex:L01-e03', 'L01:L01-v01', 'H01:ex:H01-e02', 'H01:H01-v01', 'H01:ex:H01-e03', 'H01:H01-c01'],
      seconds: 190,
      draws: 10,
    },
    {
      name: 'model off, 10 minutes',
      minutes: 10,
      modelGrading: false,
      keys: [
        'L01:ex:L01-e03',
        'L01:L01-c01',
        'H01:ex:H01-e02',
        'L01:L01-v01',
        'H01:ex:H01-e03',
        'H01:H01-v01',
        'L01:ex:L01-e01',
        'H01:H01-c01',
        'H01:ex:H01-e01',
        'L01:ex:L01-e02',
      ],
      seconds: 270,
      draws: 10,
    },
    {
      name: 'model on, 4 minutes',
      minutes: 4,
      modelGrading: true,
      keys: ['L01:L01-c01', 'L01:ex:L01-e03', 'L01:L01-v01', 'H01:ex:H01-e02', 'H01:H01-v01', 'H01:ex:H01-e03', 'H01:H01-c01', 'H01:ex:H01-e04'],
      seconds: 250,
      draws: 12,
    },
    {
      name: 'model on, 10 minutes',
      minutes: 10,
      modelGrading: true,
      keys: [
        'L01:ex:L01-e03',
        'L01:L01-c01',
        'H01:ex:H01-e02',
        'L01:L01-v01',
        'H01:ex:H01-e03',
        'H01:H01-v01',
        'L01:ex:L01-e01',
        'H01:ex:H01-e04',
        'H01:ex:H01-e01',
        'H01:H01-c01',
        'L01:ex:L01-e02',
        'L01:ex:L01-e04',
      ],
      seconds: 390,
      draws: 12,
    },
  ])('matches legacy for $name', async ({ minutes, modelGrading, keys, seconds, draws }) => {
    const mix = await mixOf(minutes, modelGrading);
    expect(mix.keys).toEqual(keys);
    expect(mix.seconds).toBe(seconds);
    expect(mix.draws).toBe(draws);
  });

  test.each([3, 10])('translate leaves the mix while model grading is off (%i minutes)', async (minutes) => {
    const mix = await mixOf(minutes, false);
    expect(mix.types).not.toContain('translate');
  });

  test('a hard translate exercise gets the hard bonus', async () => {
    const scheduler = await createScheduler();
    const base = newEntry(scheduler, 'L01:ex:L01-e04', NOW);
    const plain: MixCard = { key: 'plain', type: 'translate', state: base };
    const hard: MixCard = { key: 'hard', type: 'translate', state: { ...base, hard: { state: 'hard', at: NOW, auto: false } } };
    const mix = buildMix({ items: [], exercises: [plain, hard], minutes: 10, now: NOW, modelGrading: true }, () => 0);
    expect(mix.cards.map((card) => card.key)).toEqual(['hard', 'plain']);
  });

  test('a session with no cards is empty', () => {
    const mix = buildMix({ items: [], exercises: [], minutes: 10, now: NOW, modelGrading: true }, () => 0);
    expect(mix).toEqual({ cards: [], seconds: 0 });
  });
});

describe('withoutModelCards', () => {
  const cards: MixCard[] = [
    { key: 'a', type: 'vocab', state: null },
    { key: 'b', type: 'translate', state: null },
    { key: 'c', type: 'gap', state: null },
  ];

  test('drops translate cards when model features are not available', () => {
    expect(withoutModelCards(cards, false).map((card) => card.key)).toEqual(['a', 'c']);
  });

  test('keeps every card when model features are available', () => {
    expect(withoutModelCards(cards, true)).toEqual(cards);
  });
});
