import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { ENTRY_ID, exerciseKey, itemKey } from '../entry/key.ts';
import { exerciseContent, itemContent, keepEntryIds } from './ids.ts';
import { type Lesson, lessonSchema } from './schema.ts';

type Item = Lesson['items'][number];

const seed = (): Lesson => lessonSchema.parse(structuredClone(lessonSeed));

const withIds = (lesson: Lesson, rename: (id: string) => string): Lesson => ({
  ...lesson,
  items: lesson.items.map((item) => ({ ...item, id: rename(item.id) })),
  exercises: lesson.exercises.map((entry) => ({
    ...entry,
    id: rename(entry.id),
    ...(entry.itemId === undefined ? {} : { itemId: rename(entry.itemId) }),
  })),
});

const vocab = (id: string, en: string): Item => ({ ...seed().items[0], id, en }) as Item;

const withItems = (items: Item[]): Lesson => ({ ...seed(), items, exercises: [] });

const ids = (entries: { id: string }[]): string[] => entries.map((entry) => entry.id);

const run = (previous: Lesson, next: Lesson): Lesson => lessonSchema.parse(keepEntryIds(previous, next));

describe('keepEntryIds', () => {
  test('keeps the previous id of an entry whose model id changed', () => {
    const previous = seed();
    const result = run(
      previous,
      withIds(previous, (id) => `m-${id}`),
    );
    expect(ids(result.items)).toEqual(ids(previous.items));
    expect(ids(result.exercises)).toEqual(ids(previous.exercises));
  });

  test('keeps the previous id when only model-written fields changed', () => {
    const previous = seed();
    const next = withIds(previous, (id) => `m-${id}`);
    next.items[0] = { ...next.items[0], native: 'NATIVE: rise', note: 'Another note.' } as Item;
    next.exercises[0] = { ...next.exercises[0], explain: 'Another explanation.' } as Lesson['exercises'][number];
    const result = run(previous, next);
    expect(ids(result.items)).toEqual(ids(previous.items));
    expect(ids(result.exercises)).toEqual(ids(previous.exercises));
    expect(result.items[0]?.native).toBe('NATIVE: rise');
    expect(result.exercises[0]?.explain).toBe('Another explanation.');
  });

  test('matches content regardless of case, curly apostrophes and spacing', () => {
    const previous = withItems([vocab('a', "don't wake up")]);
    const result = run(previous, withItems([vocab('b', '  Don’t   WAKE\tup ')]));
    expect(ids(result.items)).toEqual(['a']);
  });

  test.each([
    ['before', (matched: Item, added: Item) => [added, matched]],
    ['after', (matched: Item, added: Item) => [matched, added]],
  ])('gives a new entry that reuses a previous id of a matched entry a fresh id, %s the matched one', (_, order) => {
    const previous = withItems([vocab('a', 'wake up'), vocab('b', 'get up')]);
    const result = run(previous, withItems(order(vocab('x', 'get up'), vocab('b', 'sit down'))));
    const byEn = new Map(result.items.map((item) => [item.kind === 'vocab' ? item.en : '', item.id]));
    expect(byEn.get('get up')).toBe('b');
    expect(byEn.get('sit down')).toBe('b-n2');
  });

  test('tells apart two corrections of one sentence by their answer', () => {
    const previous = seed();
    const first = previous.items[1] as Extract<Item, { kind: 'correction' }>;
    const second = { ...first, id: 'L01-c02', answer: 'work' };
    const both = { ...previous, items: [first, second], exercises: [] };
    const next = withItems([
      { ...second, id: 'p' },
      { ...first, id: 'q' },
    ]);
    const result = run(both, next);
    expect(ids(result.items)).toEqual(['L01-c02', first.id]);
  });

  test('keeps the model id of an edited entry with no content match', () => {
    const previous = withItems([vocab('a', 'wake up')]);
    const result = run(previous, withItems([vocab('a', 'rise and shine')]));
    expect(ids(result.items)).toEqual(['a']);
  });

  test('pairs entries that share a content key in order', () => {
    const previous = withItems([vocab('a', 'wake up'), vocab('b', 'wake up')]);
    const result = run(previous, withItems([vocab('p', 'wake up'), vocab('q', 'wake up'), vocab('r', 'wake up')]));
    expect(ids(result.items)).toEqual(['a', 'b', 'r']);
  });

  test('cuts a 32-character id so the fresh id fits the id pattern', () => {
    const long = 'a'.repeat(32);
    const previous = withItems([vocab(long, 'wake up')]);
    const result = run(previous, withItems([vocab('c', 'wake up'), vocab(long, 'sit down')]));
    expect(result.items[1]?.id).toBe(`${'a'.repeat(29)}-n2`);
    expect(ENTRY_ID.test(result.items[1]?.id ?? '')).toBe(true);
  });

  test('skips a fresh id that another entry already uses', () => {
    const previous = withItems([vocab('a', 'wake up')]);
    const result = run(previous, withItems([vocab('b', 'wake up'), vocab('a', 'sit down'), vocab('a-n2', 'get up')]));
    expect(ids(result.items)).toEqual(['a', 'a-n3', 'a-n2']);
  });

  test('points an exercise itemId at the final item id', () => {
    const previous = seed();
    const result = run(
      previous,
      withIds(previous, (id) => `m-${id}`),
    );
    expect(result.exercises.map((entry) => entry.itemId)).toEqual(previous.exercises.map((entry) => entry.itemId));
    expect(result.exercises[0]?.itemId).toBe('L01-c01');
  });

  test('keeps the key of every unchanged entry, so its progress follows', () => {
    const previous = seed();
    const next = withIds(previous, (id) => `n${previous.items.length}-${id}`);
    next.items.reverse();
    next.exercises.reverse();
    next.items[0] = vocab(next.items[0]?.id ?? 'x', 'something else');
    const result = run(previous, next);

    const resultItems = new Map(result.items.map((item) => [itemKey(result.id, item.id), itemContent(item)]));
    const resultExercises = new Map(result.exercises.map((entry) => [exerciseKey(result.id, entry.id), exerciseContent(entry)]));
    const nextItemContent = new Set(next.items.map(itemContent));
    const nextExerciseContent = new Set(next.exercises.map(exerciseContent));

    const unchangedItems = previous.items.filter((item) => nextItemContent.has(itemContent(item)));
    const unchangedExercises = previous.exercises.filter((entry) => nextExerciseContent.has(exerciseContent(entry)));
    expect(unchangedItems).toHaveLength(previous.items.length - 1);
    expect(unchangedExercises).toHaveLength(previous.exercises.length);
    for (const item of unchangedItems) expect(resultItems.get(itemKey(previous.id, item.id))).toBe(itemContent(item));
    for (const entry of unchangedExercises) {
      expect(resultExercises.get(exerciseKey(previous.id, entry.id))).toBe(exerciseContent(entry));
    }
  });

  test('does not mutate its inputs', () => {
    const previous = seed();
    const next = withIds(previous, (id) => `m-${id}`);
    const before = structuredClone([previous, next]);
    keepEntryIds(previous, next);
    expect([previous, next]).toEqual(before);
  });
});
