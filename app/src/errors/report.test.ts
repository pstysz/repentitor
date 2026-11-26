import type { ClientErrorPayload } from '@repentitor/core/platform/client-error';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CLIENT_ERRORS_PER_PAGE, createReporter, framesOf, routeOf } from './report.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

function distinct(line: number): Error {
  const error = new Error('m');
  error.stack = `Error: m\n    at f (https://x/a.js:${line}:2)`;
  return error;
}

function setup(overrides: { signedIn?: boolean; send?: () => Promise<unknown> } = {}) {
  const send = vi.fn<(payload: ClientErrorPayload) => Promise<unknown>>(overrides.send ?? (() => Promise.resolve()));
  const report = createReporter({
    send,
    signedIn: () => overrides.signedIn ?? true,
    route: () => '/training',
    version: '1.2.3',
  });
  return { send, report };
}

describe('framesOf', () => {
  test('keeps V8 frames only', () => {
    const stack = 'TypeError: secret\nline two\n    at f (https://x/a.js:1:2)\n    at https://x/a.js:3:4';
    expect(framesOf(stack, 'secret\nline two')).toEqual(['    at f (https://x/a.js:1:2)', '    at https://x/a.js:3:4']);
  });

  test('drops a message shaped like frames', () => {
    const message = 'note@desk 10:30:15\n    at home:1:2';
    const stack = `Error: ${message}\n    at f (https://x/a.js:1:2)`;
    expect(framesOf(stack, message)).toEqual(['    at f (https://x/a.js:1:2)']);
  });

  test.each([['1'], ['a'], ['404']])('keeps frames when the message is %s', (message) => {
    const frames = ['    at f (https://x/a.js:1:4041)', '    at g (https://x/a.js:31:4)'];
    expect(framesOf(`Error: ${message}\n${frames.join('\n')}`, message)).toEqual(frames);
  });

  test('keeps Gecko frames when the message is a', () => {
    expect(framesOf('f@https://x/a.js:1:2\n@https://x/a.js:3:4', 'a')).toEqual(['f@https://x/a.js:1:2', '@https://x/a.js:3:4']);
  });

  test('keeps Gecko and WebKit frames', () => {
    expect(framesOf('f@https://x/a.js:1:2\n@https://x/a.js:3:4', '')).toEqual(['f@https://x/a.js:1:2', '@https://x/a.js:3:4']);
  });

  test('of undefined is empty', () => {
    expect(framesOf(undefined, 'm')).toEqual([]);
  });

  test('caps the count and the length of frames', () => {
    const stack = Array.from({ length: 60 }, (_, i) => `    at ${'a'.repeat(600)}:${i}:1`).join('\n');
    const frames = framesOf(stack, '');
    expect(frames).toHaveLength(50);
    expect(frames.every((frame) => frame.length === 500)).toBe(true);
  });
});

describe('routeOf', () => {
  test.each([
    ['#/lesson/L01?tab=words', '/lesson/L01'],
    ['', '/'],
    ['#/training', '/training'],
  ])('%s becomes %s', (hash, route) => {
    expect(routeOf(hash)).toBe(route);
  });
});

describe('createReporter', () => {
  test('sends name, frames, route and version', () => {
    const { send, report } = setup();
    const error = new TypeError('secret');
    error.stack = 'TypeError: secret\n    at f (https://x/a.js:1:2)';
    report(error);
    expect(send).toHaveBeenCalledWith({
      name: 'TypeError',
      frames: ['    at f (https://x/a.js:1:2)'],
      route: '/training',
      version: '1.2.3',
    });
    expect(Object.keys(send.mock.calls[0]?.[0] ?? {})).not.toContain('message');
  });

  test.each([['x'], [undefined]])('reports %s as NonError with no frames', (value) => {
    const { send, report } = setup();
    report(value);
    expect(send).toHaveBeenCalledWith({ name: 'NonError', frames: [], route: '/training', version: '1.2.3' });
  });

  test('survives a custom error with a non-string name and stack', () => {
    const { send, report } = setup();
    const error = Object.assign(new Error('m'), { name: 42, stack: { not: 'a string' } });
    report(error);
    expect(send).toHaveBeenCalledWith({ name: 'Error', frames: [], route: '/training', version: '1.2.3' });
  });

  test('sends a distinct stack once', () => {
    const { send, report } = setup();
    report(distinct(1));
    report(distinct(1));
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('sends at most 5 per page load', () => {
    const { send, report } = setup();
    for (let i = 0; i < 7; i += 1) report(distinct(i));
    expect(CLIENT_ERRORS_PER_PAGE).toBe(5);
    expect(send).toHaveBeenCalledTimes(5);
  });

  test('keeps an error before sign-in in the console', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { send, report } = setup({ signedIn: false });
    report(distinct(1));
    expect(send).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
  });

  test('does not log the message before sign-in', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { report } = setup({ signedIn: false });
    const error = new Error('secret words');
    error.stack = 'Error: secret words\n    at f (https://x/a.js:1:2)';
    report(error);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secret');
  });

  test('swallows a failed send', async () => {
    const { send, report } = setup({ send: () => Promise.reject(new Error('offline')) });
    report(distinct(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
