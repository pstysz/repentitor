import { HOLD_AFTER, type SectionState } from '@repentitor/pipeline/run';
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import type { DocCase } from './doc-read.ts';
import { entryOf, heldOf, nextCount, setEntry, tallyOf } from './mirror.ts';

const at = new Date('2026-12-10T10:00:00+01:00');

describe('tallyOf', () => {
  test.each([
    ['ok', { result: 'ok' }, 'reset'],
    ['noChanges', { result: 'noChanges' }, 'reset'],
    ['waiting', { result: 'waiting' }, 'reset'],
    ['limited', { result: 'limited' }, 'reset'],
    ['deferred', { result: 'deferred' }, 'reset'],
    ['a returned pipeline error', { result: 'failed', cause: 'pipeline' }, 'keep'],
    ['an unhandled error', { result: 'failed', cause: 'error' }, 'count'],
  ] as const)('%s gives %s', (_name, outcome, tally) => {
    expect(tallyOf(outcome)).toBe(tally);
  });

  test.each(['readError', 'emptyBody', 'noSections', 'duplicateHeadings'] as DocCase[])('the Doc case %s counts', (cause) => {
    expect(tallyOf({ result: 'failed', cause })).toBe('count');
  });
});

describe('nextCount', () => {
  const start = { failedRuns: 0, paused: false };

  test('a count adds 1', () => {
    expect(nextCount(start, 'count', 3)).toEqual({ failedRuns: 1, paused: false, pausedNow: false });
    expect(nextCount({ failedRuns: 1, paused: false }, 'count', 3)).toEqual({ failedRuns: 2, paused: false, pausedNow: false });
  });

  test('the limit pauses the source and sets pausedNow once', () => {
    const third = nextCount({ failedRuns: 2, paused: false }, 'count', 3);
    expect(third).toEqual({ failedRuns: 3, paused: true, pausedNow: true });
    expect(nextCount(third, 'count', 3)).toEqual({ failedRuns: 4, paused: true, pausedNow: false });
  });

  test('a reset gives 0 and no pause', () => {
    expect(nextCount({ failedRuns: 3, paused: true }, 'reset', 3)).toEqual({ failedRuns: 0, paused: false, pausedNow: false });
    expect(nextCount({ failedRuns: 2, paused: false }, 'reset', 3)).toEqual({ failedRuns: 0, paused: false, pausedNow: false });
  });

  test.each([
    { failedRuns: 2, paused: false },
    { failedRuns: 3, paused: true },
  ])('a keep changes nothing for %o', (run) => {
    expect(nextCount(run, 'keep', 3)).toEqual({ ...run, pausedNow: false });
  });
});

describe('heldOf', () => {
  const held: SectionState = { failures: { hash: 'h', count: HOLD_AFTER, class: 'schema' } };

  test('a section at the hold count is held with its class', () => {
    expect(heldOf({ L01: held, L02: { hash: 'x', failures: { hash: 'h', count: HOLD_AFTER, class: 'refusal' } } })).toEqual({
      L01: 'schema',
      L02: 'refusal',
    });
  });

  test('a section below the hold count is not held', () => {
    expect(heldOf({ L01: { failures: { hash: 'h', count: HOLD_AFTER - 1, class: 'schema' } }, L02: { hash: 'x' } })).toEqual({});
  });

  test('a held section without a stored class gets null', () => {
    expect(heldOf({ L01: { failures: { hash: 'h', count: HOLD_AFTER } } })).toEqual({ L01: null });
  });

  test('a missing section and a section of another source are not held', () => {
    expect(heldOf({ L01: { ...held, missing: true }, L02: { ...held, inOtherSource: true } })).toEqual({});
  });
});

describe('entryOf', () => {
  const failed = { failedRuns: 1, paused: false, cause: 'readError' as const, held: {}, at };

  test('a failed run sets an entry with only its fields', () => {
    const entry = entryOf({ ...failed, held: { L01: 'schema' } });
    expect(entry).toEqual({ cause: 'readError', failedRuns: 1, paused: false, at, held: { L01: 'schema' } });
    expect(Object.keys(entry ?? {}).sort()).toEqual(['at', 'cause', 'failedRuns', 'held', 'paused']);
  });

  test('a run without failed runs and with a held section keeps an entry without a cause', () => {
    const entry = entryOf({ failedRuns: 0, paused: false, held: { L01: 'refusal' }, at });
    expect(entry).toEqual({ failedRuns: 0, paused: false, at, held: { L01: 'refusal' } });
    expect(Object.keys(entry ?? {})).not.toContain('cause');
  });

  test('a run without failed runs and without a held section removes the entry', () => {
    expect(entryOf({ failedRuns: 0, paused: false, held: {}, at })).toBeUndefined();
  });

  test('a failed run without a held section keeps an entry', () => {
    expect(entryOf(failed)).toEqual({ cause: 'readError', failedRuns: 1, paused: false, at, held: {} });
  });
});

describe('setEntry', () => {
  const ref = { path: 'platform/admin/syncFailures/u1' };
  const entry = { failedRuns: 1, paused: false, cause: 'error' as const, at, held: {} };

  const run = (data: Record<string, unknown> | undefined, sourceId: string, next: ReturnType<typeof entryOf>) => {
    const tx = { set: vi.fn(), update: vi.fn(), delete: vi.fn() };
    const snapshot = { ref, exists: data !== undefined, data: () => data };
    setEntry(tx as never, snapshot as never, sourceId, next);
    return tx;
  };

  test('an entry on an absent document sets the document', () => {
    const tx = run(undefined, 's1', entry);
    expect(tx.set).toHaveBeenCalledExactlyOnceWith(ref, { sources: { s1: entry } });
    expect(tx.update).not.toHaveBeenCalled();
  });

  test('an entry on an existing document updates only its own field path', () => {
    const tx = run({ sources: { s2: { failedRuns: 2 } } }, 's1', entry);
    expect(tx.update).toHaveBeenCalledExactlyOnceWith(ref, new FieldPath('sources', 's1'), entry);
    expect(tx.set).not.toHaveBeenCalled();
  });

  test('a removal with another entry left deletes only its own field', () => {
    const tx = run({ sources: { s1: entry, s2: entry } }, 's1', undefined);
    expect(tx.update).toHaveBeenCalledExactlyOnceWith(ref, new FieldPath('sources', 's1'), FieldValue.delete());
    expect(tx.delete).not.toHaveBeenCalled();
  });

  test('a removal of the last entry deletes the document', () => {
    const tx = run({ sources: { s1: entry } }, 's1', undefined);
    expect(tx.delete).toHaveBeenCalledExactlyOnceWith(ref);
    expect(tx.update).not.toHaveBeenCalled();
  });

  test.each([
    ['an absent document', undefined],
    ['a document without the own entry', { sources: { s2: entry } }],
  ])('a removal with %s writes nothing', (_name, data) => {
    const tx = run(data, 's1', undefined);
    expect(tx.set).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });
});
