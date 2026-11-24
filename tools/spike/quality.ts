import { exerciseContent, itemContent } from '@repentitor/core/lesson/ids';
import type { Lesson } from '@repentitor/core/lesson/schema';

export type LessonLike = {
  items: readonly { id: string; kind: string; full?: string }[];
  exercises: readonly { id: string }[];
};

export type Counts = {
  items: number;
  corrections: number;
  exercises: number;
  capitals: { reached: number; total: number };
};

const run = /(?<!\p{L})\p{Lu}+(?:['’]\p{Lu}+)*(?: \p{Lu}+(?:['’]\p{Lu}+)*)*(?!\p{L})/gu;
const isLetter = (char: string | undefined) => char !== undefined && /\p{L}/u.test(char);
const straighten = (text: string) => text.replaceAll('’', "'");

export const capitalPhrases = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => !/^(?: *- )?#/.test(line))
    .flatMap((line) => line.match(run) ?? [])
    .filter((phrase) => (phrase.match(/\p{Lu}/gu) ?? []).length >= 2);

const occursIn = (phrase: string, full: string): boolean => {
  for (let at = full.indexOf(phrase); at !== -1; at = full.indexOf(phrase, at + 1)) {
    if (!isLetter(full[at - 1]) && !isLetter(full[at + phrase.length])) return true;
  }
  return false;
};

export const countLesson = (text: string, lesson: LessonLike): Counts => {
  const corrections = lesson.items.filter((item) => item.kind === 'correction');
  const fulls = corrections.map((item) => straighten(item.full ?? ''));
  const phrases = capitalPhrases(text);
  const reached = phrases.filter((phrase) => fulls.some((full) => occursIn(straighten(phrase), full))).length;
  return {
    items: lesson.items.length,
    corrections: corrections.length,
    exercises: lesson.exercises.length,
    capitals: { reached, total: phrases.length },
  };
};

export const compareWithLegacy = (text: string, candidate: LessonLike, legacy: LessonLike): { candidate: Counts; legacy: Counts } => ({
  candidate: countLesson(text, candidate),
  legacy: countLesson(text, legacy),
});

const kept = (previous: readonly { id: string }[], candidate: readonly { id: string }[]) => {
  const ids = new Set(previous.map((entry) => entry.id));
  return { kept: candidate.filter((entry) => ids.has(entry.id)).length, previous: previous.length };
};

export const keptIds = (previous: LessonLike, candidate: LessonLike) => ({
  items: kept(previous.items, candidate.items),
  exercises: kept(previous.exercises, candidate.exercises),
});

export type Retained = { previous: number; same: number; renamed: number; reused: number; gone: number };

const retained = <T extends { id: string }>(previous: readonly T[], next: readonly T[], content: (entry: T) => string): Retained => {
  const byContent = (entries: readonly T[]) => {
    const groups = new Map<string, string[]>();
    for (const entry of entries) groups.set(content(entry), [...(groups.get(content(entry)) ?? []), entry.id]);
    return groups;
  };
  const before = byContent(previous);
  const after = byContent(next);
  const previousIds = new Set(previous.map((entry) => entry.id));
  const nextIds = new Set(next.map((entry) => entry.id));
  let same = 0;
  let renamed = 0;
  for (const [key, ids] of before) {
    const pairs = Math.min(ids.length, after.get(key)?.length ?? 0);
    const kept = Math.min(pairs, ids.filter((id) => after.get(key)?.includes(id)).length);
    same += kept;
    renamed += pairs - kept;
  }
  const reused = next.filter((entry) => previousIds.has(entry.id) && !before.has(content(entry))).length;
  return { previous: previous.length, same, renamed, reused, gone: previous.filter((entry) => !nextIds.has(entry.id)).length };
};

export const retention = (
  previous: Pick<Lesson, 'items' | 'exercises'>,
  next: Pick<Lesson, 'items' | 'exercises'>,
): { items: Retained; exercises: Retained } => ({
  items: retained(previous.items, next.items, itemContent),
  exercises: retained(previous.exercises, next.exercises, exerciseContent),
});
