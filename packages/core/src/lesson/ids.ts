import { ENTRY_ID } from '../entry/key.ts';
import type { Lesson } from './schema.ts';

const SEPARATOR = '\u0000';

const normalise = (text: string): string => text.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ').trim();

const joined = (parts: readonly string[]): string => parts.map(normalise).join(SEPARATOR);

export const itemContent = (item: Lesson['items'][number]): string =>
  joined(item.kind === 'vocab' ? [item.kind, item.en] : [item.kind, item.full, item.answer]);

export const exerciseContent = (exercise: Lesson['exercises'][number]): string =>
  joined(exercise.type === 'translate' ? [exercise.type, exercise.native, exercise.answer] : [exercise.type, exercise.sentence, exercise.answer]);

const suffixed = (id: string, suffix: string): string => {
  let base = id;
  while (base !== '' && !ENTRY_ID.test(`${base}${suffix}`)) base = base.slice(0, -1);
  return `${base}${suffix}`;
};

const freshId = (id: string, taken: ReadonlySet<string>): string => {
  for (let k = 2; ; k += 1) {
    const candidate = suffixed(id, `-n${k}`);
    if (!taken.has(candidate)) return candidate;
  }
};

const finalIds = <T extends { id: string }>(previous: readonly T[], next: readonly T[], content: (entry: T) => string): Map<string, string> => {
  const unpaired = new Map<string, string[]>();
  for (const entry of previous) {
    const key = content(entry);
    unpaired.set(key, [...(unpaired.get(key) ?? []), entry.id]);
  }
  const result = new Map<string, string>();
  for (const entry of next) {
    const paired = unpaired.get(content(entry))?.shift();
    if (paired !== undefined) result.set(entry.id, paired);
  }
  const claimed = new Set(result.values());
  const taken = new Set([...previous.map((entry) => entry.id), ...next.map((entry) => entry.id)]);
  for (const { id } of next) {
    if (result.has(id)) continue;
    const final = claimed.has(id) ? freshId(id, taken) : id;
    claimed.add(final);
    taken.add(final);
    result.set(id, final);
  }
  return result;
};

const renamed = (ids: ReadonlyMap<string, string>, id: string): string => ids.get(id) ?? id;

export const keepEntryIds = (previous: Lesson, next: Lesson): Lesson => {
  const itemIds = finalIds(previous.items, next.items, itemContent);
  const exerciseIds = finalIds(previous.exercises, next.exercises, exerciseContent);
  return {
    ...next,
    items: next.items.map((item) => ({ ...item, id: renamed(itemIds, item.id) })),
    exercises: next.exercises.map((exercise) => ({
      ...exercise,
      id: renamed(exerciseIds, exercise.id),
      ...(exercise.itemId === undefined ? {} : { itemId: renamed(itemIds, exercise.itemId) }),
    })),
  };
};
