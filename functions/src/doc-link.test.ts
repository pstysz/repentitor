import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { Expression } from 'firebase-functions/params';
import { onCall } from 'firebase-functions/v2/https';
import { describe, expect, test, vi } from 'vitest';
import { createDrive, docSyncReads, editorOf } from './doc-link.ts';

const documentsGet = vi.hoisted(() => vi.fn());

vi.mock('firebase-functions/v2/https', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-functions/v2/https')>();
  return { ...original, onCall: vi.fn(original.onCall) };
});

vi.mock('@googleapis/docs', () => ({
  auth: { GoogleAuth: vi.fn() },
  docs: vi.fn(() => ({ documents: { get: documentsGet } })),
}));

const onCallCalls = [...vi.mocked(onCall).mock.calls];

const EMAIL = 'learner@example.com';
const TOKEN = 'picker-token';
const DOC_ID = 'doc_1-A';

describe('editorOf', () => {
  test.each(['writer', 'owner'])('accepts a named %s', (role) => {
    expect(editorOf([{ type: 'user', role, emailAddress: EMAIL }], EMAIL)).toBe(true);
  });

  test.each([
    ['anyone', { type: 'anyone', role: 'writer' }],
    ['a domain', { type: 'domain', role: 'writer', emailAddress: EMAIL }],
    ['a group', { type: 'group', role: 'writer', emailAddress: EMAIL }],
    ['a reader', { type: 'user', role: 'reader', emailAddress: EMAIL }],
    ['a commenter', { type: 'user', role: 'commenter', emailAddress: EMAIL }],
    ['another email', { type: 'user', role: 'writer', emailAddress: 'other@example.com' }],
  ])('rejects %s', (_name, permission) => {
    expect(editorOf([permission], EMAIL)).toBe(false);
  });

  test('matches the email case-insensitively', () => {
    expect(editorOf([{ type: 'user', role: 'writer', emailAddress: EMAIL.toUpperCase() }], EMAIL)).toBe(true);
    expect(editorOf([{ type: 'user', role: 'writer', emailAddress: EMAIL }], EMAIL.toUpperCase())).toBe(true);
  });
});

type Reply = { status: number; body?: unknown };

const stubFetch = (...replies: Reply[]) => {
  const queue = [...replies];
  return vi.fn<typeof fetch>(async () => {
    const reply = queue.shift() ?? { status: 500 };
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
};

const requestOf = (fetchImpl: ReturnType<typeof stubFetch>, index: number): { url: URL; authorization: string | null } => {
  const [input, init] = fetchImpl.mock.calls[index] ?? [];
  return { url: new URL(String(input)), authorization: new Headers(init?.headers).get('Authorization') };
};

describe('the Drive adapter', () => {
  test('fileOf reads mimeType, writersCanShare and name with the Picker token', async () => {
    const fetchImpl = stubFetch({
      status: 200,
      body: { mimeType: 'application/vnd.google-apps.document', writersCanShare: false, name: 'Lesson notes' },
    });
    await expect(createDrive(fetchImpl).fileOf(DOC_ID, TOKEN)).resolves.toStrictEqual({
      mimeType: 'application/vnd.google-apps.document',
      writersCanShare: false,
      name: 'Lesson notes',
    });
    const { url, authorization } = requestOf(fetchImpl, 0);
    expect(authorization).toBe(`Bearer ${TOKEN}`);
    expect(`${url.origin}${url.pathname}`).toBe(`https://www.googleapis.com/drive/v3/files/${DOC_ID}`);
    expect(url.searchParams.get('fields')).toBe('mimeType,writersCanShare,name');
    expect(url.searchParams.get('supportsAllDrives')).toBe('true');
  });

  test.each([401, 403, 404])('fileOf maps HTTP %i to NO_ACCESS', async (status) => {
    await expect(createDrive(stubFetch({ status })).fileOf(DOC_ID, TOKEN)).rejects.toMatchObject({ message: 'NO_ACCESS' });
  });

  test('fileOf refuses another failure without the token', async () => {
    const failure = createDrive(stubFetch({ status: 500 })).fileOf(DOC_ID, TOKEN);
    await expect(failure).rejects.toMatchObject({ code: 'internal' });
    await expect(failure).rejects.not.toMatchObject({ message: expect.stringContaining(TOKEN) });
  });

  test('permissionsOf follows nextPageToken with the Picker token', async () => {
    const first = { type: 'anyone', role: 'writer' };
    const second = { type: 'user', role: 'writer', emailAddress: EMAIL };
    const fetchImpl = stubFetch(
      { status: 200, body: { nextPageToken: 'page-2', permissions: [first] } },
      { status: 200, body: { permissions: [second] } },
    );
    await expect(createDrive(fetchImpl).permissionsOf(DOC_ID, TOKEN)).resolves.toStrictEqual([first, second]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const index of [0, 1]) {
      const { url, authorization } = requestOf(fetchImpl, index);
      expect(authorization).toBe(`Bearer ${TOKEN}`);
      expect(`${url.origin}${url.pathname}`).toBe(`https://www.googleapis.com/drive/v3/files/${DOC_ID}/permissions`);
      expect(url.searchParams.get('fields')).toBe('nextPageToken,permissions(type,role,emailAddress)');
      expect(url.searchParams.get('pageSize')).toBe('100');
      expect(url.searchParams.get('supportsAllDrives')).toBe('true');
    }
    expect(requestOf(fetchImpl, 0).url.searchParams.has('pageToken')).toBe(false);
    expect(requestOf(fetchImpl, 1).url.searchParams.get('pageToken')).toBe('page-2');
  });

  test.each([401, 403])('permissionsOf returns HTTP %i as refused', async (status) => {
    await expect(createDrive(stubFetch({ status })).permissionsOf(DOC_ID, TOKEN)).resolves.toBe('refused');
  });

  test('permissionsOf maps HTTP 404 to NO_ACCESS', async () => {
    await expect(createDrive(stubFetch({ status: 404 })).permissionsOf(DOC_ID, TOKEN)).rejects.toMatchObject({ message: 'NO_ACCESS' });
  });
});

describe('docSyncReads', () => {
  const failure = (status: number): Error => Object.assign(new Error(`HTTP ${status}`), { status });

  test('is true when doc-sync reads the Doc', async () => {
    documentsGet.mockResolvedValueOnce({ data: { documentId: DOC_ID } });
    await expect(docSyncReads(DOC_ID)).resolves.toBe(true);
    expect(documentsGet).toHaveBeenLastCalledWith({ documentId: DOC_ID, fields: 'documentId' });
  });

  test.each([403, 404])('is false for HTTP %i', async (status) => {
    documentsGet.mockRejectedValueOnce(failure(status));
    await expect(docSyncReads(DOC_ID)).resolves.toBe(false);
  });

  test.each([429, 500])('rethrows HTTP %i', async (status) => {
    const error = failure(status);
    documentsGet.mockRejectedValueOnce(error);
    await expect(docSyncReads(DOC_ID)).rejects.toBe(error);
  });
});

test('the callable runs as doc-sync with its limits', () => {
  expect(onCallCalls).toContainEqual([
    expect.objectContaining({
      region: FUNCTIONS_REGION,
      timeoutSeconds: 30,
      maxInstances: 2,
      enforceAppCheck: false,
    }),
    expect.any(Function),
  ]);
  const options = onCallCalls.map(([options]) => options as { serviceAccount?: Expression<string> });
  expect(options.map((option) => option.serviceAccount?.toCEL())).toContain('doc-sync@{{ params.PROJECT_ID }}.iam.gserviceaccount.com');
});
