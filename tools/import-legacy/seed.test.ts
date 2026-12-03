import { readFileSync } from 'node:fs';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { planRun, type SourceState } from '@repentitor/pipeline/run';
import { describe, expect, test } from 'vitest';
import { docKey, exitCodeOf, mergeStates, refusalOf, seedCondition, seedInput, seedState } from './seed.ts';

const json = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8'));

const { doc } = json('doc-flatten.json') as { doc: GoogleDoc & { documentId: string } };
const meta = json('doc-meta.json') as { id: string; modifiedTime: string };
const exported = json('legacy-export.json');

const SOURCE_ID = 'c3ac661a9350538045cdd5f0b93263722e0241403e7426f9da5a3dd29bfa6a24';
const MODIFIED = '2026-11-20T08:00:00.000Z';
const UID = 'learner-1';

const syncedAt = (lastSyncAt: unknown, lastResult: unknown = 'ok') => ({ student: { sync: { lastSyncAt, lastResult } } });

describe('docKey', () => {
  test('is the lowercase hex SHA-256 of the Doc id', () => {
    expect(docKey('synthetic-doc')).toBe(SOURCE_ID);
  });
});

describe('seedInput', () => {
  test('returns the Doc id, its key, the Doc and the modified time', () => {
    expect(seedInput(doc, meta)).toEqual({ docId: 'synthetic-doc', key: SOURCE_ID, doc, modifiedTime: MODIFIED });
  });

  test('stops on a meta id that differs from the document id and names both', () => {
    expect(() => seedInput(doc, { ...meta, id: 'other-doc' })).toThrow(/synthetic-doc.*other-doc|other-doc.*synthetic-doc/);
  });

  test('stops on a Doc without a string documentId', () => {
    expect(() => seedInput({ ...doc, documentId: 7 }, meta)).toThrow(/documentId/);
  });

  test('stops on a Doc without a body', () => {
    expect(() => seedInput({ documentId: 'synthetic-doc' }, meta)).toThrow(/body/);
  });

  test('stops on a meta without a string modifiedTime', () => {
    expect(() => seedInput(doc, { id: 'synthetic-doc' })).toThrow(/modifiedTime/);
    expect(() => seedInput(doc, { id: 'synthetic-doc', modifiedTime: 5 })).toThrow(/modifiedTime/);
  });

  test('stops on a meta that is not an object', () => {
    expect(() => seedInput(doc, null)).toThrow(/meta/);
  });
});

describe('seedCondition', () => {
  test.each(['ok', 'no-changes'])('holds for a sync exactly 1 hour after the modified time with result %s', (result) => {
    expect(seedCondition(syncedAt('2026-11-20T09:00:00.000Z', result), MODIFIED).holds).toBe(true);
  });

  test('fails for a sync 59 minutes 59 seconds after the modified time', () => {
    expect(seedCondition(syncedAt('2026-11-20T08:59:59.000Z'), MODIFIED).holds).toBe(false);
  });

  test('fails for a sync before the modified time', () => {
    expect(seedCondition(syncedAt('2026-11-20T07:00:00.000Z'), MODIFIED).holds).toBe(false);
  });

  test('fails for the result error', () => {
    expect(seedCondition(syncedAt('2026-11-21T09:00:00.000Z', 'error'), MODIFIED).holds).toBe(false);
  });

  test('fails for an unknown result', () => {
    expect(seedCondition(syncedAt('2026-11-21T09:00:00.000Z', 'running'), MODIFIED).holds).toBe(false);
  });

  test.each([
    ['no student', {}],
    ['no sync', { student: { name: 'Synthetic learner' } }],
    ['a non-string time', syncedAt(1_800_000_000_000)],
    ['an unparsable time', syncedAt('yesterday')],
    ['data that is not an object', null],
  ])('fails for %s', (_name, data) => {
    expect(seedCondition(data, MODIFIED).holds).toBe(false);
  });

  test('fails for an unparsable modified time', () => {
    expect(seedCondition(syncedAt('2026-11-21T09:00:00.000Z'), 'not-a-time').holds).toBe(false);
  });

  test('carries the times and the result as read', () => {
    expect(seedCondition(syncedAt('2026-11-20T08:30:00.000Z', 'error'), MODIFIED)).toEqual({
      holds: false,
      modifiedTime: MODIFIED,
      lastSyncAt: '2026-11-20T08:30:00.000Z',
      lastResult: 'error',
    });
  });

  test.each([
    ['no student', {}],
    ['no sync', { student: { name: 'Synthetic learner' } }],
    ['a sync without fields', { student: { sync: {} } }],
  ])('prints the times and the result as null for %s', (_name, data) => {
    expect(JSON.parse(JSON.stringify(seedCondition(data, MODIFIED)))).toEqual({
      holds: false,
      modifiedTime: MODIFIED,
      lastSyncAt: null,
      lastResult: null,
    });
  });

  test('prints a missing lastSyncAt as null next to the result', () => {
    expect(JSON.parse(JSON.stringify(seedCondition({ student: { sync: { lastResult: 'ok' } } }, MODIFIED)))).toEqual({
      holds: false,
      modifiedTime: MODIFIED,
      lastSyncAt: null,
      lastResult: 'ok',
    });
  });
});

describe('seedState', () => {
  test('hashes the sections that have an export lesson and adds no firstImport mark', async () => {
    const { state, withoutHash } = await seedState(doc, exported);
    expect(state).toEqual({ sections: { L01: { hash: 'ea7cfd12c8f941e5' }, H01: { hash: '3fb1af3d232d3224' } } });
    expect('firstImport' in state).toBe(false);
    expect(withoutHash).toEqual([]);
  });

  test('gives planRun nothing to send', async () => {
    const { state } = await seedState(doc, exported);
    const plan = await planRun(doc, state, 10);
    expect(plan.send).toEqual([]);
    expect(plan.firstImport).toBe(false);
    expect(plan.unchanged).toEqual(['L01', 'H01']);
  });

  test('gives an empty state to a section without an export lesson and lists it', async () => {
    const { state, withoutHash } = await seedState(doc, { lessons: [{ id: 'L01' }] });
    expect(state).toEqual({ sections: { L01: { hash: 'ea7cfd12c8f941e5' }, H01: {} } });
    expect(withoutHash).toEqual(['H01']);
  });

  test('gives every section an empty state for an export with no lessons', async () => {
    const { state, withoutHash } = await seedState(doc, {});
    expect(state).toEqual({ sections: { L01: {}, H01: {} } });
    expect(withoutHash).toEqual(['L01', 'H01']);
  });

  test('throws on a duplicate heading', async () => {
    const twice: GoogleDoc = { body: { content: [...doc.body.content, ...doc.body.content] } };
    await expect(seedState(twice, exported)).rejects.toThrow(/duplicate section headings/);
  });
});

describe('mergeStates', () => {
  const planned: SourceState = { sections: { L01: { hash: 'planned-1' }, H01: { hash: 'planned-2' }, L02: {} } };

  test('keeps every stored section state and adds the missing planned ones', () => {
    const stored: SourceState = { sections: { L01: { hash: 'stored-1' }, X99: { hash: 'stored-x' } } };
    expect(mergeStates(planned, stored)).toEqual({
      sections: { L01: { hash: 'stored-1' }, X99: { hash: 'stored-x' }, H01: { hash: 'planned-2' }, L02: {} },
    });
  });

  test('keeps a stored empty state when the planned state now has a hash', () => {
    expect(mergeStates({ sections: { L01: { hash: 'planned-1' } } }, { sections: { L01: {} } })).toEqual({ sections: { L01: {} } });
  });

  test('gives the planned states when nothing is stored', () => {
    expect(mergeStates(planned, undefined)).toEqual(planned);
  });
});

describe('refusalOf', () => {
  const clear = { uid: UID, key: SOURCE_ID, docLinkExists: false, sourceIds: [] as string[] };

  test('is null for no stored source', () => {
    expect(refusalOf({ ...clear, stored: undefined })).toBeNull();
  });

  test('is null for a stored source with only sections', () => {
    expect(refusalOf({ ...clear, stored: { sections: { L01: { hash: 'h' } } }, sourceIds: [SOURCE_ID] })).toBeNull();
  });

  test('refuses a stored source with a docId and names the field and the source path', () => {
    const refusal = refusalOf({ ...clear, stored: { sections: {}, docId: 'synthetic-doc' }, sourceIds: [SOURCE_ID] });
    expect(refusal).toContain('docId');
    expect(refusal).toContain(`learners/${UID}/sources/${SOURCE_ID}`);
  });

  test.each([['sync'], ['batch'], ['firstImport']])('refuses a stored source that holds the key %s', (field) => {
    const refusal = refusalOf({ ...clear, stored: { sections: {}, [field]: {} }, sourceIds: [SOURCE_ID] });
    expect(refusal).toContain(field);
  });

  test('refuses an existing docLinks entry and names its path', () => {
    expect(refusalOf({ ...clear, stored: undefined, docLinkExists: true })).toContain(`docLinks/${SOURCE_ID}`);
  });

  test('refuses another source of the account and names it', () => {
    const refusal = refusalOf({ ...clear, stored: undefined, sourceIds: ['other-source'] });
    expect(refusal).toContain('other-source');
  });

  test('does not refuse the source at the key itself', () => {
    expect(refusalOf({ ...clear, stored: { sections: {} }, sourceIds: [SOURCE_ID] })).toBeNull();
  });
});

describe('exitCodeOf', () => {
  const holds = { holds: true };
  const fails = { holds: false };
  const base = { dryRun: false, failures: 0, condition: holds, refusal: null };

  test('is 0 for a clean write run', () => {
    expect(exitCodeOf(base)).toBe(0);
  });

  test('is 0 for a clean run with no source input', () => {
    expect(exitCodeOf({ ...base, condition: null })).toBe(0);
  });

  test.each([true, false])('is 1 for a refusal when dryRun is %s', (dryRun) => {
    expect(exitCodeOf({ ...base, dryRun, refusal: 'refused' })).toBe(1);
  });

  test('is 1 for a failed condition in a write run', () => {
    expect(exitCodeOf({ ...base, condition: fails })).toBe(1);
  });

  test('is 0 for a failed condition in a dry run', () => {
    expect(exitCodeOf({ ...base, dryRun: true, condition: fails })).toBe(0);
  });

  test.each([true, false])('is 1 for an import failure when dryRun is %s', (dryRun) => {
    expect(exitCodeOf({ ...base, dryRun, failures: 2 })).toBe(1);
  });
});
