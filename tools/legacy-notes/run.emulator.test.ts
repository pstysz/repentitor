import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { learnerPath, lessonPath } from '@repentitor/core/store/paths';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { accounts, apply, propose } from './run.ts';

const MARKER = 'Your answer:';
const TERMS = [MARKER, 'tutor'];
const BEFORE = Timestamp.fromMillis(1_000_000);

let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'legacy-notes');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

const vocab = (id: string, note: string) => ({
  id,
  kind: 'vocab',
  native: `native ${id}`,
  en: `word ${id}`,
  accept: [`word ${id}`],
  alt: [],
  note,
  tags: [],
  source: 'homework',
});

const lessonOf = (number: number, items: unknown[], extra: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id: `H0${number}`,
  kind: 'homework',
  number,
  title: `Homework ${number}`,
  topic: 'Idioms',
  date: '2026-11-02',
  dateApprox: false,
  order: number,
  items,
  grammar: [],
  exercises: [],
  promptVersion: 1,
  updatedAt: BEFORE,
  ...extra,
});

const quoted = (id: string) => vocab(id, `${MARKER} wrong ${id}. The rule of ${id}.`);

const seed = async (uid: string, extra: Record<string, Record<string, unknown>> = {}): Promise<void> => {
  const lessons = [
    lessonOf(1, [quoted('a1'), quoted('a2'), vocab('a3', 'Plain note.')]),
    lessonOf(2, [quoted('b1')]),
    lessonOf(3, [quoted('c1')], { deletedAt: BEFORE }),
    ...Object.values(extra),
  ];
  for (const lesson of lessons) await db.doc(lessonPath(uid, lesson.id as string)).set(lesson);
};

const lessonsOf = async (uid: string): Promise<Record<string, Record<string, unknown>>> => {
  const { docs } = await db.collection(`${learnerPath(uid)}/lessons`).get();
  return Object.fromEntries(docs.map((doc) => [doc.id, doc.data()]));
};

const notesOf = (lesson: Record<string, unknown> | undefined): string[] => ((lesson?.items ?? []) as { note: string }[]).map(({ note }) => note);

const reply = (text: string) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'stub',
  stop_reason: 'end_turn',
  stop_details: null,
  stop_sequence: null,
  content: [{ type: 'text', text }],
  usage: {
    input_tokens: 1000,
    output_tokens: 100,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens_details: { thinking_tokens: 0 },
  },
});

const stubApi = () => {
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1000 }));
  const stream = vi.fn((params: { messages: { content: string }[] }) => {
    const content = params.messages[0]?.content ?? '';
    const sent = JSON.parse(content.slice(content.indexOf('Notes:\n') + 7)) as { id: string; note: string; flagged: boolean }[];
    const notes = sent.filter(({ flagged }) => flagged).map(({ id, note }) => ({ id, note: note.replace(/^Your answer:[^.]*\.\s*/, '') }));
    return { on: () => undefined, currentMessage: undefined, finalMessage: async () => reply(JSON.stringify({ notes })) };
  });
  return { countTokens, stream, messages: { countTokens, stream } as unknown as MessagesApi };
};

const folder = (): string => mkdtempSync(join(tmpdir(), 'legacy-notes-'));

const run = async (uid: string, overrides: Partial<Parameters<typeof propose>[2]> = {}, verdict = 'run') => {
  const api = stubApi();
  const log: string[] = [];
  const dir = join(folder(), 'ledger');
  const out = join(folder(), 'proposals.json');
  const code = await propose(
    db,
    { log: (line) => log.push(line), messages: api.messages, cost: () => verdict, now: () => new Date('2026-12-10T10:00:00.123Z') },
    { uid, terms: TERMS, dir, ceiling: 1, out, dryRun: false, ownerApproved: false, ...overrides },
  );
  return { api, log, dir, out, code };
};

const applied = async (uid: string, file: string, dryRun = false) => {
  const log: string[] = [];
  const code = await apply(db, (line) => log.push(line), { uid, file, dryRun });
  return { log, code };
};

describe('propose', () => {
  test('a dry run reports the count and the estimate and pays and writes nothing', async () => {
    const uid = 'notes-dry';
    await seed(uid);
    const { api, log, dir, out, code } = await run(uid, { dryRun: true });
    expect(code).toBe(0);
    expect(log).toContain('matching notes: 3 in 2 lessons');
    expect(log).toContain('notes sent: 4 in 2 lessons');
    expect(log).toContain('skipped lessons: 0');
    expect(log.some((line) => /^estimate \d+(\.\d+)? USD for 2 calls$/.test(line))).toBe(true);
    expect(log).toContain('cost check: run');
    expect(api.stream).not.toHaveBeenCalled();
    expect(existsSync(out)).toBe(false);
    expect(existsSync(dir)).toBe(false);
  });

  test('a dry run with no flagged note and no skipped lesson reports zero', async () => {
    const uid = 'notes-clean';
    await db.doc(lessonPath(uid, 'H01')).set(lessonOf(1, [vocab('a1', 'Plain note.')]));
    const { log, code } = await run(uid, { dryRun: true });
    expect(code).toBe(0);
    expect(log).toContain('matching notes: 0 in 0 lessons');
    expect(log).toContain('notes sent: 1 in 1 lessons');
    expect(log).toContain('skipped lessons: 0');
  });

  test('a lesson that fails the schema is not sent and is listed as skipped', async () => {
    const uid = 'notes-invalid';
    await seed(uid, { H04: lessonOf(4, [quoted('d1')], { title: 5 }) });
    const { api, log, out } = await run(uid);
    expect(log).toContain('matching notes: 4 in 3 lessons');
    expect(log).toContain('notes sent: 4 in 2 lessons');
    expect(log).toContain('skipped lessons: 1');
    expect(log).toContain('skipped H04');
    expect(api.stream).toHaveBeenCalledTimes(2);
    expect((JSON.parse(readFileSync(out, 'utf8')) as { lessonId: string }[]).some(({ lessonId }) => lessonId === 'H04')).toBe(false);
  });

  test('a run writes the proposals file and leaves Firestore unchanged', async () => {
    const uid = 'notes-propose';
    await seed(uid);
    const before = await lessonsOf(uid);
    const { api, log, dir, out, code } = await run(uid);
    expect(code).toBe(0);
    expect(api.stream).toHaveBeenCalledTimes(2);
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual([
      { lessonId: 'H01', id: 'a1', old: `${MARKER} wrong a1. The rule of a1.`, new: 'The rule of a1.' },
      { lessonId: 'H01', id: 'a2', old: `${MARKER} wrong a2. The rule of a2.`, new: 'The rule of a2.' },
      { lessonId: 'H02', id: 'b1', old: `${MARKER} wrong b1. The rule of b1.`, new: 'The rule of b1.' },
    ]);
    expect(log.some((line) => line.startsWith('proposed 3, refused 0, failed 0, cost '))).toBe(true);
    const ledger = JSON.parse(readFileSync(join(dir, 'ledger.json'), 'utf8')) as { id: string; actual?: number }[];
    expect(ledger).toHaveLength(2);
    for (const entry of ledger) {
      expect(entry.id).toMatch(/^20261210T100000123Z-/);
      expect(entry.actual).toBeGreaterThan(0);
    }
    expect(await lessonsOf(uid)).toEqual(before);
  });

  test('a cost verdict other than run stops before any paid call', async () => {
    const uid = 'notes-ask';
    await seed(uid);
    const { api, log, out, code } = await run(uid, {}, 'ask: the estimate is above the limit');
    expect(code).toBe(3);
    expect(api.stream).not.toHaveBeenCalled();
    expect(existsSync(out)).toBe(false);
    expect(log).toContain('after an owner answer, run again with --owner-approved');
  });

  test('a flagged note the model does not return is refused as missing', async () => {
    const uid = 'notes-missing';
    await seed(uid);
    const api = stubApi();
    api.stream.mockImplementationOnce(() => ({
      on: () => undefined,
      currentMessage: undefined,
      finalMessage: async () => reply(JSON.stringify({ notes: [{ id: 'a2', note: 'Rule.' }] })),
    }));
    const log: string[] = [];
    const out = join(folder(), 'proposals.json');
    await propose(
      db,
      { log: (line) => log.push(line), messages: api.messages, cost: () => 'run' },
      { uid, terms: TERMS, dir: join(folder(), 'ledger'), ceiling: 1, out, dryRun: false, ownerApproved: false },
    );
    expect((JSON.parse(readFileSync(out, 'utf8')) as { id: string }[]).map(({ id }) => id)).toEqual(['a2', 'b1']);
    expect(log).toContain('H01 a1: refused, missing');
  });

  test('a note that keeps a term is refused and not proposed', async () => {
    const uid = 'notes-refused';
    await seed(uid);
    const api = stubApi();
    api.stream.mockImplementationOnce(() => ({
      on: () => undefined,
      currentMessage: undefined,
      finalMessage: async () =>
        reply(
          JSON.stringify({
            notes: [
              { id: 'a1', note: `${MARKER} kept` },
              { id: 'a2', note: 'Rule.' },
            ],
          }),
        ),
    }));
    const log: string[] = [];
    const out = join(folder(), 'proposals.json');
    await propose(
      db,
      { log: (line) => log.push(line), messages: api.messages, cost: () => 'run' },
      { uid, terms: TERMS, dir: join(folder(), 'ledger'), ceiling: 1, out, dryRun: false, ownerApproved: false },
    );
    expect((JSON.parse(readFileSync(out, 'utf8')) as { id: string }[]).map(({ id }) => id)).toEqual(['a2', 'b1']);
    expect(log).toContain('H01 a1: refused, reference kept');
  });

  test('an empty term list and an empty term are refused', async () => {
    const uid = 'notes-empty-match';
    await seed(uid);
    await expect(run(uid, { terms: [] })).rejects.toThrow('--match must not be empty');
    await expect(run(uid, { terms: [MARKER, ''] })).rejects.toThrow('--match must not be empty');
  });
});

describe('accounts', () => {
  test('prints each learner with its lesson count and writes nothing', async () => {
    await seed('notes-accounts-a');
    await db.doc(lessonPath('notes-accounts-b', 'H01')).set(lessonOf(1, [vocab('a1', 'Plain note.')]));
    const before = [await lessonsOf('notes-accounts-a'), await lessonsOf('notes-accounts-b')];
    const log: string[] = [];
    expect(await accounts(db, (line) => log.push(line))).toBe(0);
    expect(log).toContain('notes-accounts-a: 3 lessons');
    expect(log).toContain('notes-accounts-b: 1 lessons');
    expect([await lessonsOf('notes-accounts-a'), await lessonsOf('notes-accounts-b')]).toEqual(before);
  });
});

describe('apply', () => {
  const proposed = async (uid: string, extra?: Record<string, Record<string, unknown>>) => {
    await seed(uid, extra);
    return (await run(uid)).out;
  };

  test('a dry run reports the number of notes it would change and writes nothing', async () => {
    const uid = 'notes-apply-dry';
    const file = await proposed(uid);
    const before = await lessonsOf(uid);
    const { log } = await applied(uid, file, true);
    expect(log).toEqual(['dry run: would change 3, newer 0, skipped 0']);
    expect(await lessonsOf(uid)).toEqual(before);
  });

  test('a run changes only the matched notes and moves updatedAt', async () => {
    const uid = 'notes-apply';
    const file = await proposed(uid);
    const before = await lessonsOf(uid);
    const { log } = await applied(uid, file);
    const after = await lessonsOf(uid);
    expect(log).toEqual(['changed 3, newer 0, skipped 0']);
    expect(notesOf(after.H01)).toEqual(['The rule of a1.', 'The rule of a2.', 'Plain note.']);
    expect(notesOf(after.H02)).toEqual(['The rule of b1.']);
    expect(after.H03).toEqual(before.H03);
    for (const id of ['H01', 'H02']) {
      const stamp = after[id]?.updatedAt;
      expect((stamp as Timestamp).toMillis()).toBeGreaterThan(BEFORE.toMillis());
      const { items: _items, updatedAt: _updatedAt, ...rest } = after[id] ?? {};
      const { items: _was, updatedAt: _wasAt, ...restBefore } = before[id] ?? {};
      expect(rest).toEqual(restBefore);
    }
  });

  test('a note changed after the proposal is kept', async () => {
    const uid = 'notes-apply-newer';
    const file = await proposed(uid);
    await db.doc(lessonPath(uid, 'H02')).update({ items: [vocab('b1', 'Edited later.')] });
    const { log } = await applied(uid, file);
    expect(log).toEqual(['changed 2, newer 1, skipped 0']);
    expect(notesOf((await lessonsOf(uid)).H02)).toEqual(['Edited later.']);
  });

  test('a deleted lesson and a lesson of a pending batch are skipped', async () => {
    const uid = 'notes-apply-skip';
    const file = await proposed(uid, { H04: lessonOf(4, [quoted('d1')]) });
    await db.doc(`${learnerPath(uid)}/sources/s1`).set({ batch: { sections: { H04: {} } } });
    const rows = JSON.parse(readFileSync(file, 'utf8')) as unknown[];
    const withDeleted = [
      ...rows,
      { lessonId: 'H03', id: 'c1', old: `${MARKER} wrong c1. The rule of c1.`, new: 'The rule of c1.' },
      { lessonId: 'H05', id: 'e1', old: 'x', new: 'y' },
    ];
    writeFileSync(file, JSON.stringify(withDeleted));
    const { log } = await applied(uid, file);
    const after = await lessonsOf(uid);
    expect(log).toEqual(['changed 3, newer 0, skipped 3']);
    expect(notesOf(after.H04)).toEqual([`${MARKER} wrong d1. The rule of d1.`]);
    expect(notesOf(after.H03)).toEqual([`${MARKER} wrong c1. The rule of c1.`]);
    expect(after.H05).toBeUndefined();
  });

  test('a lease on any source blocks every lesson', async () => {
    const uid = 'notes-apply-lease';
    const file = await proposed(uid);
    await db.doc(`${learnerPath(uid)}/sources/s1`).set({ lease: { holder: 'sync' } });
    const { log } = await applied(uid, file);
    expect(log).toEqual(['changed 0, newer 0, skipped 3']);
  });

  test('a second run changes no note and keeps updatedAt', async () => {
    const uid = 'notes-apply-twice';
    const file = await proposed(uid);
    await applied(uid, file);
    const first = await lessonsOf(uid);
    const { log } = await applied(uid, file);
    expect(log).toEqual(['changed 0, newer 0, skipped 0']);
    expect(await lessonsOf(uid)).toEqual(first);
  });
});
