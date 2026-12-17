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
import type { BatchesApi } from '@repentitor/pipeline/batch';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { type AdminRequest, createAdminHandler } from '../admin/action.ts';
import { unlinkSourceDefinition } from '../admin/unlink-source.ts';
import { firestoreGuard } from '../model/guard.ts';
import { createSyncRun, type SyncRunDeps } from './run.ts';
import { createSyncSchedule } from './schedule.ts';
import { syncDeps } from './source.ts';

const UID = 'sync-source-learner';
const SOURCE = 'sync-source-source';
const TASK = { uid: UID, sourceId: SOURCE, trigger: 'refresh' };
const SCHEDULED = { ...TASK, trigger: 'schedule' };
const MODEL = 'claude-sonnet-5-5';
const TIMEOUT_MS = 1_800_000;
const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# Lesson 3', 'cherry'];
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
let sections: Record<string, { hash: string }>;

const dataOf = async (path: string): Promise<Record<string, unknown> | undefined> => (await db.doc(path).get()).data();

const harness = (lines: string[] = LINES, overrides: Partial<SyncRunDeps> = {}) => {
  const writes: LogEntry[] = [];
  const model = { countTokens: vi.fn(), stream: vi.fn(), batches: { create: vi.fn(), retrieve: vi.fn(), results: vi.fn(), list: vi.fn() } };
  const docsGet = vi.fn(async () => ({ data: documentOf(lines) }));
  const storedLessons = vi.fn();
  const deps = syncDeps(db, {
    doc: { grantToken: async () => 'access-token', docs: () => ({ documents: { get: docsGet } }) },
    sdk: () => ({ messages: model }) as unknown as ReturnType<Parameters<typeof syncDeps>[1]['sdk']>,
    isAdmin: async () => false,
  });
  const run = createSyncRun({
    ...deps,
    ...overrides,
    store: (key) => {
      const store = deps.store(key);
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
  return { run, writes, model, docsGet, storedLessons, lines: (name: string) => writes.filter((entry) => entry.message === name) };
};

const reset = async (): Promise<void> => {
  for (const name of ['sources', 'lessons']) {
    const docs = await db.collection(`${learnerPath(UID)}/${name}`).get();
    await Promise.all(docs.docs.map((snapshot) => snapshot.ref.delete()));
  }
  await Promise.all([
    db.doc(learnerPath(UID)).delete(),
    db.doc(accountPath(UID)).delete(),
    db.doc(platformConfigPath()).delete(),
    db.doc(syncFailurePath(UID)).delete(),
    db.doc(usagePath(UID)).delete(),
    db.doc(platformUsagePath()).delete(),
    db.doc(platformHealthPath()).delete(),
  ]);
};

beforeAll(async () => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-source');
  db = getFirestore(app);
  sections = {
    L01: { hash: await hashSection('# Lesson 1\napple') },
    L02: { hash: await hashSection('# Lesson 2\nbanana') },
    L03: { hash: await hashSection('# Lesson 3\ncherry') },
  };
});

beforeEach(async () => {
  await reset();
  await db.doc(learnerPath(UID)).set(LEARNER);
  await db.doc(accountPath(UID)).set({ timezone: 'Europe/Berlin' });
  await db.doc(platformConfigPath()).set(CONFIG);
  await db.doc(sourcePath(UID, SOURCE)).set({ docId: 'sync-source-Doc_1', sections });
  await Promise.all(['L01', 'L02', 'L03'].map((id) => db.doc(lessonPath(UID, id)).set({ ...lessonSeed, id, number: Number(id.slice(1)) })));
});

afterAll(async () => {
  await reset();
  await deleteApp(app);
});

describe('syncSource', () => {
  test('a held lease exits with leased and reads no stored lesson and no Doc', async () => {
    const lease = { runId: 'other-run', at: Date.now() - 1000 };
    await db.doc(sourcePath(UID, SOURCE)).update({ lease });
    const h = harness(['# Lesson 1', 'apple', '# Lesson 2', 'blueberry', '# Lesson 3', 'cherry']);
    await h.run(TASK);
    expect(h.writes).toStrictEqual([{ severity: 'INFO', message: 'syncSkipped', ...TASK, reason: 'leased' }]);
    expect(h.storedLessons).not.toHaveBeenCalled();
    expect(h.docsGet).not.toHaveBeenCalled();
    expect((await dataOf(sourcePath(UID, SOURCE)))?.lease).toStrictEqual(lease);
  });

  test('an expired lease is taken, the run finishes and removes it', async () => {
    await db.doc(sourcePath(UID, SOURCE)).update({ lease: { runId: 'other-run', at: Date.now() - TIMEOUT_MS - 1 } });
    const h = harness();
    await h.run(TASK);
    const source = await dataOf(sourcePath(UID, SOURCE));
    expect(source?.lease).toBeUndefined();
    expect(source?.sync).toMatchObject({ title: 'Notes 2026', result: 'noChanges', sections: { inDoc: 3, withLesson: 3 } });
    expect(h.lines('syncRun')).toMatchObject([{ ...TASK, result: 'noChanges', sent: [], batch: 'none' }]);
    expect(h.model.stream).not.toHaveBeenCalled();
  });

  test.each([
    ['noLearner', () => db.doc(learnerPath(UID)).delete()],
    ['serviceState', () => db.doc(platformConfigPath()).set({ ...CONFIG, serviceState: 'maintenance' })],
  ])('exits with %s and leaves the source alone', async (reason, arrange) => {
    await arrange();
    const h = harness();
    await h.run(TASK);
    expect(h.writes).toStrictEqual([{ severity: 'INFO', message: 'syncSkipped', ...TASK, reason }]);
    expect(await dataOf(sourcePath(UID, SOURCE))).toStrictEqual({ docId: 'sync-source-Doc_1', sections });
  });

  test('a section absent from the Doc keeps its lesson and gets missing', async () => {
    const h = harness(LINES.slice(0, 4));
    await h.run(TASK);
    const source = await dataOf(sourcePath(UID, SOURCE));
    expect(source?.sections).toStrictEqual({ ...sections, L03: { ...sections.L03, missing: true } });
    expect(source?.sync).toMatchObject({ result: 'noChanges', sections: { inDoc: 2, withLesson: 2 } });
    expect(await dataOf(lessonPath(UID, 'L03'))).toMatchObject({ id: 'L03' });
  });

  test('a schedule task of a paused source exits with paused, reads no Doc and writes nothing', async () => {
    const sync = { failedRuns: 3, paused: true, pausedAt: Timestamp.fromMillis(Date.now()) };
    await db.doc(sourcePath(UID, SOURCE)).update({ sync });
    const h = harness();
    await h.run(SCHEDULED);
    expect(h.writes).toStrictEqual([{ severity: 'INFO', message: 'syncSkipped', ...SCHEDULED, reason: 'paused' }]);
    expect(h.docsGet).not.toHaveBeenCalled();
    expect(await dataOf(sourcePath(UID, SOURCE))).toStrictEqual({ docId: 'sync-source-Doc_1', sections, sync });
    expect(await dataOf(syncFailurePath(UID))).toBeUndefined();
  });

  test('three failed schedule runs write the mirror and pause, the next task exits and a refresh that succeeds clears both', async () => {
    const failed = Array.from({ length: 3 }, () => harness([]));
    for (const h of failed) await h.run(SCHEDULED);
    expect(failed.flatMap((h) => h.lines('syncPaused'))).toStrictEqual([
      { severity: 'WARNING', message: 'syncPaused', uid: UID, sourceId: SOURCE, failedRuns: 3 },
    ]);
    expect((await dataOf(sourcePath(UID, SOURCE)))?.sync).toMatchObject({ result: 'failed', cause: 'emptyBody', failedRuns: 3, paused: true });
    expect(await dataOf(syncFailurePath(UID))).toStrictEqual({
      sources: { [SOURCE]: { cause: 'emptyBody', failedRuns: 3, paused: true, at: expect.anything(), held: {} } },
    });

    const skipped = harness();
    await skipped.run(SCHEDULED);
    expect(skipped.lines('syncSkipped')).toMatchObject([{ reason: 'paused' }]);
    expect(skipped.docsGet).not.toHaveBeenCalled();

    const refreshed = harness();
    await refreshed.run(TASK);
    expect(refreshed.lines('syncRun')).toMatchObject([{ result: 'noChanges' }]);
    const sync = (await dataOf(sourcePath(UID, SOURCE)))?.sync as Record<string, unknown>;
    expect(sync.failedRuns).toBe(0);
    expect(sync).not.toHaveProperty('paused');
    expect(await dataOf(syncFailurePath(UID))).toBeUndefined();
  });

  test('an invalid payload writes one syncError line and nothing else', async () => {
    const h = harness();
    await h.run({ uid: UID });
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0]).toMatchObject({ severity: 'ERROR', message: 'syncError' });
    expect(h.docsGet).not.toHaveBeenCalled();
    expect(await dataOf(sourcePath(UID, SOURCE))).toStrictEqual({ docId: 'sync-source-Doc_1', sections });
  });
});

describe('a paused source that holds a moved id', () => {
  const NOW = Date.parse('2026-12-10T12:00:00+01:00');
  const HOUR_MS = 3_600_000;
  const HOLDER = 'sync-source-holder';
  const MOVED = ['# Lesson 2', 'banana'];
  const pausedFor = (hours: number) => ({ failedRuns: 3, paused: true, pausedAt: Timestamp.fromMillis(NOW - hours * HOUR_MS) });
  const taskOf = (sourceId: string, trigger: SyncTask['trigger']): SyncTask => ({ uid: UID, sourceId, trigger });
  const sectionsOf = async (sourceId: string): Promise<unknown> => (await dataOf(sourcePath(UID, sourceId)))?.sections;
  const syncOf = async (sourceId: string): Promise<Record<string, unknown>> =>
    (await dataOf(sourcePath(UID, sourceId)))?.sync as Record<string, unknown>;
  const gone = (status: number) => harness(LINES, { now: () => NOW, readDoc: async () => ({ status }) });
  const quiet = (lines: string[]) => harness(lines, { now: () => NOW });

  beforeEach(async () => {
    await db.doc(sourcePath(UID, SOURCE)).set({ docId: 'sync-source-Doc_1', sections: { L02: sections.L02 }, sync: pausedFor(25) });
    await db.doc(sourcePath(UID, HOLDER)).set({ docId: 'sync-source-Doc_2', sections: { L02: { inOtherSource: true } } });
  });

  test('a probe that finds the Doc gone frees the id and the other source takes it without a model call', async () => {
    const lesson = await dataOf(lessonPath(UID, 'L02'));
    const probe = gone(404);
    await probe.run(SCHEDULED);
    expect(probe.lines('syncRun')).toMatchObject([{ result: 'failed', cause: 'readError' }]);
    expect(await sectionsOf(SOURCE)).toStrictEqual({ L02: { ...sections.L02, missing: true } });

    const other = quiet(MOVED);
    await other.run(taskOf(HOLDER, 'refresh'));
    expect(await sectionsOf(HOLDER)).toStrictEqual({ L02: sections.L02 });
    expect(other.model.stream).not.toHaveBeenCalled();
    expect(await dataOf(lessonPath(UID, 'L02'))).toStrictEqual(lesson);

    const back = quiet(MOVED);
    await back.run(taskOf(SOURCE, 'refresh'));
    expect(await sectionsOf(SOURCE)).toStrictEqual({ L02: { inOtherSource: true } });
    expect(await sectionsOf(HOLDER)).toStrictEqual({ L02: sections.L02 });
  });

  test('a probe that meets a 503 frees nothing, restarts the hold and the other source keeps its mark', async () => {
    const probe = gone(503);
    await probe.run(SCHEDULED);
    expect(await sectionsOf(SOURCE)).toStrictEqual({ L02: sections.L02 });
    const pausedAt = (await syncOf(SOURCE)).pausedAt as Timestamp;
    expect(pausedAt.toMillis()).toBeGreaterThan(NOW - 25 * HOUR_MS);
    expect(Math.abs(pausedAt.toMillis() - Date.now())).toBeLessThan(60_000);

    const other = quiet(MOVED);
    await other.run(taskOf(HOLDER, 'refresh'));
    expect(await sectionsOf(HOLDER)).toStrictEqual({ L02: { inOtherSource: true } });
  });

  test('a schedule task within the hold exits with paused and reads no Doc', async () => {
    const data = { docId: 'sync-source-Doc_1', sections: { L02: sections.L02 }, sync: pausedFor(1) };
    await db.doc(sourcePath(UID, SOURCE)).set(data);
    const h = quiet(LINES);
    await h.run(SCHEDULED);
    expect(h.lines('syncSkipped')).toMatchObject([{ reason: 'paused' }]);
    expect(h.docsGet).not.toHaveBeenCalled();
    expect(await dataOf(sourcePath(UID, SOURCE))).toStrictEqual(data);
  });

  test('a probe that reads the Doc returns the source to the schedule and marks the moved section missing', async () => {
    await db.doc(sourcePath(UID, SOURCE)).set({ docId: 'sync-source-Doc_1', sections, sync: pausedFor(25) });
    const h = quiet(['# Lesson 1', 'apple', '# Lesson 3', 'cherry']);
    await h.run(SCHEDULED);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'noChanges' }]);
    expect(await sectionsOf(SOURCE)).toStrictEqual({ ...sections, L02: { ...sections.L02, missing: true } });
    const sync = await syncOf(SOURCE);
    expect(sync.failedRuns).toBe(0);
    expect(sync).not.toHaveProperty('paused');
    expect(sync).not.toHaveProperty('pausedAt');
  });
});

describe('a section moved twice with edits', () => {
  const NOW = Date.parse('2026-12-10T12:00:00Z');
  const [A, B, C] = ['sync-source-a', 'sync-source-b', 'sync-source-c'];
  const BANANA = 'banana '.repeat(60).trim();
  const BLUEBERRY = 'blueberry '.repeat(60).trim();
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

  const movedHarness = () => {
    let calls = 0;
    const model = {
      countTokens: vi.fn(async (_params: unknown) => ({ input_tokens: 1234 })),
      stream: vi.fn((_params: unknown) => {
        calls += 1;
        const text = JSON.stringify({ ...lessonSeed, topic: `topic ${calls}` });
        const message = {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text }],
          stop_reason: 'end_turn',
          stop_details: null,
          usage: USAGE,
        };
        return { finalMessage: async () => message, on: () => undefined, currentMessage: undefined };
      }),
    };
    return { model, calls: () => calls };
  };

  const runOf = (model: ReturnType<typeof movedHarness>['model'], lines: string[]) =>
    harness(lines, {
      messages: () => model as unknown as MessagesApi,
      guard: ({ limits, admin }) => firestoreGuard({ db, limits, admin, now: () => NOW, creationTime: async () => NOW - 86_400_000 }),
    });

  const docOf = (body: string): string[] => ['# Lesson 1', 'apple', '# Lesson 2', body];
  const stateOf = async (sourceId: string): Promise<unknown> => (await dataOf(sourcePath(UID, sourceId)))?.sections;
  const taskOf = (sourceId: string): SyncTask => ({ uid: UID, sourceId, trigger: 'refresh' });

  beforeEach(async () => {
    await db.doc(sourcePath(UID, SOURCE)).delete();
    await db.doc(sourcePath(UID, A)).set({
      docId: 'sync-source-Doc_a',
      sections: { L01: sections.L01, L02: { hash: await hashSection(`# Lesson 2\n${BANANA}`), missing: true } },
    });
    await db.doc(sourcePath(UID, B)).set({ docId: 'sync-source-Doc_b', sections: {} });
    await db.doc(sourcePath(UID, C)).set({ docId: 'sync-source-Doc_c', sections: {} });
  });

  test('the lesson matches the text of the last Doc and the last source sends it with the previous lesson', async () => {
    const first = movedHarness();
    await runOf(first.model, docOf(BLUEBERRY)).run(taskOf(B));
    expect(first.calls()).toBe(1);
    const blueberry = await hashSection(`# Lesson 2\n${BLUEBERRY}`);
    expect(await stateOf(B)).toStrictEqual({ L01: { inOtherSource: true }, L02: { hash: blueberry } });

    const away = movedHarness();
    await runOf(away.model, ['# Lesson 1', 'apple']).run(taskOf(B));
    expect(away.calls()).toBe(0);
    expect(await stateOf(B)).toStrictEqual({ L01: { inOtherSource: true }, L02: { hash: blueberry, missing: true } });

    const last = movedHarness();
    await runOf(last.model, docOf(BANANA)).run(taskOf(C));
    const banana = await hashSection(`# Lesson 2\n${BANANA}`);
    expect(last.calls()).toBe(1);
    expect(JSON.stringify(last.model.stream.mock.calls[0])).toContain('topic 1');
    expect((await dataOf(lessonPath(UID, 'L02')))?.hash).toBe(banana);
    expect(await stateOf(C)).toStrictEqual({ L01: { inOtherSource: true }, L02: { hash: banana } });
  });

  describe('after the admin unlink of the source that holds the id', () => {
    const KEPT = 'L01-v09';
    const HOLDER = 'c'.repeat(64);
    const renamed = {
      ...lessonSeed,
      id: 'L02',
      number: 2,
      items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, id: KEPT } : item)),
      exercises: lessonSeed.exercises.map((exercise) =>
        'itemId' in exercise && exercise.itemId === 'L01-v01' ? { ...exercise, itemId: KEPT } : exercise,
      ),
    };

    beforeEach(async () => {
      await db.doc(sourcePath(UID, A)).delete();
      await db.doc(sourcePath(UID, HOLDER)).set({ docId: 'sync-source-Doc_a', sections: { L01: sections.L01, L02: sections.L02 } });
      await db.doc(sourcePath(UID, B)).set({ docId: 'sync-source-Doc_b', sections: { L01: sections.L01, L02: { inOtherSource: true } } });
      await db.doc(`docLinks/${HOLDER}`).set({ uid: UID, sourceId: HOLDER });
      await db.doc(lessonPath(UID, 'L02')).set(renamed);
    });

    afterEach(async () => {
      await db.recursiveDelete(db.collection('docLinks'));
      await db.recursiveDelete(db.collection('auditLog'));
    });

    test('the waiting section is sent with the stored lesson and keeps its entry ids', async () => {
      const admin = { auth: { uid: 'sync-source-admin', token: { admin: true } }, data: { uid: UID, sourceId: HOLDER } } as AdminRequest;
      await createAdminHandler(unlinkSourceDefinition, { db })(admin);
      expect((await dataOf(sourcePath(UID, B)))?.sections).toStrictEqual({ L01: sections.L01, L02: { inOtherSource: true } });

      const waiting = movedHarness();
      await runOf(waiting.model, docOf(BLUEBERRY)).run(taskOf(B));
      expect(waiting.calls()).toBe(1);
      expect(JSON.stringify(waiting.model.stream.mock.calls[0])).toContain(KEPT);
      const written = await dataOf(lessonPath(UID, 'L02'));
      const items = (written?.items ?? []) as { id: string }[];
      expect(items[0]?.id).toBe(KEPT);
      expect(written?.topic).toBe('topic 1');
      expect(await stateOf(B)).toStrictEqual({ L01: sections.L01, L02: { hash: await hashSection(`# Lesson 2\n${BLUEBERRY}`) } });
    });
  });
});

describe('the first import pool', () => {
  const NOW = Date.parse('2026-12-10T12:00:00Z');
  const SECOND = 'sync-source-second';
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
  const drained = { current: { month: '2026-12', cost: 0, reservations: {}, importPool: { day: '2026-12-10', cost: 5, waiting: 0 } } };

  const poolHarness = () => {
    let submitted: string[] = [];
    const model = {
      countTokens: vi.fn(async (_params: unknown) => ({ input_tokens: 1234 })),
      batches: {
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
      },
    };
    const h = harness(LINES, {
      messages: () => model as unknown as MessagesApi,
      batches: () => model.batches as unknown as BatchesApi,
      guard: ({ limits, admin }) => firestoreGuard({ db, limits, admin, now: () => NOW, creationTime: async () => NOW - 86_400_000 }),
      level: async () => undefined,
    });
    return { ...h, batches: model.batches };
  };

  const task = (sourceId: string, trigger: SyncTask['trigger']): SyncTask => ({ uid: UID, sourceId, trigger });

  const poolOf = async () => {
    const usage = (await dataOf(platformUsagePath())) as { current: { importPool: { day: string; cost: number; waiting: number } } };
    return usage.current.importPool;
  };

  const deferredAtOf = async (sourceId: string): Promise<unknown> =>
    ((await dataOf(sourcePath(UID, sourceId)))?.sync as Record<string, unknown>)?.deferredAt;

  beforeEach(async () => {
    await db.doc(platformConfigPath()).set({ ...CONFIG, limits: { ...CONFIG.limits, importPool: 5 } });
    await Promise.all(['L01', 'L02', 'L03'].map((id) => db.doc(lessonPath(UID, id)).delete()));
    await db.doc(sourcePath(UID, SOURCE)).set({ docId: 'sync-source-Doc_1', sections: {} });
    await db.doc(sourcePath(UID, SECOND)).set({ docId: 'sync-source-Doc_2', sections: {} });
    await db.doc(platformUsagePath()).set(drained);
    await db.recursiveDelete(db.collection('docLinks'));
  });

  test('a first import over the drained pool becomes deferred with deferredAt and raises waiting', async () => {
    const h = poolHarness();
    await h.run(task(SOURCE, 'link'));
    expect(h.lines('syncRun')).toMatchObject([{ result: 'deferred', firstImport: true }]);
    expect(h.lines('syncError')).toStrictEqual([]);
    expect(h.batches.create).not.toHaveBeenCalled();
    const source = await dataOf(sourcePath(UID, SOURCE));
    expect(source?.sync).toMatchObject({ result: 'deferred', deferredAt: expect.any(Timestamp), failedRuns: 0 });
    expect(source?.lease).toBeUndefined();
    expect(await poolOf()).toStrictEqual({ day: '2026-12-10', cost: 5, waiting: 1 });
  });

  test('a new link waits behind a queued import although the pool has room again', async () => {
    await poolHarness().run(task(SOURCE, 'link'));
    await db.doc(platformUsagePath()).update({ 'current.importPool.cost': 0 });
    const h = poolHarness();
    await h.run(task(SECOND, 'link'));
    expect(h.lines('syncRun')).toMatchObject([{ result: 'deferred' }]);
    expect(h.batches.create).not.toHaveBeenCalled();
    expect(await deferredAtOf(SECOND)).toBeInstanceOf(Timestamp);
    expect(await poolOf()).toMatchObject({ cost: 0, waiting: 2 });
  });

  test('syncSchedule enqueues the oldest queued import, its run writes the lessons and lowers waiting', async () => {
    await poolHarness().run(task(SOURCE, 'link'));
    await db.doc(platformUsagePath()).update({ 'current.importPool.cost': 0 });
    await poolHarness().run(task(SECOND, 'link'));
    const tasks: SyncTask[] = [];
    const schedule = createSyncSchedule({
      db,
      auth: { getUsers: vi.fn() },
      now: () => NOW,
      enqueue: async (queued) => {
        tasks.push(queued);
      },
    });
    expect(await schedule()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 0 });
    expect(tasks).toStrictEqual([task(SOURCE, 'deferred')]);

    const h = poolHarness();
    await h.run(tasks[0] as SyncTask);
    expect(h.lines('syncError')).toStrictEqual([]);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok', firstImport: true }]);
    const lessons = await db.collection(`${learnerPath(UID)}/lessons`).get();
    expect(lessons.docs.map((snapshot) => snapshot.id).toSorted()).toStrictEqual(['L01', 'L02', 'L03']);
    expect(await deferredAtOf(SOURCE)).toBeUndefined();
    expect(await deferredAtOf(SECOND)).toBeInstanceOf(Timestamp);
    expect(await poolOf()).toMatchObject({ waiting: 1 });
  });
});
