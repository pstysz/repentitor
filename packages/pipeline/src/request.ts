import type Anthropic from '@anthropic-ai/sdk';
import { lessonJsonSchema } from '@repentitor/core/lesson/json-schema';
import type { Lesson } from '@repentitor/core/lesson/schema';
import type { splitSections } from '@repentitor/core/lesson/split';
import type { ModelCall } from './client.ts';
import type { PipelineSettings } from './models.ts';

type Section = ReturnType<typeof splitSections>['sections'][number];

export type CodeFields = { id: string; kind: 'lesson' | 'homework'; number: number; title: string; order: number };

export const CODE_KEYS = ['id', 'kind', 'number', 'title', 'order'] as const satisfies readonly (keyof CodeFields)[];

const homeworkOrder = (sections: readonly Section[], index: number, number: number): number => {
  let earlier = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const section = sections[i];
    if (section?.kind === 'lesson') return (section.number * 10 + 5 + earlier) / 10;
    earlier += 1;
  }
  return (number * 10 + 5) / 10;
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
    order: kind === 'lesson' ? number : homeworkOrder(sections, index, number),
  };
};

export const applyCodeFields = (
  output: Record<string, unknown>,
  fields: CodeFields,
): { lesson: Record<string, unknown>; differed: (keyof CodeFields)[] } => ({
  lesson: { ...output, ...fields },
  differed: CODE_KEYS.filter((key) => !Object.is(output[key], fields[key])),
});

const FRONT_MATTER = /^---\nversion: (\d+)\n---\n/;

export const loadPrompt = (text: string): { version: number; body: string } => {
  const match = FRONT_MATTER.exec(text);
  if (match === null) throw new Error('prompt has no version front matter');
  return { version: Number(match[1]), body: text.slice(match[0].length) };
};

export type LearnerProfile = { firstName: string; nativeLanguage: string; level: string; interests: readonly string[] };

export const toProfile = (learner: { displayName: string; nativeLanguage: string; level: string; interests: readonly string[] }): LearnerProfile => ({
  firstName: learner.displayName,
  nativeLanguage: learner.nativeLanguage,
  level: learner.level,
  interests: learner.interests,
});

export type RequestInput = { prompt: string; profile: LearnerProfile; date: string; section: Section; previous?: Lesson };

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const buildRequest = (input: RequestInput): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(input.prompt), { ...text(JSON.stringify(input.profile)), cache_control: { type: 'ephemeral' } }],
  messages: [
    {
      role: 'user',
      content: [
        text(`Today: ${input.date}`),
        text(`Section:\n${input.section.text}`),
        ...(input.previous === undefined ? [] : [text(`Previous JSON:\n${JSON.stringify(input.previous)}`)]),
      ],
    },
  ],
});

export type LessonCall = ModelCall & Required<Pick<ModelCall, 'format' | 'maxTokens'>>;

export const lessonCall = (settings: PipelineSettings, input: RequestInput, model: string = settings.model): LessonCall => {
  if (!settings.allowlist.includes(model)) throw new Error(`the model "${model}" is not in the allowlist`);
  return {
    model,
    effort: settings.effort,
    maxTokens: settings.maxTokens,
    format: { type: 'json_schema', schema: lessonJsonSchema },
    ...buildRequest(input),
  };
};
