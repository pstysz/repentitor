import type { docs_v1 } from '@googleapis/docs';
import { hashSection } from '@repentitor/core/lesson/hash';
import type { SyncTask } from '@repentitor/core/platform/sync-task';
import {
  accountPath,
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformHealthPath,
  platformUsagePath,
  sourcePath,
  syncFailurePath,
  usagePath,
} from '@repentitor/core/store/paths';
import { type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { BatchRecord } from '@repentitor/pipeline/run';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { firestoreGuard } from '../model/guard.ts';
import { createSyncRun } from './run.ts';
import { syncDeps } from './source.ts';

const UID = 'batch-doc-learner';
const SOURCE = 'batch-doc-source';
const MODEL = 'claude-sonnet-5-5';
const DAY = 86_400_000;
const RESERVATION = 'run-1-L01';
const LINES = ['# Lesson 1', 'apple'];
const DUPLICATE = ['# Lesson 1', 'apple', '# Lesson 1', 'pear'];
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
const COST = ((1000 * 3 + 200 * 15) / 1e6) * 0.5;
const CONFIG: { serviceState: string } & ModelSettings = {
  serviceState: 'normal',
  prices: { [MODEL]: { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 } },
  batchFactor: 0.5,
  limits: {
    dailyRequests: 200,
    monthCost: 4,
    burstPerMinute: 10,
    weekOneCost: 1,
    weekOneDays: 7,
    learnerShare: 40,
    callTimeoutMs: 300_000,
    importPool: 5,
  },
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
};

type Current = { cost: number; reservations: Record<string, unknown>; importPool?: { cost: number } };

const documentOf = (lines: string[]): docs_v1.Schema$Document => ({
  title: 'Notes 2026',
  body: { content: lines.map((line) => ({ paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} } })) },
});

let app: App;
let db: Firestore;

const reset = async (): Promise<void> => {
  await db.recursiveDelete(db.doc(learnerPath(UID)));
  await Promise.all(
    [accountPath(UID), platformConfigPath(), usagePath(UID), platformUsagePath(), platformHealthPath(), syncFailurePath(UID)].map((path) =>
      db.doc(path).delete(),
    ),
  );
};

const bookedOf = async () => {
  const learner: Current = (await db.doc(usagePath(UID)).get()).get('current');
  const platform: Current = (await db.doc(platformUsagePath()).get()).get('current');
  return {
    learner: { cost: learner.cost, reservations: Object.keys(learner.reservations) },
    platform: { cost: platform.cost, pool: platform.importPool?.cost, reservations: Object.values(platform.reservations) },
  };
};
const settledAt = (cost: number): Awaited<ReturnType<typeof bookedOf>> => ({
  learner: { cost, reservations: [] },
  platform: { cost, pool: cost, reservations: [] },
});
const OPEN = {
  learner: { cost: 0, reservations: [RESERVATION] },
  platform: { cost: 0, pool: 0, reservations: [{ maxCost: 0.25, at: expect.any(Number), batch: true, pool: true }] },
};
const sourceOf = async (): Promise<Record<string, unknown> | undefined> => (await db.doc(sourcePath(UID, SOURCE)).get()).data();

const seed = async (ageMs: number, sync?: Record<string, unknown>): Promise<BatchRecord> => {
  await firestoreGuard({ db, limits: CONFIG.limits, creationTime: async () => Date.now() }).reserve({
    learner: UID,
    budget: 'firstImport',
    entries: [{ id: RESERVATION, model: MODEL, batch: true, maxCost: 0.25 }],
    counts: { daily: 1, burst: 0 },
  });
  const batch: BatchRecord = {
    runId: 'run-1',
    batchId: 'batch-1',
    model: MODEL,
    promptVersion: 1,
    submittedAt: new Date(Date.now() - ageMs).toISOString(),
    sections: {
      L01: {
        hash: await hashSection('# Lesson 1\napple'),
        fields: { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 },
        change: 'new',
      },
    },
  };
  await db
    .doc(sourcePath(UID, SOURCE))
    .set({ docId: 'batch-doc-Doc_1', sections: {}, firstImport: true, batch, ...(sync === undefined ? {} : { sync }) });
  return batch;
};

const harness = (lines: string[], status: 'ended' | 'in_progress' = 'ended') => {
  const writes: LogEntry[] = [];
  const docsGet = vi.fn(async () => ({ data: documentOf(lines) }));
  const batches = {
    create: vi.fn(),
    list: vi.fn(),
    retrieve: vi.fn(async () => ({
      id: 'batch-1',
      processing_status: status,
      created_at: new Date(Date.now() - 120_000).toISOString(),
      ended_at: status === 'ended' ? new Date(Date.now() - 60_000).toISOString() : null,
    })),
    results: vi.fn(async () =>
      (async function* () {
        const message = {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: JSON.stringify(lessonSeed) }],
          stop_reason: 'end_turn',
          stop_details: null,
          usage: USAGE,
        };
        yield { custom_id: 'L01', result: { type: 'succeeded', message } };
      })(),
    ),
  };
  const model = { countTokens: vi.fn(), stream: vi.fn(), batches };
  const deps = syncDeps(db, {
    doc: { grantToken: async () => 'access-token', docs: () => ({ documents: { get: docsGet } }) },
    sdk: () => ({ messages: model }) as unknown as ReturnType<Parameters<typeof syncDeps>[1]['sdk']>,
    isAdmin: async () => false,
  });
  const run = (trigger: SyncTask['trigger'] = 'refresh'): Promise<void> =>
    createSyncRun({
      ...deps,
      level: async () => undefined,
      write: (entry) => {
        writes.push(entry);
      },
    })({ uid: UID, sourceId: SOURCE, trigger });
  return { run, docsGet, batches, lines: (name: string) => writes.filter((entry) => entry.message === name) };
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'batch-doc');
  db = getFirestore(app);
});

beforeEach(async () => {
  await reset();
  await db.doc(learnerPath(UID)).set({ displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: [], openReports: 0, reportSeq: 0 });
  await db.doc(accountPath(UID)).set({ timezone: 'Europe/Berlin' });
  await db.doc(platformConfigPath()).set(CONFIG);
});

afterAll(async () => {
  await reset();
  await deleteApp(app);
});

describe('a batch older than the result retention', () => {
  test.each([
    ['is read', LINES],
    ['has a duplicate heading', DUPLICATE],
  ])('is dropped with its reservation when the Doc %s', async (_name, lines) => {
    await seed(40 * DAY);
    expect(await bookedOf()).toStrictEqual(OPEN);

    await harness(lines).run();

    expect(await bookedOf()).toStrictEqual(settledAt(0));
    expect(await sourceOf()).not.toHaveProperty('batch');
  });
});

describe('an ended open batch of a source whose Doc read fails', () => {
  test('is settled once at the cost of its results and stays on the source', async () => {
    const batch = await seed(DAY);
    const h = harness(DUPLICATE);

    await h.run();

    expect(await bookedOf()).toStrictEqual(settledAt(COST));
    const source = await sourceOf();
    expect(source?.batch).toStrictEqual(batch);
    expect(source?.sections).toStrictEqual({});
    expect(source?.sync).toMatchObject({ result: 'failed', cause: 'duplicateHeadings', failedRuns: 1 });
    expect(h.batches.retrieve).toHaveBeenCalledExactlyOnceWith('batch-1');
    expect(h.lines('syncError')).toStrictEqual([]);
    expect(h.lines('modelCall')).toStrictEqual([]);
  });

  test('gives its lessons to a later run that reads the Doc and books no further cost', async () => {
    await seed(DAY);
    await harness(DUPLICATE).run();
    const h = harness(LINES);

    await h.run();

    expect((await db.doc(lessonPath(UID, 'L01')).get()).data()).toMatchObject({ id: 'L01', number: 1, title: 'Lesson 1' });
    const source = await sourceOf();
    expect(source).not.toHaveProperty('batch');
    expect(source?.sections).toStrictEqual({ L01: { hash: await hashSection('# Lesson 1\napple') } });
    expect(source?.sync).toMatchObject({ result: 'ok', failedRuns: 0 });
    expect(await bookedOf()).toStrictEqual(settledAt(COST));
    expect(h.lines('syncError')).toStrictEqual([]);
    expect(h.lines('modelCall')).toMatchObject([{ costUsd: COST, result: 'ok' }]);
  });
});

describe('an open batch that has not ended', () => {
  test('keeps its reservation and its record when the Doc read fails', async () => {
    const batch = await seed(DAY);
    const h = harness(DUPLICATE, 'in_progress');

    await h.run();

    expect(await bookedOf()).toStrictEqual(OPEN);
    expect((await sourceOf())?.batch).toStrictEqual(batch);
    expect(h.batches.retrieve).toHaveBeenCalledOnce();
    expect(h.batches.results).not.toHaveBeenCalled();
  });
});

describe('a paused source with an ended open batch', () => {
  test('a schedule task settles the batch at its cost, reads no Doc and leaves the source as it was', async () => {
    await seed(DAY, { failedRuns: 3, paused: true, result: 'failed', cause: 'duplicateHeadings' });
    const before = await sourceOf();
    const h = harness(LINES);

    await h.run('schedule');

    expect(await bookedOf()).toStrictEqual(settledAt(COST));
    expect(h.docsGet).not.toHaveBeenCalled();
    expect(await sourceOf()).toStrictEqual(before);
    expect(h.lines('syncSkipped')).toMatchObject([{ reason: 'paused' }]);
    expect(h.lines('syncError')).toStrictEqual([]);
  });
});
