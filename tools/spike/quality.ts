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
