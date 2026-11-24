import { lessonJsonSchema } from '@repentitor/core/lesson/json-schema';
import type { Lesson } from '@repentitor/core/lesson/schema';
import type { ModelCall } from '@repentitor/pipeline/client';
import { buildRequest, type CodeFields, codeFields } from '@repentitor/pipeline/request';
import { buildJudgeRequest } from './judge.ts';
import type { Inputs, loadEdits, SpikeSection } from './load.ts';

export const MODELS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' } as const;

export const EFFORTS = ['low', 'medium', 'high'] as const;

export type Run = 'full' | 'batch' | 'sweep' | 'previous' | 'edits' | 'judge';

export type PlannedCall = {
  id: string;
  run: Run;
  sectionId: string;
  kind: 'lesson' | 'homework';
  model: string;
  effort: (typeof EFFORTS)[number];
  call: ModelCall;
  fields?: CodeFields;
  judged?: string;
};

type Sweep = { id: string; section: SpikeSection; model: string; effort: (typeof EFFORTS)[number] };

const pick = (sections: SpikeSection[]): SpikeSection[] => {
  const sorted = [...sections].sort((a, b) => a.chars - b.chars);
  return [sorted[0], sorted[Math.floor((sorted.length - 1) / 2)], sorted[sorted.length - 1]].filter(
    (section): section is SpikeSection => section !== undefined,
  );
};

export const sample = (sections: SpikeSection[]): SpikeSection[] => {
  const picked = [
    ...pick(sections.filter((section) => section.kind === 'lesson')),
    ...pick(sections.filter((section) => section.kind === 'homework')),
  ];
  return picked.filter((section, index) => picked.indexOf(section) === index);
};

const lessonCall = (
  inputs: Inputs,
  date: string,
  run: Exclude<Run, 'judge'>,
  id: string,
  section: SpikeSection,
  model: string,
  effort: (typeof EFFORTS)[number],
  previous?: Lesson,
  maxTokens?: number,
): PlannedCall => ({
  id,
  run,
  sectionId: section.id,
  kind: section.kind,
  model,
  effort,
  call: {
    model,
    effort,
    ...buildRequest({ prompt: inputs.prompt.body, profile: inputs.profile, date, section, ...(previous === undefined ? {} : { previous }) }),
    format: { type: 'json_schema', schema: lessonJsonSchema },
    ...(maxTokens === undefined ? {} : { maxTokens }),
  },
  fields: codeFields(inputs.allSections, inputs.allSections.indexOf(section)),
});

export const planFull = (inputs: Inputs, date: string): PlannedCall[] =>
  inputs.sections.map((section) => lessonCall(inputs, date, 'full', `full-${section.id}`, section, MODELS.sonnet, 'high'));

export const planBatch = (inputs: Inputs, date: string): PlannedCall[] =>
  inputs.sections.map((section) => lessonCall(inputs, date, 'batch', section.id, section, MODELS.sonnet, 'high'));

const sweeps = (inputs: Inputs): Sweep[] =>
  sample(inputs.sections).flatMap((section) =>
    Object.entries(MODELS).flatMap(([name, model]) =>
      EFFORTS.map((effort) => ({ id: `sweep-${section.id}-${name}-${effort}`, section, model, effort })),
    ),
  );

export const planSweep = (inputs: Inputs, date: string): PlannedCall[] =>
  sweeps(inputs).map(({ id, section, model, effort }) => lessonCall(inputs, date, 'sweep', id, section, model, effort));

export const planPrevious = (inputs: Inputs, date: string): PlannedCall[] =>
  sample(inputs.sections).flatMap((section) => {
    const previous = inputs.legacy.get(section.id);
    return previous === undefined ? [] : [lessonCall(inputs, date, 'previous', `previous-${section.id}`, section, MODELS.sonnet, 'high', previous)];
  });

const EDIT_REPEATS = [1, 2, 3];
const EDIT_SOURCES = ['legacy', 'pipeline'] as const;
const EDIT_MAX_TOKENS = 32000;

export const planEdits = (inputs: Inputs, edits: ReturnType<typeof loadEdits>, date: string): PlannedCall[] =>
  EDIT_REPEATS.flatMap((n) =>
    edits.sections.flatMap((section) =>
      EDIT_SOURCES.flatMap((source) => {
        const previous = edits.previous.get(source)?.get(section.id);
        return previous === undefined
          ? []
          : [lessonCall(inputs, date, 'edits', `edits-${section.id}-${source}-${n}`, section, MODELS.sonnet, 'high', previous, EDIT_MAX_TOKENS)];
      }),
    ),
  );

export const planJudge = (inputs: Inputs, sweepLessons: Map<string, Lesson>): PlannedCall[] =>
  sweeps(inputs).flatMap(({ id, section }) => {
    const candidate = sweepLessons.get(id);
    const legacy = inputs.legacy.get(section.id);
    if (candidate === undefined || legacy === undefined) return [];
    const call = buildJudgeRequest({
      rubric: inputs.rubric,
      firstName: inputs.profile.firstName,
      nativeLanguage: inputs.profile.nativeLanguage,
      section: { kind: section.kind, text: section.text },
      legacy,
      candidate,
    });
    return [{ id: `judge-${id}`, run: 'judge', sectionId: section.id, kind: section.kind, model: call.model, effort: call.effort, call, judged: id }];
  });
