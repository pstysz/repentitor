import { Timestamp } from 'firebase/firestore';
import { beforeEach, describe, expect, it } from 'vitest';
import { localMarkStore, memoryMarkStore, monthsThrough, watermark } from './marks';

describe('localMarkStore', () => {
  beforeEach(() => localStorage.clear());

  it('writes and reads back the marks under the uid key', () => {
    const marks = { lessons: { seconds: 1, nanoseconds: 123456789, count: 3 }, statsMonth: '2026-11', statsCount: 2 };
    localMarkStore(localStorage).write('u1', marks);
    expect(JSON.parse(localStorage.getItem('repentitor.marks.u1') ?? '')).toEqual(marks);
    expect(localMarkStore(localStorage).read('u1')).toEqual(marks);
  });

  it('reads an empty object for a missing key', () => {
    expect(localMarkStore(localStorage).read('u1')).toEqual({});
  });

  it('reads an empty object for corrupt JSON', () => {
    localStorage.setItem('repentitor.marks.u1', '{');
    expect(localMarkStore(localStorage).read('u1')).toEqual({});
  });

  it('keeps the earlier marks when the storage write throws', () => {
    localStorage.setItem('repentitor.marks.u1', JSON.stringify({ statsMonth: '2026-10' }));
    const failing = Object.assign(Object.create(localStorage), {
      getItem: (key: string) => localStorage.getItem(key),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    }) as Storage;
    const store = localMarkStore(failing);
    expect(() => store.write('u1', { statsMonth: '2026-11' })).not.toThrow();
    expect(store.read('u1')).toEqual({ statsMonth: '2026-10' });
  });

  it('keeps separate values per uid', () => {
    const store = localMarkStore(localStorage);
    store.write('u1', { statsMonth: '2026-10' });
    store.write('u2', { statsMonth: '2026-11' });
    expect(store.read('u1')).toEqual({ statsMonth: '2026-10' });
    expect(store.read('u2')).toEqual({ statsMonth: '2026-11' });
  });
});

describe('memoryMarkStore', () => {
  it('keeps separate values per uid', () => {
    const store = memoryMarkStore();
    store.write('u1', { statsMonth: '2026-10' });
    expect(store.read('u1')).toEqual({ statsMonth: '2026-10' });
    expect(store.read('u2')).toEqual({});
  });
});

describe('watermark', () => {
  const doc = (seconds: number, nanoseconds: number, pending = false) => ({
    updatedAt: new Timestamp(seconds, nanoseconds),
    pending,
  });

  it('returns the largest timestamp, seconds first then nanoseconds', () => {
    expect(watermark([doc(5, 900), doc(7, 1), doc(7, 2), doc(6, 999)], undefined)).toEqual({ seconds: 7, nanoseconds: 2 });
  });

  it('skips a pending document and a non-Timestamp updatedAt', () => {
    const docs = [doc(5, 0), doc(9, 0, true), { updatedAt: null, pending: false }, { updatedAt: { seconds: 20, nanoseconds: 0 }, pending: false }];
    expect(watermark(docs, undefined)).toEqual({ seconds: 5, nanoseconds: 0 });
  });

  it('returns previous when there are no documents', () => {
    const previous = { seconds: 3, nanoseconds: 4 };
    expect(watermark([], previous)).toEqual(previous);
    expect(watermark([], undefined)).toBeUndefined();
  });

  it('never replaces previous with a smaller result', () => {
    const previous = { seconds: 10, nanoseconds: 5 };
    expect(watermark([doc(10, 4), doc(9, 999)], previous)).toEqual(previous);
    expect(watermark([doc(10, 6)], previous)).toEqual({ seconds: 10, nanoseconds: 6 });
  });
});

describe('monthsThrough', () => {
  it('lists consecutive months', () => {
    expect(monthsThrough('2026-11', '2026-12')).toEqual(['2026-11', '2026-12']);
  });

  it('crosses the year', () => {
    expect(monthsThrough('2026-12', '2027-01')).toEqual(['2026-12', '2027-01']);
  });

  it('returns one month for equal bounds', () => {
    expect(monthsThrough('2026-11', '2026-11')).toEqual(['2026-11']);
  });
});
