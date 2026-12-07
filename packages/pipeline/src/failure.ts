import { keepEntryIds } from '@repentitor/core/lesson/ids';
import { cleanStructuredLesson } from '@repentitor/core/lesson/json-schema';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import type { z } from 'zod';
import { applyCodeFields, CODE_KEYS, type CodeFields } from './request.ts';

export type CallResult = {
  message: {
    stop_reason: string | null;
    stop_details: { category: string | null } | null;
    content: readonly { type: string; text?: string }[];
  };
  usage: { output: number; thinking: number | null };
};

export type Outcome =
  | { kind: 'lesson'; lesson: Lesson; cleaned: boolean }
  | { kind: 'refusal'; category: string | null }
  | { kind: 'truncated'; outputTokens: number; thinkingTokens: number | null }
  | { kind: 'stopped'; stopReason: string | null }
  | { kind: 'schema'; paths: string[]; rawPaths?: string[] }
  | { kind: 'api'; type: string };

export const readJson = (content: CallResult['message']['content']): unknown => {
  const blocks = content.filter((block) => block.type === 'text');
  const raw = blocks.map((block) => block.text ?? '').join('');
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

type StopFailure = Extract<Outcome, { kind: 'refusal' | 'truncated' | 'stopped' }>;

export const stopFailure = ({ message, usage }: CallResult): StopFailure | null => {
  if (message.stop_reason === 'refusal') return { kind: 'refusal', category: message.stop_details?.category ?? null };
  if (message.stop_reason === 'max_tokens') return { kind: 'truncated', outputTokens: usage.output, thinkingTokens: usage.thinking };
  if (message.stop_reason !== 'end_turn') return { kind: 'stopped', stopReason: message.stop_reason };
  return null;
};

const pathsOf = (error: z.ZodError): string[] => error.issues.map((issue) => issue.path.join('.'));

export type TaskParser<O> = { safeParse(data: unknown): { success: true; data: O } | { success: false; error?: z.ZodError } };

export type TaskOutcome<O> = { kind: 'ok'; answer: O } | StopFailure | { kind: 'schema'; paths: string[] };

export const checkTaskResponse = <O>(output: TaskParser<O>, result: CallResult): TaskOutcome<O> => {
  const failure = stopFailure(result);
  if (failure !== null) return failure;
  const parsed = output.safeParse(readJson(result.message.content));
  if (parsed.success) return { kind: 'ok', answer: parsed.data };
  return { kind: 'schema', paths: parsed.error === undefined ? [] : pathsOf(parsed.error) };
};

const parseLesson = (json: unknown): Outcome => {
  const raw = lessonSchema.safeParse(json);
  if (raw.success) return { kind: 'lesson', lesson: raw.data, cleaned: false };
  const parsed = lessonSchema.safeParse(cleanStructuredLesson(json));
  return parsed.success
    ? { kind: 'lesson', lesson: parsed.data, cleaned: true }
    : { kind: 'schema', paths: pathsOf(parsed.error), rawPaths: pathsOf(raw.error) };
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const classifyResponse = (result: CallResult, fields: CodeFields): { outcome: Outcome; differed?: (keyof CodeFields)[] } => {
  const failure = stopFailure(result);
  if (failure !== null) return { outcome: failure };
  const json = readJson(result.message.content);
  if (!isObject(json)) return { outcome: parseLesson(json), differed: applyCodeFields({}, fields).differed };
  const { lesson, differed } = applyCodeFields(json, fields);
  return { outcome: parseLesson(lesson), differed };
};

export type ResponseContext = { fields: CodeFields; previous: Lesson | null };

export const checkResponse = (result: CallResult, { fields, previous }: ResponseContext): { outcome: Outcome; differed?: (keyof CodeFields)[] } => {
  const checked = classifyResponse(result, fields);
  if (checked.outcome.kind !== 'lesson' || previous === null) return checked;
  return { ...checked, outcome: { ...checked.outcome, lesson: keepEntryIds(previous, checked.outcome.lesson) } };
};

export type CheckCounts = { codeFields: Record<keyof CodeFields, number>; cleaned: number };

export const countChecks = (checks: readonly { outcome: Outcome; differed?: readonly string[] }[]): CheckCounts => ({
  codeFields: Object.fromEntries(
    CODE_KEYS.map((key) => [key, checks.filter((check) => check.differed?.includes(key)).length]),
  ) as CheckCounts['codeFields'],
  cleaned: checks.filter(({ outcome }) => outcome.kind === 'lesson' && outcome.cleaned).length,
});

export const timedOut = { kind: 'api', type: 'timeout' } as const satisfies Outcome;

export const apiFailure = (error: { name: string; type: string | null }): Outcome => ({ kind: 'api', type: error.type ?? error.name });
