import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test, vi } from 'vitest';
import { buildParams, countPromptTokens, createSdk, type MessagesApi, type ModelCall, readKey, readUsage, send, streamCall } from './client.ts';

const MODEL = 'claude-sonnet-test';

const system: Anthropic.TextBlockParam[] = [{ type: 'text', text: 'prompt', cache_control: { type: 'ephemeral' } }];

const messages: Anthropic.MessageParam[] = [{ role: 'user', content: [{ type: 'text', text: 'section', cache_control: { type: 'ephemeral' } }] }];

const format: Anthropic.JSONOutputFormat = { type: 'json_schema', schema: { type: 'object', additionalProperties: false } };

const call = (patch: Partial<ModelCall> = {}): ModelCall => ({ model: MODEL, effort: 'high', system, messages, ...patch });

const usage = (patch: Partial<Anthropic.Usage> = {}): Anthropic.Usage => ({
  cache_creation: null,
  cache_creation_input_tokens: 2000,
  cache_read_input_tokens: 3000,
  inference_geo: null,
  input_tokens: 10,
  output_tokens: 500,
  output_tokens_details: { thinking_tokens: 300 },
  server_tool_use: null,
  service_tier: 'standard',
  speed: null,
  ...patch,
});

const message = { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: usage() } as unknown as Anthropic.Message;

const stub = (currentMessage?: Partial<Anthropic.Message>, events: unknown[] = []) => {
  const finalMessage = vi.fn(async () => message);
  const on = (_name: string, listener: (event: unknown) => void) => {
    for (const event of events) listener(event);
  };
  const stream = vi.fn(() => ({ finalMessage, currentMessage, on }));
  const countTokens = vi.fn(async () => ({ input_tokens: 1234 }));
  return { api: { stream, countTokens } as unknown as MessagesApi, stream, finalMessage, countTokens };
};

describe('buildParams', () => {
  test('buildParams sends maxTokens when given and 64,000 otherwise', () => {
    expect(buildParams(call({ maxTokens: 32000 })).max_tokens).toBe(32000);
    expect(buildParams(call()).max_tokens).toBe(64000);
  });

  test('buildParams sets adaptive thinking, the effort and 64000 max tokens', () => {
    expect(buildParams(call())).toStrictEqual({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      system,
      messages,
    });
  });

  test('buildParams adds the format to output_config when given', () => {
    expect(buildParams(call({ effort: 'low', format })).output_config).toStrictEqual({ effort: 'low', format });
  });

  test('buildParams passes system and messages through unchanged', () => {
    const params = buildParams(call());
    expect(params.system).toBe(system);
    expect(params.messages).toBe(messages);
  });
});

describe('send', () => {
  test('send streams once with the built params and returns the final message', async () => {
    const { api, stream, finalMessage } = stub();
    const result = await send(api, call());
    expect(stream).toHaveBeenCalledTimes(1);
    expect(stream).toHaveBeenCalledWith(buildParams(call()));
    expect(stream.mock.calls[0]).toHaveLength(1);
    expect(finalMessage).toHaveBeenCalledTimes(1);
    expect(result.message).toBe(message);
  });

  test('send reads the usage of the response', async () => {
    const { api } = stub();
    const result = await send(api, call());
    expect(result.usage).toStrictEqual({ input: 10, output: 500, cacheWrite: 2000, cacheRead: 3000, thinking: 300 });
  });
});

describe('streamCall', () => {
  test('streamCall passes the signal as a request option', async () => {
    const { api, stream } = stub();
    const { signal } = new AbortController();
    await streamCall(api, call(), signal);
    expect(stream).toHaveBeenCalledWith(buildParams(call()), { signal });
  });

  test('streamCall returns the message and its usage', async () => {
    const { api } = stub();
    const result = await streamCall(api, call(), new AbortController().signal);
    expect(result).toStrictEqual({ ok: true, message, usage: readUsage(message.usage) });
  });

  test('streamCall returns the partial usage when the stream fails', async () => {
    const { api, finalMessage } = stub({ usage: usage({ output_tokens: 1 }) });
    const error = new Error('aborted');
    finalMessage.mockRejectedValueOnce(error);
    const result = await streamCall(api, call(), new AbortController().signal);
    expect(result).toStrictEqual({ ok: false, error, usage: readUsage(usage({ output_tokens: 1 })) });
  });

  test('streamCall returns the start usage when the stream ends after message_start without message_stop', async () => {
    const start = usage({ output_tokens: 1 });
    const { api, finalMessage } = stub(undefined, [
      { type: 'message_start', message: { usage: start } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    ]);
    const error = new Error('stream ended');
    finalMessage.mockRejectedValueOnce(error);
    const result = await streamCall(api, call(), new AbortController().signal);
    expect(result).toStrictEqual({ ok: false, error, usage: readUsage(start) });
  });

  test('streamCall returns no usage when the stream fails before message_start', async () => {
    const { api, finalMessage } = stub();
    const error = new Error('refused');
    finalMessage.mockRejectedValueOnce(error);
    const result = await streamCall(api, call(), new AbortController().signal);
    expect(result).toStrictEqual({ ok: false, error, usage: null });
  });
});

describe('readUsage', () => {
  test('readUsage reads null cache counts as 0 and missing thinking details as null', () => {
    const read = readUsage(usage({ cache_creation_input_tokens: null, cache_read_input_tokens: null, output_tokens_details: null }));
    expect(read).toStrictEqual({ input: 10, output: 500, cacheWrite: 0, cacheRead: 0, thinking: null });
  });
});

describe('countPromptTokens', () => {
  test('countPromptTokens sends the params without max_tokens', async () => {
    const { api, countTokens } = stub();
    const { max_tokens: _, ...expected } = buildParams(call({ format }));
    await expect(countPromptTokens(api, call({ format }))).resolves.toBe(1234);
    expect(countTokens).toHaveBeenCalledTimes(1);
    expect(countTokens.mock.calls[0]).toStrictEqual([expected]);
  });
});

describe('errors', () => {
  test('send and countPromptTokens let an SDK error through', async () => {
    const error = new Error('api failure');
    const api = {
      stream: vi.fn(() => ({ finalMessage: async () => Promise.reject(error) })),
      countTokens: vi.fn(async () => Promise.reject(error)),
    } as unknown as MessagesApi;
    await expect(send(api, call())).rejects.toBe(error);
    await expect(countPromptTokens(api, call())).rejects.toBe(error);
  });
});

describe('createSdk', () => {
  test('createSdk sets maxRetries to 0', () => {
    expect(createSdk('test-key').maxRetries).toBe(0);
  });

  test('createSdk pins the base URL', () => {
    expect(createSdk('test-key').baseURL).toBe('https://api.anthropic.com');
  });

  test('createSdk passes the key', () => {
    expect(createSdk('test-key').apiKey).toBe('test-key');
  });
});

describe('readKey', () => {
  const keyFile = (content: string): string => {
    const path = join(mkdtempSync(join(tmpdir(), 'key-')), 'api-key.txt');
    writeFileSync(path, content);
    return path;
  };

  test('readKey trims the key file', () => {
    expect(readKey(keyFile('  fake-key-123\n'))).toBe('fake-key-123');
  });

  test('readKey throws on an empty file', () => {
    expect(() => readKey(keyFile(' \n'))).toThrow('the key file is empty');
  });

  test('readKey rejects a key with an inner line break', () => {
    const read = (): string => readKey(keyFile('fake-key-123\nfake-key-456\n'));
    expect(read).toThrow('the key file holds whitespace or control characters inside the key');
    expect(read).not.toThrow(/fake-key/);
  });
});
