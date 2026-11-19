import type { splitSections } from '@repentitor/core/lesson/split';

type Section = ReturnType<typeof splitSections>['sections'][number];

export type CodeFields = { id: string; kind: 'lesson' | 'homework'; number: number; title: string; order: number };

const KEYS = ['id', 'kind', 'number', 'title', 'order'] as const satisfies readonly (keyof CodeFields)[];

const homeworkOrder = (sections: readonly Section[], index: number): number => {
  let earlier = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const section = sections[i];
    if (section?.kind === 'lesson') return (section.number * 10 + 5 + earlier) / 10;
    earlier += 1;
  }
  return (5 + earlier) / 10;
};

export const codeFields = (sections: readonly Section[], index: number): CodeFields => {
  const section = sections[index];
  if (section === undefined) throw new Error(`no section at index ${index}`);
  const { id, kind, number } = section;
  return {
    id,
    kind,
    number,
    title: `${kind === 'lesson' ? 'Lesson' : 'Homework'} ${number}`,
    order: kind === 'lesson' ? number : homeworkOrder(sections, index),
  };
};

export const applyCodeFields = (
  output: Record<string, unknown>,
  fields: CodeFields,
): { lesson: Record<string, unknown>; differed: (keyof CodeFields)[] } => ({
  lesson: { ...output, ...fields },
  differed: KEYS.filter((key) => !Object.is(output[key], fields[key])),
});
