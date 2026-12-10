import { describe, expect, test, vi } from 'vitest';
import { docsFor, readDoc } from './read-doc.ts';

const UID = 'reader';
const DOC_ID = 'doc_1-A';
const ACCESS = 'grant-access-token';
const DOCUMENT = { documentId: DOC_ID, title: 'Lesson notes', body: { content: [] } };

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

const setup = (get: (params: Record<string, unknown>) => Promise<{ data: typeof DOCUMENT }>, token: string | 'none' | 'refused' = ACCESS) => {
  const grantToken = vi.fn(async () => token);
  const tokens: string[] = [];
  const docs = vi.fn((accessToken: string) => {
    tokens.push(accessToken);
    return { documents: { get: vi.fn(get) } };
  });
  return { grantToken, docs, tokens, read: () => readDoc({ grantToken, docs }, UID, DOC_ID) };
};

describe('readDoc', () => {
  test('returns the document read with the grant access token', async () => {
    const { grantToken, tokens, docs, read } = setup(async () => ({ data: DOCUMENT }));
    await expect(read()).resolves.toStrictEqual({ document: DOCUMENT });
    expect(grantToken).toHaveBeenCalledExactlyOnceWith(UID);
    expect(docs).toHaveBeenCalledOnce();
    expect(tokens).toStrictEqual([ACCESS]);
  });

  test('asks for the Doc without suggestions', async () => {
    const get = vi.fn(async (_params: Record<string, unknown>) => ({ data: DOCUMENT }));
    await readDoc({ grantToken: async () => ACCESS, docs: () => ({ documents: { get } }) }, UID, DOC_ID);
    expect(get).toHaveBeenCalledExactlyOnceWith({ documentId: DOC_ID, suggestionsViewMode: 'PREVIEW_WITHOUT_SUGGESTIONS' });
  });

  test.each([403, 404])('returns HTTP %i as a status', async (status) => {
    const { read } = setup(async () => {
      throw httpError(status);
    });
    await expect(read()).resolves.toStrictEqual({ status });
  });

  test.each(['none', 'refused'] as const)('returns 401 without a Docs call when the grant is %s', async (grant) => {
    const { docs, read } = setup(async () => ({ data: DOCUMENT }), grant);
    await expect(read()).resolves.toStrictEqual({ status: 401 });
    expect(docs).not.toHaveBeenCalled();
  });

  test.each([
    ['a network error', new Error('socket hang up')],
    ['an error with a non-numeric status', Object.assign(new Error('odd'), { response: { status: 'x' } })],
  ])('rethrows %s', async (_name, error) => {
    const { read } = setup(async () => {
      throw error;
    });
    await expect(read()).rejects.toBe(error);
  });
});

test('docsFor builds a Docs client that carries the access token', () => {
  expect(docsFor(ACCESS).documents.get).toBeTypeOf('function');
});
