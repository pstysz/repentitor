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

const readJson = (content: CallResult['message']['content']): unknown => {
  const blocks = content.filter((block) => block.type === 'text');
  if (blocks.length === 0) return undefined;
  const raw = blocks.map((block) => block.text ?? '').join('');
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

export const classifyResponse = ({ message, usage }: CallResult): Outcome => {
  if (message.stop_reason === 'refusal') return { kind: 'refusal', category: message.stop_details?.category ?? null };
  if (message.stop_reason === 'max_tokens') return { kind: 'truncated', outputTokens: usage.output, thinkingTokens: usage.thinking };
  if (message.stop_reason !== 'end_turn') return { kind: 'stopped', stopReason: message.stop_reason };
  const parsed = lessonSchema.safeParse(readJson(message.content));
  return parsed.success
    ? { kind: 'lesson', lesson: parsed.data }
    : { kind: 'schema', paths: parsed.error.issues.map((issue) => issue.path.join('.')) };
};

export const apiFailure = (error: { name: string; type: string | null }): Outcome => ({ kind: 'api', type: error.type ?? error.name });
