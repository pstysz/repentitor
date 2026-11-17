import { beforeAll, describe, expect, test } from 'vitest';
import { importLegacyEntry } from '../../packages/core/src/legacy/map.ts';
import { buildMix, type CardType, type MixCard } from '../../packages/core/src/session/mix.ts';
import { createScheduler, type Scheduler } from '../../packages/core/src/srs/scheduler.ts';
import { DAY } from '../../packages/core/src/srs/time.ts';
import { legacyHistory } from './history.ts';
import { chance, intIn, pick, type Random, seeded } from './random.ts';
import { type Legacy, type LegacyLesson, type LegacySrsState, type LegacyWorld, loadLegacy } from './source.ts';

const SEEDS = [1, 2, 3, 78, 20_261_117];
const MINUTES = [5, 10, 15];
const NOW = Date.parse('2026-11-17T09:00:00Z');
const ITEM_KINDS: readonly [CardType, Record<string, unknown>][] = [
  ['vocab', { kind: 'vocab', en: 'deadline' }],
  ['cloze', { kind: 'correction', cloze: 'I ___ it', answer: 'did' }],
  ['fix', { kind: 'correction', wrong: 'I done it', answer: 'did' }],
];
const EXERCISE_TYPES: readonly CardType[] = ['gap', 'fix', 'choice', 'translate'];

type Hard = LegacyWorld['hard'][string];
type Deck = { world: LegacyWorld; items: MixCard[]; exercises: MixCard[] };
type Entry = { key: string; type: CardType; srs: LegacySrsState | null; hard: Hard | null };

const legacy = loadLegacy();
let scheduler: Scheduler;

beforeAll(async () => {
  scheduler = await createScheduler();
});

const hardFlag = (random: Random): Hard | null =>
  chance(random, 0.3) ? { state: pick(random, ['hard', 'hard', 'off']), at: NOW - intIn(random, 1, 90) * DAY, auto: false } : null;

const entry = (random: Random, key: string, type: CardType): Entry => {
  const srs = chance(random, 0.3) ? null : legacyHistory(legacy, random, NOW - intIn(random, 0, 40) * DAY, 12);
  const hard = srs === null || type === 'translate' ? null : hardFlag(random);
  return { key, type, srs, hard };
};

const lesson = (random: Random, id: string): { lesson: LegacyLesson; items: Entry[]; exercises: Entry[] } => {
  const items = Array.from({ length: intIn(random, 2, 8) }, (_, i) => {
    const [type, fields] = pick(random, ITEM_KINDS);
    return { fields: { id: `i${i}`, ...fields }, entry: entry(random, `${id}:i${i}`, type) };
  });
  const exercises = Array.from({ length: intIn(random, 1, 6) }, (_, i) => {
    const type = pick(random, EXERCISE_TYPES);
    return { fields: { id: `e${i}`, type, answer: 'did' }, entry: entry(random, `${id}:ex:e${i}`, type) };
  });
  return {
    lesson: { id, items: items.map((each) => each.fields), exercises: exercises.map((each) => each.fields) },
    items: items.map((each) => each.entry),
    exercises: exercises.map((each) => each.entry),
  };
};

const portCard = ({ key, type, srs, hard }: Entry): MixCard => ({
  key,
  type,
  state: srs === null ? null : importLegacyEntry(scheduler, key, srs, hard).state,
});

const toDeck = (lessons: ReturnType<typeof lesson>[], sample: boolean): Deck => {
  const all = lessons.flatMap((each) => [...each.items, ...each.exercises]);
  return {
    world: {
      lessons: lessons.map((each) => each.lesson),
      srs: Object.fromEntries(all.flatMap(({ key, srs }) => (srs === null ? [] : [[key, srs]]))),
      hard: Object.fromEntries(all.flatMap(({ key, hard }) => (hard === null ? [] : [[key, hard]]))),
      sample,
    },
    items: lessons.flatMap((each) => each.items.map(portCard)),
    exercises: lessons.flatMap((each) => each.exercises.map(portCard)),
  };
};

const counted = (random: Random) => {
  const counter = { draws: 0 };
  const next = () => {
    counter.draws++;
    return random();
  };
  return { counter, random: next };
};

const run = (legacyMix: Legacy, deck: Deck, minutes: number, random: () => Random) => {
  const left = counted(random());
  legacyMix.env.random = left.random;
  legacyMix.env.now = NOW;
  legacyMix.env.world = deck.world;
  const legacyResult = structuredClone(legacyMix.buildMix(minutes));
  const right = counted(random());
  const portResult = buildMix({ items: deck.items, exercises: deck.exercises, minutes, now: NOW, modelGrading: deck.world.sample }, right.random);
  return {
    legacy: { keys: legacyResult.cards.map((card) => card.key), seconds: legacyResult.seconds, draws: left.counter.draws },
    port: { keys: portResult.cards.map((card) => card.key), seconds: portResult.seconds, draws: right.counter.draws },
  };
};

const cases = SEEDS.flatMap((seed) => MINUTES.flatMap((minutes) => [false, true].map((sample) => [seed, minutes, sample] as const)));

describe('buildMix against legacy', () => {
  test.each(cases)('seed %i, %i minutes, translate grading %s', (seed, minutes, sample) => {
    const random = seeded(seed);
    for (let round = 0; round < 20; round++) {
      const deck = toDeck(
        Array.from({ length: intIn(random, 1, 4) }, (_, i) => lesson(random, `L0${i + 1}`)),
        sample,
      );
      const drawSeed = intIn(random, 1, 2 ** 31);
      const result = run(legacy, deck, minutes, () => seeded(drawSeed));
      expect(result.port, `seed ${seed}, round ${round}, draw seed ${drawSeed}`).toEqual(result.legacy);
    }
  });

  test('port adds the hard weight to translate exercises, legacy did not', () => {
    const srs = (last: string): LegacySrsState => ({ box: 1, due: NOW, seen: 1, right: 1, history: [{ t: NOW, o: last }], updatedAt: NOW });
    const lessons = [
      {
        lesson: {
          id: 'L01',
          items: [],
          exercises: [
            { id: 'e0', type: 'translate' },
            { id: 'e1', type: 'translate' },
          ],
        },
        items: [],
        exercises: [
          { key: 'L01:ex:e0', type: 'translate' as const, srs: srs('correct'), hard: { state: 'hard', at: NOW, auto: false } },
          { key: 'L01:ex:e1', type: 'translate' as const, srs: srs('wrong'), hard: null },
        ],
      },
    ];
    const result = run(legacy, toDeck(lessons, true), 15, () => () => 0.5);
    expect(result.legacy.keys).toEqual(['L01:ex:e1', 'L01:ex:e0']);
    expect(result.port.keys).toEqual(['L01:ex:e0', 'L01:ex:e1']);
  });

  test('a hard flag on an entry with no answers has no place in the port state, legacy weighted it', () => {
    const wrongAt = (t: number): LegacySrsState => ({ box: 0, due: t, seen: 1, right: 0, history: [{ t, o: 'wrong' }], updatedAt: t });
    const hard = { state: 'hard', at: NOW - DAY, auto: false };
    const lessons = [
      {
        lesson: {
          id: 'L01',
          items: [
            { id: 'i0', kind: 'vocab' },
            { id: 'i1', kind: 'vocab' },
          ],
          exercises: [
            { id: 'e0', type: 'gap' },
            { id: 'e1', type: 'gap' },
          ],
        },
        items: [
          { key: 'L01:i0', type: 'vocab' as const, srs: null, hard },
          { key: 'L01:i1', type: 'vocab' as const, srs: wrongAt(NOW - DAY), hard: null },
        ],
        exercises: [
          { key: 'L01:ex:e0', type: 'gap' as const, srs: null, hard },
          { key: 'L01:ex:e1', type: 'gap' as const, srs: wrongAt(NOW - 3.5 * DAY), hard },
        ],
      },
    ];
    const result = run(legacy, toDeck(lessons, false), 15, () => () => 0.5);
    expect(result.legacy.keys).toEqual(['L01:i0', 'L01:ex:e0', 'L01:i1', 'L01:ex:e1']);
    expect(result.port.keys).toEqual(['L01:i1', 'L01:ex:e1', 'L01:i0', 'L01:ex:e0']);
  });
});
