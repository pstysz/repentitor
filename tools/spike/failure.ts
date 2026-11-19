import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';

export type CallResult = {
  message: {
    stop_reason: string | null;
    stop_details: { category: string | null } | null;
    content: readonly { type: string; text?: string }[];
  };
  usage: { output: number; thinking: number | null };
};

export type Outcome =
  | { kind: 'lesson'; lesson: Lesson }
  | { kind: 'refusal'; category: string | null }
  | { kind: 'truncated'; outputTokens: number; thinkingTokens: number | null }
  | { kind: 'stopped'; stopReason: string | null }
  | { kind: 'schema'; paths: string[] }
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

export const classifyResponse = (result: CallResult): Outcome => {
  const failure = stopFailure(result);
  if (failure !== null) return failure;
  const parsed = lessonSchema.safeParse(readJson(result.message.content));
  return parsed.success
    ? { kind: 'lesson', lesson: parsed.data }
    : { kind: 'schema', paths: parsed.error.issues.map((issue) => issue.path.join('.')) };
};

export const apiFailure = (error: { name: string; type: string | null }): Outcome => ({ kind: 'api', type: error.type ?? error.name });
