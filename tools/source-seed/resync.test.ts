import type { SectionState } from '@repentitor/pipeline/run';
import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test } from 'vitest';
import { adminUid, type Copy, compare, planOf } from './resync.ts';
import { main } from './resync-cli.ts';

const KEY = 'a'.repeat(64);
const OTHER_KEY = 'b'.repeat(64);
const DOC_ID = 'Doc_secret_1';
const UID = 'uid-secret-1';

type Sections = Record<string, SectionState>;

const linked = (sections: Sections, extra: Record<string, unknown> = {}, id = KEY) => ({ id, data: { docId: DOC_ID, sections, ...extra } });
const lessonsOf = (...ids: string[]) => new Map(ids.map((id) => [id, { deleted: false }]));
const SKIPPED: SectionState = { notImported: true };

describe('planOf', () => {
  test('targets only the notImported sections with a stored lesson', () => {
    const sections: Sections = {
      L01: SKIPPED,
      H01: { hash: 'kept' },
      L02: { failures: { hash: 'h', count: 1 } },
      L03: { inOtherSource: true },
      L04: SKIPPED,
      H02: SKIPPED,
    };
    expect(planOf([linked(sections)], lessonsOf('L01', 'H01', 'L02', 'L03', 'H02'))).toStrictEqual({
      refusal: null,
      targets: ['H02', 'L01'],
      marked: [],
      withoutLesson: ['L04'],
      sourceId: KEY,
    });
  });

  test('takes no target from an unlinked source', () => {
    const unlinked = { id: OTHER_KEY, data: { sections: { L01: SKIPPED } } };
    expect(planOf([linked({}), unlinked], lessonsOf('L01'))).toStrictEqual({ refusal: null, targets: [], marked: [], withoutLesson: [] });
  });

  test.each([
    ['no linked source', [{ id: KEY, data: { sections: { L01: SKIPPED } } }], 'no linked source'],
    ['targets in two linked sources', [linked({ L01: SKIPPED }), linked({ H01: SKIPPED }, {}, OTHER_KEY)], 'targets in more than one linked source'],
    ['an old lease', [linked({ L01: SKIPPED }, { lease: { runId: 'run1', at: 1 } })], 'the linked source holds a lease'],
    ['an open batch', [linked({ L01: SKIPPED }, { batch: { batchId: 'msgbatch_1' } })], 'the linked source holds an open batch'],
  ])('refuses %s with a text that holds no id', (_name, sources, refusal) => {
    expect(planOf(sources, lessonsOf('L01', 'H01')).refusal).toBe(refusal);
  });

  test('marks a target with another field in its state or with a deleted lesson', () => {
    const lessons = new Map([
      ['L01', { deleted: false }],
      ['H01', { deleted: true }],
      ['L02', { deleted: false }],
    ]);
    const sections: Sections = { L01: { notImported: true, missing: true }, H01: SKIPPED, L02: SKIPPED };
    expect(planOf([linked(sections)], lessons)).toMatchObject({ targets: ['H01', 'L01', 'L02'], marked: ['H01', 'L01'] });
  });

  test('refuses nothing without a target, also with a lease and a batch', () => {
    const source = linked({ L01: { hash: 'legacy' } }, { lease: { runId: 'run1', at: 1 }, batch: {} });
    expect(planOf([source], lessonsOf('L01'))).toStrictEqual({ refusal: null, targets: [], marked: [], withoutLesson: [] });
  });
});

describe('adminUid', () => {
  const learner = { uid: 'learner', customClaims: { admin: 'true' } };
  const admin = { uid: 'admin-1', customClaims: { admin: true } };

  test('returns the one account with the admin claim', () => {
    expect(adminUid([learner, { uid: 'plain' }, admin])).toBe('admin-1');
  });

  test('returns nothing for no admin account and for two', () => {
    expect(adminUid([learner, { uid: 'plain' }])).toBeUndefined();
    expect(adminUid([admin, { uid: 'admin-2', customClaims: { admin: true } }])).toBeUndefined();
  });
});

describe('compare', () => {
  const none = { items: [], exercises: [] };

  test('counts kept, gone and added entries and the progress entries without one', () => {
    const before: Copy = {
      monthCost: 0.5,
      lessons: { L01: { items: ['a', 'b'], exercises: ['x'] }, H01: { items: [], exercises: ['y'] } },
      progress: { L01: { items: ['a', 'z'], exercises: ['x'] }, H01: none },
    };
    const after: Copy = {
      monthCost: 1.7,
      lessons: { L01: { items: ['a', 'c', 'd'], exercises: [] }, H01: { items: [], exercises: ['y'] } },
      progress: { L01: { items: ['a', 'z', 'b'], exercises: ['x'] }, H01: { items: [], exercises: ['y'] } },
    };
    expect(compare(before, after, { L01: { hash: 'abc' }, H01: { hash: 'def' } })).toStrictEqual({
      lessons: {
        H01: {
          state: 'written',
          items: { kept: 0, gone: 0, added: 0 },
          exercises: { kept: 1, gone: 0, added: 0 },
          orphans: { before: 0, after: 0 },
        },
        L01: {
          state: 'written',
          items: { kept: 1, gone: 1, added: 2 },
          exercises: { kept: 0, gone: 1, added: 0 },
          orphans: { before: 1, after: 3 },
        },
      },
      totals: {
        items: { kept: 1, gone: 1, added: 2 },
        exercises: { kept: 1, gone: 1, added: 0 },
        orphans: { before: 1, after: 3 },
      },
      monthCost: { before: 0.5, after: 1.7 },
    });
  });

  test.each<[string, SectionState | undefined]>([
    ['notImported', { notImported: true, missing: true }],
    ['missing', { hash: 'legacy', missing: true }],
    ['missing', undefined],
    ['failed 2 schema', { hash: 'legacy', short: true, failures: { hash: 'h', count: 2, class: 'schema' } }],
    ['failed 1', { hash: 'legacy', failures: { hash: 'h', count: 1 } }],
    ['short', { hash: 'legacy', short: true }],
    ['waiting', { hash: 'legacy' }],
    ['written', { hash: 'abc' }],
    ['written', { hash: 'abc', short: true }],
  ])('reports the state %s', (expected, state) => {
    const copy: Copy = { monthCost: 0, lessons: { L01: none }, progress: { L01: none } };
    expect(compare(copy, copy, state === undefined ? {} : { L01: state }).lessons.L01?.state).toBe(expected);
  });
});

describe('the resync CLI', () => {
  const run = async (argv: string[], listUsers: () => Promise<unknown>) => {
    const out: string[] = [];
    const errors: string[] = [];
    const code = await main(argv, {
      connect: () => ({ db: {} as Firestore, auth: { listUsers: listUsers as never } }),
      log: (line) => out.push(line),
      error: (line) => errors.push(line),
    });
    return { code, out, errors };
  };
  const noUsers = async () => ({ users: [] });

  test.each([
    ['no mode', ['--project', 'p']],
    ['two modes', ['--project', 'p', '--dry-run', '--compare', 'f']],
    ['no project', ['--dry-run']],
    ['a write without --expect', ['--project', 'p', '--write', '--before', 'f']],
    ['a write without --before', ['--project', 'p', '--write', '--expect', '19']],
    ['an --expect that is no count', ['--project', 'p', '--write', '--expect', 'x', '--before', 'f']],
    ['--expect without --write', ['--project', 'p', '--dry-run', '--expect', '19']],
    ['an unknown flag', ['--project', 'p', '--dry-run', '--uid', UID]],
  ])('exits 2 with the usage for %s', async (_name, argv) => {
    const { code, out, errors } = await run(argv, noUsers);
    expect({ code, out }).toStrictEqual({ code: 2, out: [] });
    expect(errors).toEqual([expect.stringMatching(/^usage: /)]);
  });

  test('refuses without exactly one admin account, after it read each page', async () => {
    const pages = [
      { users: [{ uid: 'admin-1', customClaims: { admin: true } }], pageToken: 'next' },
      { users: [{ uid: 'admin-2', customClaims: { admin: true } }] },
    ];
    const { code, out, errors } = await run(['--project', 'p', '--dry-run'], async () => pages.shift());
    expect({ code, out, errors }).toStrictEqual({ code: 1, out: [], errors: ['no single admin account'] });
  });

  test('prints the code of a failure and never its message', async () => {
    const failing = async () => {
      throw Object.assign(new Error(`No document to update: learners/${UID}/sources/${KEY}`), { code: 5 });
    };
    const { code, errors } = await run(['--project', 'p', '--dry-run'], failing);
    expect({ code, errors }).toStrictEqual({ code: 1, errors: ['failed: 5'] });
  });
});
