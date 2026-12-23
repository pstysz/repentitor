import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { docLinkKey } from '@repentitor/core/store/ids';
import {
  accountPath,
  docLinkPath,
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformUsagePath,
  progressPath,
  sourcePath,
  usagePath,
} from '@repentitor/core/store/paths';
import { type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { newLearnerUsage } from '@repentitor/core/store/usage';
import type { BatchesApi } from '@repentitor/pipeline/batch';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { writeDocLink } from '../../functions/src/doc-link.ts';
import type { DocsApi } from '../../functions/src/grant/read-doc.ts';
import { firestoreGuard } from '../../functions/src/model/guard.ts';
import type { LogWrite } from '../../functions/src/model/log.ts';
import { createSyncRun } from '../../functions/src/sync/run.ts';
import { syncDeps } from '../../functions/src/sync/source.ts';
import homeworkSeed from '../../seed/H01.json' with { type: 'json' };
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import { planResync, writeResync } from './resync.ts';
import { main } from './resync-cli.ts';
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

type BatchBody = { requests: { custom_id: string; params: { messages: { content: { text?: string }[] }[] } }[] };

const syncStubs = () => {
  const bodies: BatchBody[] = [];
  const batches = {
    create: vi.fn(async (body: BatchBody) => {
      bodies.push(body);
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
        for (const { custom_id } of bodies.at(-1)?.requests ?? []) {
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
  return { run, bodies, writes, storedLessons };
};

const syncSetup = async (uid: string): Promise<void> => {
  await db.doc(accountPath(uid)).set({ timezone: 'Europe/Berlin' });
  await db.doc(platformConfigPath()).set(CONFIG);
  await db.doc(platformUsagePath()).delete();
};

describe('the seed and the Doc link', () => {
  test('a sync run with trigger link reads legacy as a stored hash and sends each seeded section as changed', async () => {
    const { uid, docId, key } = await learnerFixture();
    await syncSetup(uid);
    await runSeed(db, { uid, docId, dryRun: false });
    await writeDocLink(db, uid, docId, 'Notes 2026');

    const { run, writes, storedLessons } = syncStubs();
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

const PLAN = { refusal: null, targets: ['H01', 'L01'], marked: ['H01'], withoutLesson: ['L02'] };
const LEASE = { lease: { runId: 'run1', at: 1 } };

const resyncFixture = async (): Promise<{ uid: string; docId: string; key: string }> => {
  const fixture = await learnerFixture();
  const { uid, docId, key } = fixture;
  await writeDocLink(db, uid, docId, 'Notes 2026');
  await db.doc(sourcePath(uid, key)).update({
    sections: { L01: { notImported: true }, H01: { notImported: true, missing: true }, L02: { notImported: true }, L03: { hash: 'kept' } },
  });
  await db.doc(progressPath(uid, 'L01')).set({ items: { 'L01-v01': { box: 1 }, 'L01-gone': { box: 2 } } });
  return fixture;
};

const learnerTreeOf = async (uid: string): Promise<Record<string, Record<string, Data>>> =>
  Object.fromEntries(
    await Promise.all(
      ['sources', 'lessons', 'progress'].map(async (name) => {
        const { docs } = await db.collection(`${learnerPath(uid)}/${name}`).get();
        return [name, Object.fromEntries(docs.map((snapshot) => [snapshot.id, snapshot.data()]))] as const;
      }),
    ),
  );

describe('writeResync', () => {
  test('a write replaces the target states with legacy and changes nothing else', async () => {
    const { uid, key } = await resyncFixture();
    const before = await learnerTreeOf(uid);
    expect(await planResync(db, uid)).toStrictEqual(PLAN);
    expect(await learnerTreeOf(uid)).toEqual(before);

    expect(await writeResync(db, uid, ['L01', 'H01'])).toStrictEqual({ ...PLAN, written: true });

    const after = await learnerTreeOf(uid);
    const sections = { L01: { hash: 'legacy' }, H01: { hash: 'legacy' }, L02: { notImported: true }, L03: { hash: 'kept' } };
    expect(after.sources?.[key]?.sections).toStrictEqual(sections);
    expect(after).toEqual({ ...before, sources: { [key]: { ...before.sources?.[key], sections } } });
  });

  test('a stored lesson with deletedAt marks its target', async () => {
    const { uid } = await resyncFixture();
    await db.doc(lessonPath(uid, 'L01')).update({ deletedAt: FieldValue.serverTimestamp() });
    expect((await planResync(db, uid)).marked).toStrictEqual(['H01', 'L01']);
  });

  test('a second write writes nothing', async () => {
    const { uid } = await resyncFixture();
    await writeResync(db, uid, PLAN.targets);
    const before = await learnerTreeOf(uid);
    expect(await writeResync(db, uid, PLAN.targets)).toStrictEqual({
      refusal: null,
      targets: [],
      marked: [],
      withoutLesson: ['L02'],
      written: false,
    });
    expect(await learnerTreeOf(uid)).toEqual(before);
  });

  test.each([
    ['a lease', LEASE, PLAN.targets, 'the linked source holds a lease'],
    ['an open batch', { batch: { batchId: 'msgbatch_1' } }, PLAN.targets, 'the linked source holds an open batch'],
    ['other targets than expected', {}, ['L01'], 'the targets differ from the expected ones'],
  ])('refuses %s and writes nothing', async (_name, fields, expected, refusal) => {
    const { uid, key } = await resyncFixture();
    await db.doc(sourcePath(uid, key)).set(fields, { merge: true });
    const before = await learnerTreeOf(uid);
    expect(await writeResync(db, uid, expected)).toStrictEqual({ ...PLAN, refusal, written: false });
    expect(await learnerTreeOf(uid)).toEqual(before);
  });

  test('a scheduled run after the write sends each target in a batch with its stored lesson', async () => {
    const { uid, key } = await resyncFixture();
    await syncSetup(uid);
    await writeResync(db, uid, PLAN.targets);

    const { run, bodies, writes } = syncStubs();
    await run({ uid, sourceId: key, trigger: 'schedule' });

    expect(writes.filter((entry) => entry.message === 'syncError')).toStrictEqual([]);
    const [line] = writes.filter((entry) => entry.message === 'syncRun');
    expect(line).toMatchObject({ trigger: 'schedule', result: 'ok' });
    expect(line?.sent.toSorted()).toStrictEqual(PLAN.targets);
    expect(bodies).toHaveLength(1);
    const previous = Object.fromEntries(
      (bodies[0]?.requests ?? []).map(({ custom_id, params }) => {
        const text = params.messages.flatMap(({ content }) => content).find((part) => part.text?.startsWith('Previous JSON:\n'))?.text;
        return [custom_id, JSON.parse(text?.slice('Previous JSON:\n'.length) ?? 'null')];
      }),
    );
    expect(previous).toEqual({ L01: lessonSeed, H01: homeworkSeed });
  });
});

describe('the resync CLI', () => {
  const cliOf = (uid: string, database: () => Firestore = () => db) => {
    const lines: string[] = [];
    const run = async (...argv: string[]): Promise<number> =>
      main(['--project', 'demo-repentitor', ...argv], {
        connect: () => ({
          db: database(),
          auth: { listUsers: (async () => ({ users: [{ uid, customClaims: { admin: true } }] })) as never },
        }),
        log: (line) => lines.push(line),
        error: (line) => lines.push(line),
      });
    const last = (): unknown => JSON.parse(lines.at(-1) ?? '');
    return { run, lines, last };
  };

  let folder: string;
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'resync-'));
  });
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  test('the dry run, the write and the comparison print no account, source, Doc or entry id and no title', async () => {
    const { uid, docId, key } = await resyncFixture();
    const source = db.doc(sourcePath(uid, key));
    await syncSetup(uid);
    const usage = newLearnerUsage(Date.now(), 0);
    await db.doc(usagePath(uid)).set({ ...usage, current: { ...usage.current, cost: 0.25 } });
    const file = join(folder, 'before.json');
    const { run, lines, last } = cliOf(uid);

    await source.update(LEASE);
    expect(await run('--dry-run')).toBe(1);
    expect(lines.at(-1)).toBe('the linked source holds a lease');
    await source.update({ lease: FieldValue.delete() });

    expect(await run('--dry-run')).toBe(0);
    expect(last()).toEqual({ dryRun: true, ...PLAN, count: 2, monthCost: 0.25 });

    expect(await run('--write', '--expect', '19', '--before', file)).toBe(1);
    expect(lines.at(-1)).toBe('count is 2, not 19');
    expect(existsSync(file)).toBe(false);

    const count = lines.length;
    expect(await run('--write', '--expect', '2', '--before', file)).toBe(0);
    expect(JSON.parse(lines[count] ?? '')).toEqual({ writeAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) });
    expect(last()).toEqual({ ...PLAN, written: true });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toStrictEqual({
      monthCost: 0.25,
      lessons: {
        H01: { items: homeworkSeed.items.map(({ id }) => id), exercises: homeworkSeed.exercises.map(({ id }) => id) },
        L01: { items: lessonSeed.items.map(({ id }) => id), exercises: lessonSeed.exercises.map(({ id }) => id) },
      },
      progress: { H01: { items: [], exercises: [] }, L01: { items: expect.arrayContaining(['L01-v01', 'L01-gone']), exercises: [] } },
    });

    await syncStubs().run({ uid, sourceId: key, trigger: 'schedule' });
    expect(await run('--compare', file)).toBe(0);
    expect(last()).toMatchObject({
      lessons: { L01: { state: 'written', orphans: { before: 1, after: 1 } } },
      monthCost: { before: 0.25 },
    });

    const output = lines.join('\n');
    const secrets = [uid, docId, key, 'L01-v01', 'L01-gone', 'H01-v01', 'L01-e01', 'Notes 2026', lessonSeed.title];
    expect(secrets.filter((secret) => output.includes(secret))).toStrictEqual([]);
  });

  test('a write without a target prints written false and creates no file, whatever --expect says', async () => {
    const { uid } = await resyncFixture();
    await writeResync(db, uid, PLAN.targets);
    const file = join(folder, 'no-target.json');
    const { run, last } = cliOf(uid);
    expect(await run('--write', '--expect', '19', '--before', file)).toBe(0);
    expect(last()).toMatchObject({ targets: [], written: false });
    expect(existsSync(file)).toBe(false);
  });

  test('a write keeps an existing before file and writes nothing', async () => {
    const { uid } = await resyncFixture();
    const file = join(folder, 'kept.json');
    writeFileSync(file, 'kept');
    const before = await learnerTreeOf(uid);
    const { run, lines } = cliOf(uid);
    expect(await run('--write', '--expect', '2', '--before', file)).toBe(1);
    expect(lines).toStrictEqual(['failed: EEXIST']);
    expect(readFileSync(file, 'utf8')).toBe('kept');
    expect(await learnerTreeOf(uid)).toEqual(before);
  });

  test('a write that refuses in its transaction removes the file it created', async () => {
    const { uid, key } = await resyncFixture();
    const racing = {
      doc: db.doc.bind(db),
      collection: db.collection.bind(db),
      runTransaction: async (body: Parameters<Firestore['runTransaction']>[0]) => {
        await db.doc(sourcePath(uid, key)).update(LEASE);
        return db.runTransaction(body);
      },
    } as unknown as Firestore;
    const file = join(folder, 'refused.json');
    const { run, lines } = cliOf(uid, () => racing);
    expect(await run('--write', '--expect', '2', '--before', file)).toBe(1);
    expect(lines.at(-1)).toBe('the linked source holds a lease');
    expect(existsSync(file)).toBe(false);
  });

  test('a write whose retried transaction finds no target keeps the before file', async () => {
    const { uid, key } = await resyncFixture();
    const retrying = {
      doc: db.doc.bind(db),
      collection: db.collection.bind(db),
      runTransaction: async (body: Parameters<Firestore['runTransaction']>[0]) => {
        await db.runTransaction(body);
        return db.runTransaction(body);
      },
    } as unknown as Firestore;
    const file = join(folder, 'retried.json');
    const { run, lines } = cliOf(uid, () => retrying);
    expect(await run('--write', '--expect', '2', '--before', file)).toBe(0);
    expect(existsSync(file)).toBe(true);
    expect(lines.at(-1)).toBe(
      'No target was left in the transaction. An earlier attempt may have written. The before file is kept. Check with a dry run.',
    );
    expect((await dataOf(sourcePath(uid, key)))?.sections).toMatchObject({ L01: { hash: 'legacy' }, H01: { hash: 'legacy' } });
  });
});
