import { describe, expect, test } from 'vitest';
import { liveRecords, type ReviewLogRecord } from './record.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');

const record = (patch: Partial<ReviewLogRecord> = {}): ReviewLogRecord => ({
  k: 'L01:i1',
  t: NOW,
  g: 1,
  o: 'wrong',
  ms: 3000,
  fix: null,
  ...patch,
});

describe('liveRecords', () => {
  test('drops a corrected record', () => {
    const log = { a: record(), b: record({ g: 3, o: 'alt', fix: 'a' }) };
    expect(Object.keys(liveRecords(log))).toEqual(['b']);
  });

  test('keeps records nobody corrects', () => {
    const log = { a: record(), b: record({ k: 'L01:i2' }) };
    expect(Object.keys(liveRecords(log))).toEqual(['a', 'b']);
  });
});
