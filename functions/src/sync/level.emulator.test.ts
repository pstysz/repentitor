import type { docs_v1 } from '@googleapis/docs';
import { accountPath, learnerPath, platformConfigPath, platformUsagePath, sourcePath, usagePath } from '@repentitor/core/store/paths';
import { type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { firestoreGuard } from '../model/guard.ts';
import { createLevelRun } from './level.ts';
import { createSyncRun } from './run.ts';
import { syncDeps } from './source.ts';

const UID = 'sync-level-learner';
const SOURCE = 'sync-level-source';
const SCHEDULED = { uid: UID, sourceId: SOURCE, trigger: 'schedule' };
const MODEL = 'claude-sonnet-5-5';
const CREATED = Date.now() - 86_400_000;
const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# Lesson 3', 'cherry'];
const LEARNER = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['music'], openReports: 0, reportSeq: 0 };
const ANSWER = { level: 'B2', reason: 'The learner writes complex sentences.' };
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
const config = (weekOneCost: number) =>
  ({
    serviceState: 'normal',
    prices: { [MODEL]: { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 } },
    batchFactor: 0.5,
    limits: { dailyRequests: 200, monthCost: 4, burstPerMinute: 10, weekOneCost, weekOneDays: 7, learnerShare: 40, callTimeoutMs: 300_000 },
    taskClasses: Object.fromEntries(
      TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'low', maxTokens: 2048 }]),
    ) as ModelSettings['taskClasses'],
  }) satisfies { serviceState: string } & ModelSettings;

const message = (text: string) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: USAGE,
});

const documentOf = (lines: string[]): docs_v1.Schema$Document => ({
  title: 'Notes 2026',
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

let app: App;
let db: Firestore;

const read = async (path: string) => (await db.doc(path).get()).data();

const harness = () => {
  const writes: LogEntry[] = [];
  let submitted: string[] = [];
  const model = {
    countTokens: vi.fn(async (_params: unknown) => ({ input_tokens: 1234 })),
    stream: vi.fn((_params: unknown, _options?: unknown) => ({
      finalMessage: async () => message(JSON.stringify(ANSWER)),
      on: () => undefined,
      currentMessage: undefined,
    })),
    batches: {
      create: vi.fn(async (body: { requests: { custom_id: string }[] }) => {
        submitted = body.requests.map(({ custom_id }) => custom_id);
        return { id: 'msgbatch_1' };
      }),
      retrieve: vi.fn(async () => ({
        id: 'msgbatch_1',
        processing_status: 'ended',
        created_at: new Date(Date.now() - 60_000).toISOString(),
        ended_at: new Date().toISOString(),
      })),
      results: vi.fn(async () =>
        (async function* () {
          for (const custom_id of submitted) yield { custom_id, result: { type: 'succeeded', message: message(JSON.stringify(lessonSeed)) } };
        })(),
      ),
    },
  };
  const api = model as unknown as MessagesApi;
  const deps = syncDeps(db, {
    doc: { grantToken: async () => 'access-token', docs: () => ({ documents: { get: async () => ({ data: documentOf(LINES) }) } }) },
    sdk: () => ({ messages: api }) as unknown as ReturnType<Parameters<typeof syncDeps>[1]['sdk']>,
    isAdmin: async () => false,
  });
  const creationTime = async () => CREATED;
  const run = createSyncRun({
    ...deps,
    guard: ({ limits, admin }) => firestoreGuard({ db, limits, admin, creationTime }),
    level: createLevelRun({ db, messages: () => api, allowlist: [MODEL], creationTime }),
    write: (entry) => {
      writes.push(entry);
    },
  });
  return { run, model, lines: (name: string) => writes.filter((entry) => entry.message === name) };
};

const reset = async (): Promise<void> => {
  await db.recursiveDelete(db.collection(`${learnerPath(UID)}/sources`));
  await db.recursiveDelete(db.collection(`${learnerPath(UID)}/lessons`));
  await Promise.all([
    db.doc(learnerPath(UID)).delete(),
    db.doc(accountPath(UID)).delete(),
    db.doc(usagePath(UID)).delete(),
    db.doc(platformUsagePath()).delete(),
    db.doc(platformConfigPath()).delete(),
  ]);
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-level');
  db = getFirestore(app);
});

beforeEach(async () => {
  await reset();
  await db.doc(learnerPath(UID)).set(LEARNER);
  await db.doc(accountPath(UID)).set({ timezone: 'Europe/Berlin' });
  await db.doc(sourcePath(UID, SOURCE)).set({ docId: 'sync-level-Doc_1', sections: {} });
});

afterAll(async () => {
  await reset();
  await deleteApp(app);
});

describe('the level suggestion after a first import', () => {
  test('a first import writes the lessons and levelSuggestion and leaves level unchanged', async () => {
    await db.doc(platformConfigPath()).set(config(1));
    const h = harness();
    await h.run(SCHEDULED);
    const lessons = await db.collection(`${learnerPath(UID)}/lessons`).get();
    expect(lessons.docs.map((doc) => doc.id).sort()).toStrictEqual(['L01', 'L02', 'L03']);
    expect(await read(learnerPath(UID))).toStrictEqual({ ...LEARNER, levelSuggestion: { ...ANSWER, at: expect.any(Timestamp) } });
    expect(h.model.stream).toHaveBeenCalledTimes(1);
    expect(h.lines('modelCall').filter((line) => line.taskClass === 'level')).toHaveLength(1);
    expect(h.lines('syncError')).toStrictEqual([]);
  });

  test('a refused reservation skips the suggestion', async () => {
    await db.doc(platformConfigPath()).set(config(0.000001));
    const h = harness();
    await h.run(SCHEDULED);
    const lessons = await db.collection(`${learnerPath(UID)}/lessons`).get();
    expect(lessons.size).toBe(3);
    expect(await read(learnerPath(UID))).toStrictEqual(LEARNER);
    expect(h.lines('modelCallRejected')).toMatchObject([{ taskClass: 'level', reason: 'weekOne' }]);
    expect(h.model.stream).not.toHaveBeenCalled();
    expect(h.lines('syncError')).toStrictEqual([]);
  });
});
