import { describe, expect, test, vi } from 'vitest';
import { createLiveCommitAt } from './live.ts';

const COMMIT_AT = Date.parse('2026-12-21T17:26:58+01:00');

const stub = (status: number, body: unknown) => {
  const fetchStub = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  return { calls: fetchStub.mock.calls, fetch: fetchStub as unknown as typeof fetch };
};

describe('Shipped fix: the commit time of the live version', () => {
  test('reads version.json of the Hosting site of the project and returns commitAt', async () => {
    const { calls, fetch } = stub(200, { version: '0.13.1', commitAt: COMMIT_AT });
    expect(await createLiveCommitAt({ fetch, project: 'demo-project' })()).toBe(COMMIT_AT);
    expect(calls.map(([url]) => String(url))).toStrictEqual(['https://demo-project.web.app/version.json']);
  });

  test('each call reads the live file again', async () => {
    const { calls, fetch } = stub(200, { commitAt: COMMIT_AT });
    const commitAt = createLiveCommitAt({ fetch, project: 'demo-project' });
    await commitAt();
    await commitAt();
    expect(calls).toHaveLength(2);
  });

  test.each([404, 500])('an HTTP %i answer throws with the status', async (status) => {
    const { fetch } = stub(status, { commitAt: COMMIT_AT });
    await expect(createLiveCommitAt({ fetch, project: 'demo-project' })()).rejects.toThrow(String(status));
  });

  test.each([
    ['a missing field', { version: '0.13.1' }],
    ['a string', { commitAt: String(COMMIT_AT) }],
    ['zero', { commitAt: 0 }],
    ['a negative number', { commitAt: -1 }],
    ['a fraction', { commitAt: COMMIT_AT + 0.5 }],
    ['a null body', null],
  ])('%s throws', async (_name, body) => {
    const { fetch } = stub(200, body);
    await expect(createLiveCommitAt({ fetch, project: 'demo-project' })()).rejects.toThrow('commitAt');
  });

  test('the call carries a timeout signal of 10 s', async () => {
    const { signal } = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(signal);
    const { calls, fetch } = stub(200, { commitAt: COMMIT_AT });
    await createLiveCommitAt({ fetch, project: 'demo-project' })();
    const limits = [...timeout.mock.calls];
    timeout.mockRestore();

    expect(limits).toStrictEqual([[10_000]]);
    expect(calls[0]?.[1]?.signal).toBe(signal);
  });
});
