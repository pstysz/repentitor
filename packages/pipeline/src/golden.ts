import { readFileSync } from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import type { CallTaskClass } from '@repentitor/core/store/platform-config';
import { readUsage } from './client.ts';
import { checkResponse, checkTaskResponse, type Outcome, type TaskOutcome } from './failure.ts';
import type { CodeFields } from './request.ts';
import { type PlannedSection, planRun } from './run.ts';
import { TASK_OUTPUTS } from './tasks/outputs.ts';

export const GOLDEN_SOURCES = ['doc-flatten', 'doc-private'] as const;

export type GoldenSource = (typeof GOLDEN_SOURCES)[number];

export const GOLDEN_DIR = new URL('../../../seed/golden/', import.meta.url);

export type Recording = { model: string; promptVersion: number; source: GoldenSource; sectionId: string; message: Anthropic.Message };

export const readGoldenSource = (source: GoldenSource): GoogleDoc =>
  (JSON.parse(readFileSync(new URL(`../../../seed/${source}.json`, import.meta.url), 'utf8')) as { doc: GoogleDoc }).doc;

export const goldenSections = async (source: GoldenSource, firstImportSize: number): Promise<PlannedSection[]> =>
  (await planRun(readGoldenSource(source), { sections: {} }, { firstImportSize, shortSectionThreshold: 0 })).send;

export const goldenFile = (model: string, source: GoldenSource, sectionId: string, kind: 'recording' | 'expected'): string =>
  `${model}/${source}-${sectionId}${kind === 'expected' ? '.expected' : ''}.json`;

export const replay = (
  recording: Recording,
  { promptVersion, fields }: { promptVersion: number; fields: CodeFields },
): { outcome: Outcome; differed?: (keyof CodeFields)[] } => {
  if (recording.promptVersion !== promptVersion) {
    const file = goldenFile(recording.model, recording.source, recording.sectionId, 'recording');
    throw new Error(`the recording ${file} has prompt version ${recording.promptVersion}, the prompt file has ${promptVersion}`);
  }
  const { message } = recording;
  return checkResponse({ message, usage: readUsage(message.usage) }, { fields, previous: null });
};

export type TaskRecording = { model: string; promptVersion: number; taskClass: CallTaskClass; caseId: string; message: Anthropic.Message };

export const taskGoldenFile = (model: string, taskClass: CallTaskClass, caseId: string, kind: 'recording' | 'expected'): string =>
  `${model}/${taskClass}-${caseId}${kind === 'expected' ? '.expected' : ''}.json`;

export const replayTask = (recording: TaskRecording, { promptVersion }: { promptVersion: number }): TaskOutcome<unknown> => {
  if (recording.promptVersion !== promptVersion) {
    const file = taskGoldenFile(recording.model, recording.taskClass, recording.caseId, 'recording');
    throw new Error(`the recording ${file} has prompt version ${recording.promptVersion}, the prompt file has ${promptVersion}`);
  }
  const { message } = recording;
  return checkTaskResponse(TASK_OUTPUTS[recording.taskClass].output, { message, usage: readUsage(message.usage) });
};
