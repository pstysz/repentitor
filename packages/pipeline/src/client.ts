import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';

export type ModelCall = {
  model: string;
  effort: 'low' | 'medium' | 'high';
  system: string | Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  format?: Anthropic.JSONOutputFormat;
  maxTokens?: number;
};

export type MessagesApi = Pick<Anthropic['messages'], 'stream' | 'countTokens'>;

export type TokenUsage = { input: number; output: number; cacheWrite: number; cacheRead: number; thinking: number | null };

export const buildParams = (call: ModelCall): Anthropic.MessageCreateParamsNonStreaming => ({
  model: call.model,
  max_tokens: call.maxTokens ?? 64000,
  thinking: { type: 'adaptive' },
  output_config: call.format === undefined ? { effort: call.effort } : { effort: call.effort, format: call.format },
  system: call.system,
  messages: call.messages,
});

export const readUsage = (usage: Anthropic.Usage): TokenUsage => ({
  input: usage.input_tokens,
  output: usage.output_tokens,
  cacheWrite: usage.cache_creation_input_tokens ?? 0,
  cacheRead: usage.cache_read_input_tokens ?? 0,
  thinking: usage.output_tokens_details?.thinking_tokens ?? null,
});

export const countPromptTokens = async (api: MessagesApi, call: ModelCall): Promise<number> => {
  const { max_tokens: _, ...params } = buildParams(call);
  const result = await api.countTokens(params);
  return result.input_tokens;
};

export const send = async (api: MessagesApi, call: ModelCall): Promise<{ message: Anthropic.Message; usage: TokenUsage }> => {
  const message = await api.stream(buildParams(call)).finalMessage();
  return { message, usage: readUsage(message.usage) };
};

export type CallOutcome = { ok: true; message: Anthropic.Message; usage: TokenUsage } | { ok: false; error: unknown; usage: TokenUsage | null };

export const streamCall = async (api: MessagesApi, call: ModelCall, signal: AbortSignal): Promise<CallOutcome> => {
  const stream = api.stream(buildParams(call), { signal });
  let started: Anthropic.Usage | undefined;
  stream.on('streamEvent', (event) => {
    if (event.type === 'message_start') started = event.message.usage;
  });
  try {
    const message = await stream.finalMessage();
    return { ok: true, message, usage: readUsage(message.usage) };
  } catch (error) {
    const partial = stream.currentMessage?.usage ?? started;
    return { ok: false, error, usage: partial === undefined ? null : readUsage(partial) };
  }
};

export const createSdk = (apiKey: string): Anthropic => new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com', maxRetries: 0 });

export const readKey = (path: string): string => {
  const key = readFileSync(path, 'utf8').trim();
  if (key === '') throw new Error('the key file is empty');
  if (/[\s\p{Cc}]/u.test(key)) throw new Error('the key file holds whitespace or control characters inside the key');
  return key;
};
