import { SYNC_RESULTS } from '@repentitor/core/store/platform-health';
import { HOLD_AFTER } from '@repentitor/pipeline/hold';
import { Timestamp } from 'firebase/firestore';
import { describe, expect, test } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { docUrl, formatRunTime, inProgress, progressEnds, type SectionChip, type Source, SYNC_TIMEOUT_MS, sourceOf } from './source.ts';

const at = (iso: string): Timestamp => Timestamp.fromMillis(Date.parse(iso));
const NOW = Date.parse('2026-12-09T17:30:00Z');
const chipsOf = (sections: Record<string, unknown>, batch?: Record<string, unknown>): SectionChip[] =>
  sourceOf('s1', { docId: 'doc-a', sections, ...(batch === undefined ? {} : { batch: { sections: batch } }) }).chips;
const stateOf = (state: Record<string, unknown>): string | undefined => chipsOf({ '1': state })[0]?.state;

describe('sourceOf', () => {
  test('parses every field of a finished run', () => {
    expect(
      sourceOf('s1', {
        docId: 'doc-a',
        sync: {
          title: 'Unit 1',
          lastRunAt: at('2026-12-09T17:30:00Z'),
          requestedAt: at('2026-12-09T17:29:00Z'),
          result: 'failed',
          cause: 'readError',
          failedRuns: 2,
          paused: true,
          sections: { inDoc: 19, withLesson: 18 },
        },
        lease: { runId: 'r1', at: 1_000 },
      }),
    ).toEqual({
      id: 's1',
      docId: 'doc-a',
      title: 'Unit 1',
      lastRunAt: Date.parse('2026-12-09T17:30:00Z'),
      requestedAt: Date.parse('2026-12-09T17:29:00Z'),
      leaseAt: 1_000,
      result: 'failed',
      cause: 'readError',
      failedRuns: 2,
      paused: true,
      counts: { inDoc: 19, withLesson: 18 },
      chips: [],
    });
  });

  test.each(SYNC_RESULTS)('keeps the sync result %s', (result) => {
    expect(sourceOf('s1', { sync: { result } })).toMatchObject({ result });
  });

  test('reads the deferred result and the time of the deferral', () => {
    expect(sourceOf('s1', { sync: { result: 'deferred', deferredAt: at('2026-12-09T17:30:00Z') } })).toMatchObject({
      result: 'deferred',
      deferredAt: Date.parse('2026-12-09T17:30:00Z'),
    });
  });

  test('reads the link time of the Doc', () => {
    expect(sourceOf('s1', { docId: 'doc-a', linkedAt: at('2026-12-01T08:00:00Z') })).toMatchObject({
      linkedAt: Date.parse('2026-12-01T08:00:00Z'),
    });
  });

  test('a source with no fields has no optional value and zero failed runs', () => {
    expect(sourceOf('s1', {})).toEqual({ id: 's1', failedRuns: 0, paused: false, chips: [] });
  });

  test.each([
    ['docId', { docId: 4 }],
    ['title', { sync: { title: 4 } }],
    ['lastRunAt', { sync: { lastRunAt: 5 } }],
    ['requestedAt', { sync: { requestedAt: 'now' } }],
    ['deferredAt', { sync: { deferredAt: 5 } }],
    ['linkedAt', { linkedAt: 5 }],
    ['leaseAt', { lease: { at: 'now' } }],
    ['result', { sync: { result: 'great' } }],
    ['cause', { sync: { cause: 'bad' } }],
    ['counts', { sync: { sections: { inDoc: 3 } } }],
  ])('drops a malformed %s', (field, data) => {
    expect(sourceOf('s1', data)).not.toHaveProperty(field);
  });

  test('reads the count of dropped regeneration marks', () => {
    expect(sourceOf('s1', { sync: { regenerationDropped: 3 } })).toMatchObject({ regenerationDropped: 3 });
  });

  test.each([['3'], [null], [true], [{ count: 3 }]])('ignores a regenerationDropped of %j', (value) => {
    expect(sourceOf('s1', { sync: { regenerationDropped: value } })).not.toHaveProperty('regenerationDropped');
  });

  test('a malformed failedRuns or paused takes its default', () => {
    expect(sourceOf('s1', { sync: { failedRuns: '2', paused: 'yes' } })).toMatchObject({ failedRuns: 0, paused: false });
  });

  test('a sync value that is not a record is ignored', () => {
    expect(sourceOf('s1', { sync: 'x', lease: 4, sections: 'x', batch: 4 })).toEqual({ id: 's1', failedRuns: 0, paused: false, chips: [] });
  });
});

describe('section chips', () => {
  test.each([
    ['a state with a hash', { hash: 'h' }, 'hasLesson'],
    ['a state with no field', {}, 'notImported'],
    ['a not imported state', { notImported: true }, 'notImported'],
    ['a short section', { hash: 'h', short: true }, 'short'],
    ['a failure below the hold', { failures: { hash: 'h', count: HOLD_AFTER - 1 } }, 'failed'],
    ['a failure at the hold', { failures: { hash: 'h', count: HOLD_AFTER } }, 'held'],
    ['a missing section', { hash: 'h', missing: true }, 'missing'],
    ['a section of another Doc', { inOtherSource: true }, 'inOtherSource'],
  ])('%s gives %s', (_name, state, expected) => {
    expect(stateOf(state)).toBe(expected);
  });

  test.each([
    ['missing over inOtherSource', { missing: true, inOtherSource: true }, 'missing'],
    ['inOtherSource over held', { inOtherSource: true, failures: { hash: 'h', count: HOLD_AFTER } }, 'inOtherSource'],
    ['missing over held', { missing: true, failures: { hash: 'h', count: HOLD_AFTER } }, 'missing'],
    ['held over failed', { failures: { hash: 'h', count: HOLD_AFTER + 1 }, hash: 'h' }, 'held'],
    ['failed over notImported', { failures: { hash: 'h', count: 1 }, notImported: true }, 'failed'],
    ['failed over short', { failures: { hash: 'h', count: 1 }, short: true, hash: 'h' }, 'failed'],
    ['notImported over short', { notImported: true, short: true }, 'notImported'],
    ['short over hasLesson', { short: true, hash: 'h' }, 'short'],
  ])('%s', (_name, state, expected) => {
    expect(stateOf(state)).toBe(expected);
  });

  test('a section in the batch waits over held and failed', () => {
    const chips = chipsOf({ '1': { failures: { hash: 'h', count: HOLD_AFTER } }, '2': { hash: 'h' } }, { '1': {}, '2': {} });
    expect(chips.map(({ state }) => state)).toEqual(['waiting', 'waiting']);
  });

  test('missing and inOtherSource win over waiting', () => {
    const chips = chipsOf({ '1': { missing: true }, '2': { inOtherSource: true } }, { '1': {}, '2': {} });
    expect(chips.map(({ state }) => state)).toEqual(['missing', 'inOtherSource']);
  });

  test('an id only in the batch gives a waiting chip', () => {
    expect(chipsOf({}, { '7': {} })).toEqual([{ id: '7', state: 'waiting' }]);
  });

  test('chips sort by id with numeric collation', () => {
    const chips = chipsOf({ '10': { hash: 'h' }, '2': { hash: 'h' }, '1': { hash: 'h' } }, { '3': {} });
    expect(chips.map(({ id }) => id)).toEqual(['1', '2', '3', '10']);
  });

  test('a malformed section state shows not imported', () => {
    expect(chipsOf({ '1': 'x', '2': { failures: 'a', hash: 4 } }).map(({ state }) => state)).toEqual(['notImported', 'notImported']);
  });
});

describe('inProgress and progressEnds', () => {
  const base: Source = { id: 's1', failedRuns: 0, paused: false, chips: [] };

  test('a young lease is in progress until its end', () => {
    const source = { ...base, leaseAt: NOW - 1_000 };
    expect(inProgress(source, NOW)).toBe(true);
    expect(progressEnds(source, NOW)).toBe(NOW - 1_000 + SYNC_TIMEOUT_MS);
  });

  test('an old lease is not in progress', () => {
    const source = { ...base, leaseAt: NOW - SYNC_TIMEOUT_MS };
    expect(inProgress(source, NOW)).toBe(false);
    expect(progressEnds(source, NOW)).toBeUndefined();
  });

  test('a young request newer than the last run is in progress', () => {
    const source = { ...base, requestedAt: NOW - 2_000, lastRunAt: NOW - 5_000 };
    expect(inProgress(source, NOW)).toBe(true);
    expect(progressEnds(source, NOW)).toBe(NOW - 2_000 + SYNC_TIMEOUT_MS);
  });

  test('a young request with no last run is in progress', () => {
    expect(inProgress({ ...base, requestedAt: NOW - 2_000 }, NOW)).toBe(true);
  });

  test('a request older than the last run is not in progress', () => {
    expect(inProgress({ ...base, requestedAt: NOW - 5_000, lastRunAt: NOW - 2_000 }, NOW)).toBe(false);
  });

  test('an old request is not in progress', () => {
    expect(inProgress({ ...base, requestedAt: NOW - SYNC_TIMEOUT_MS - 1 }, NOW)).toBe(false);
  });

  test('the end is the earliest of a lease and a request', () => {
    const source = { ...base, leaseAt: NOW - 1_000, requestedAt: NOW - 9_000 };
    expect(progressEnds(source, NOW)).toBe(NOW - 9_000 + SYNC_TIMEOUT_MS);
  });

  test('a source with neither is idle', () => {
    expect(inProgress(base, NOW)).toBe(false);
    expect(progressEnds(base, NOW)).toBeUndefined();
  });
});

describe('docUrl', () => {
  test('points to the Google Docs editor of the Doc', () => {
    const url = new URL(docUrl('doc-a'));
    expect(url.hostname).toBe('docs.google.com');
    expect(url.pathname).toBe('/document/d/doc-a/edit');
  });

  test('encodes the Doc id', () => {
    expect(new URL(docUrl('a/b')).pathname).toBe('/document/d/a%2Fb/edit');
  });
});

describe('formatRunTime', () => {
  const run = Date.parse('2026-12-09T17:30:00Z');

  test('formats in the learner zone and the English locale', () => {
    expect(formatRunTime(run, 'en', 'Europe/Berlin')).toBe('Dec 9, 18:30');
  });

  test('formats in the Polish locale', () => {
    expect(formatRunTime(run, 'pl', 'Europe/Berlin')).toBe('9 gru, 18:30');
  });
});

test('the sync timeout matches the documented parameter', () => {
  expect(SYNC_TIMEOUT_MS).toBe(1_800_000);
  expect(parameters).toContain('| `syncSource` limits | timeout 1,800 s,');
});
