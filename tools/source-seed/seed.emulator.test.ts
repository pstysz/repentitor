import { docLinkKey } from '@repentitor/core/store/ids';
import { accountPath, docLinkPath, learnerPath, lessonPath, platformConfigPath, platformUsagePath, sourcePath } from '@repentitor/core/store/paths';
import { type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { BatchesApi } from '@repentitor/pipeline/batch';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { writeDocLink } from '../../functions/src/doc-link.ts';
import type { DocsApi } from '../../functions/src/grant/read-doc.ts';
import { firestoreGuard } from '../../functions/src/model/guard.ts';
import type { LogWrite } from '../../functions/src/model/log.ts';
import { createSyncRun } from '../../functions/src/sync/run.ts';
import { syncDeps } from '../../functions/src/sync/source.ts';
import homeworkSeed from '../../seed/H01.json' with { type: 'json' };
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import { runSeed } from './run.ts';

const MODEL = 'claude-sonnet-5-5';
const NOW = Date.parse('2026-12-17T12:00:00Z');
const LEARNER = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['music'], openReports: 0, reportSeq: 0 };
const CONFIG: { serviceState: string } & ModelSettings = {
  serviceState: 'normal',
  prices: { [MODEL]: { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 } },
  batchFactor: 0.5,
  limits: { dailyRequests: 200, monthCost: 4, burstPerMinute: 10, weekOneCost: 1, weekOneDays: 7, learnerShare: 40, callTimeoutMs: 300_000 },
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
};
const USAGE = {
  cache_creation: null,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  inference_geo: null,
  input_tokens: 1000,
  output_tokens: 200,
  output_tokens_details: { thinking_tokens: 50 },
  server_tool_use: null,
  service_tier: 'standard',
  speed: null,
};

type DocData = Awaited<ReturnType<DocsApi['documents']['get']>>['data'];
type Data = Record<string, unknown>;

const SECTION_TEXT = 'The quick brown fox jumps over the lazy dog near the old river bank. '.repeat(6);
const LINES = ['# Lesson 1', SECTION_TEXT, '# HOMEWORK 1', SECTION_TEXT];

const documentOf = (lines: string[]): DocData => ({
  title: 'Notes 2026',
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

let app: App;
let db: Firestore;
let counter = 0;

const dataOf = async (path: string): Promise<Data | undefined> => (await db.doc(path).get()).data();

const learnerFixture = async (): Promise<{ uid: string; docId: string; key: string }> => {
  counter += 1;
  const uid = `source-seed-learner-${counter}`;
  const docId = `source-seed-Doc_${counter}`;
  await db.doc(learnerPath(uid)).set(LEARNER);
  await db.doc(lessonPath(uid, 'L01')).set(lessonSeed);
  await db.doc(lessonPath(uid, 'H01')).set(homeworkSeed);
  return { uid, docId, key: await docLinkKey(docId) };
};

const treeOf = async (uid: string, key: string): Promise<unknown> => {
  const sources = await db.collection(`${learnerPath(uid)}/sources`).get();
  return { sources: Object.fromEntries(sources.docs.map((snapshot) => [snapshot.id, snapshot.data()])), docLink: await dataOf(docLinkPath(key)) };
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'source-seed');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

describe('runSeed refusals write nothing', () => {
  test.each([
    [
      'a source with a Doc link',
      'docId',
      async (uid: string, key: string) => void (await db.doc(sourcePath(uid, key)).set({ docId: 'x', sections: {} })),
    ],
    [
      'an existing docLinks entry',
      'docLinks/',
      async (uid: string, key: string) => void (await db.doc(docLinkPath(key)).set({ uid, sourceId: key })),
    ],
    ['another source', 'other-source', async (uid: string) => void (await db.doc(sourcePath(uid, 'other-source')).set({ docId: 'y', sections: {} }))],
  ])('%s', async (_name, expected, arrange) => {
    const { uid, docId, key } = await learnerFixture();
    await arrange(uid, key);
    const before = await treeOf(uid, key);
    const result = await runSeed(db, { uid, docId, dryRun: false });
    expect(result.refusal).toContain(expected);
    expect(result.written).toBe(false);
    expect(await treeOf(uid, key)).toEqual(before);
  });
});

describe('runSeed', () => {
  test('a first run writes a state of legacy per stored lesson and no Doc link', async () => {
    const { uid, docId, key } = await learnerFixture();
    const result = await runSeed(db, { uid, docId, dryRun: false });
    expect(result).toMatchObject({ refusal: null, written: true, added: ['H01', 'L01'], kept: [] });
    expect(await dataOf(sourcePath(uid, key))).toStrictEqual({ sections: { H01: { hash: 'legacy' }, L01: { hash: 'legacy' } } });
    expect(await dataOf(docLinkPath(key))).toBeUndefined();
  });

  test('a second run keeps a stored state and adds the missing one', async () => {
    const { uid, docId, key } = await learnerFixture();
    await db.doc(sourcePath(uid, key)).set({ sections: { L01: { hash: 'kept' } } });
    const result = await runSeed(db, { uid, docId, dryRun: false });
    expect(result).toMatchObject({ refusal: null, written: true, added: ['H01'], kept: ['L01'] });
    expect(await dataOf(sourcePath(uid, key))).toStrictEqual({ sections: { L01: { hash: 'kept' }, H01: { hash: 'legacy' } } });
    const third = await runSeed(db, { uid, docId, dryRun: false });
    expect(third).toMatchObject({ written: false, added: [] });
    expect((await dataOf(sourcePath(uid, key)))?.sections).toStrictEqual({ L01: { hash: 'kept' }, H01: { hash: 'legacy' } });
  });

  test('a dry run returns the planned states, the lesson ids and the docLinks path and writes no source', async () => {
    const { uid, docId, key } = await learnerFixture();
    const result = await runSeed(db, { uid, docId, dryRun: true });
    expect(result).toEqual({
      refusal: null,
      source: sourcePath(uid, key),
      docLink: `docLinks/${key}`,
      lessonIds: ['H01', 'L01'],
      planned: { H01: { hash: 'legacy' }, L01: { hash: 'legacy' } },
      added: ['H01', 'L01'],
      kept: [],
      written: false,
    });
    expect((await db.doc(sourcePath(uid, key)).get()).exists).toBe(false);
  });
});

describe('the seed and the Doc link', () => {
  test('a sync run with trigger link reads legacy as a stored hash and sends each seeded section as changed', async () => {
    const { uid, docId, key } = await learnerFixture();
    await db.doc(accountPath(uid)).set({ timezone: 'Europe/Berlin' });
    await db.doc(platformConfigPath()).set(CONFIG);
    await db.doc(platformUsagePath()).delete();
    await runSeed(db, { uid, docId, dryRun: false });
    await writeDocLink(db, uid, docId, 'Notes 2026');

    let submitted: string[] = [];
    const batches = {
      create: vi.fn(async (body: { requests: { custom_id: string }[] }) => {
        submitted = body.requests.map(({ custom_id }) => custom_id);
        return { id: 'msgbatch_1' };
      }),
      retrieve: vi.fn(async () => ({
        id: 'msgbatch_1',
        processing_status: 'ended',
        created_at: new Date(NOW - 60_000).toISOString(),
        ended_at: new Date(NOW).toISOString(),
      })),
      results: vi.fn(async () =>
        (async function* () {
          for (const custom_id of submitted) {
            const message = {
              id: 'msg_1',
              type: 'message',
              role: 'assistant',
              content: [{ type: 'text', text: JSON.stringify(lessonSeed) }],
              stop_reason: 'end_turn',
              stop_details: null,
              usage: USAGE,
            };
            yield { custom_id, result: { type: 'succeeded', message } };
          }
        })(),
      ),
    };
    const model = { countTokens: vi.fn(async (_params: unknown) => ({ input_tokens: 1234 })), batches };
    const writes: Parameters<LogWrite>[0][] = [];
    const storedLessons = vi.fn();
    const deps = syncDeps(db, {
      doc: { grantToken: async () => 'access-token', docs: () => ({ documents: { get: async () => ({ data: documentOf(LINES) }) } }) },
      sdk: () => ({ messages: model }) as unknown as ReturnType<Parameters<typeof syncDeps>[1]['sdk']>,
      isAdmin: async () => false,
    });
    const run = createSyncRun({
      ...deps,
      messages: () => model as unknown as MessagesApi,
      batches: () => batches as unknown as BatchesApi,
      guard: ({ limits, admin }) => firestoreGuard({ db, limits, admin, now: () => NOW, creationTime: async () => NOW - 86_400_000 }),
      level: async () => undefined,
      store: (runKey) => {
        const store = deps.store(runKey);
        return {
          ...store,
          storedLessons: (ids) => {
            storedLessons(ids);
            return store.storedLessons(ids);
          },
        };
      },
      write: (entry) => {
        writes.push(entry);
      },
    });

    await run({ uid, sourceId: key, trigger: 'link' });

    expect(writes.filter((entry) => entry.message === 'syncError')).toStrictEqual([]);
    expect(storedLessons).toHaveBeenCalledWith(['L01', 'H01']);
    const [line] = writes.filter((entry) => entry.message === 'syncRun');
    expect(line).toMatchObject({ firstImport: false, result: 'ok' });
    expect(line?.sent.toSorted()).toStrictEqual(['H01', 'L01']);
    const sections = (await dataOf(sourcePath(uid, key)))?.sections as Record<string, { hash: string }>;
    expect(Object.values(sections).map(({ hash }) => hash)).not.toContain('legacy');
  });
});
