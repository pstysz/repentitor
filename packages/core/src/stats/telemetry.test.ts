import { describe, expect, test } from 'vitest';
import { storedDaySchema } from '../store/entry.ts';
import { ASK_TELEMETRY, addTelemetry, answerTelemetry, HINT_TELEMETRY, sessionTelemetry, telemetryIncrements } from './telemetry.ts';

describe('addTelemetry', () => {
  test('sums answers by card type and outcome', () => {
    const sum = [answerTelemetry('vocab', 'correct'), answerTelemetry('vocab', 'correct'), answerTelemetry('vocab', 'skip')].reduce(addTelemetry);
    expect(sum).toEqual({ answers: { vocab: { correct: 2, skip: 1 } } });
  });

  test('sums hints', () => {
    expect([HINT_TELEMETRY, HINT_TELEMETRY, HINT_TELEMETRY].reduce(addTelemetry)).toEqual({ hints: { l1: 3 } });
  });

  test('sums asks', () => {
    expect(addTelemetry(ASK_TELEMETRY, ASK_TELEMETRY)).toEqual({ ask: 2 });
  });

  test('counts a weak session that the stored day accepts', () => {
    const telemetry = sessionTelemetry('weak');
    expect(telemetry).toEqual({ sessions: { weak: 1 } });
    expect(storedDaySchema.parse({ telemetry })).toEqual({ telemetry: { sessions: { weak: 1 } } });
  });

  test('keeps only the touched keys', () => {
    expect(addTelemetry(sessionTelemetry('quick'), sessionTelemetry('redo'))).toEqual({ sessions: { quick: 1, redo: 1 } });
    expect(addTelemetry({}, {})).toEqual({});
  });
});

describe('sessionTelemetry', () => {
  test('counts an own words session', () => {
    expect(sessionTelemetry('own')).toEqual({ sessions: { own: 1 } });
  });
});

describe('sessionTelemetry hard', () => {
  test('counts a hard entries session that the stored day accepts', () => {
    const telemetry = sessionTelemetry('hard');
    expect(telemetry).toEqual({ sessions: { hard: 1 } });
    expect(storedDaySchema.parse({ telemetry })).toEqual({ telemetry: { sessions: { hard: 1 } } });
  });
});

describe('telemetryIncrements', () => {
  test('writes one leaf per counter under the day', () => {
    const telemetry = addTelemetry(sessionTelemetry('quick'), answerTelemetry('fix', 'typo'));
    const writes = telemetryIncrements('2026-11-27', telemetry);
    expect(writes).toHaveLength(2);
    expect(writes).toEqual(
      expect.arrayContaining([
        { path: ['days', '27', 'telemetry', 'sessions', 'quick'], value: 1 },
        { path: ['days', '27', 'telemetry', 'answers', 'fix', 'typo'], value: 1 },
      ]),
    );
  });

  test('writes the flat counters and hints', () => {
    const writes = telemetryIncrements('2026-11-05', { hints: { l1: 2, l2: 1 }, ask: 1, reports: 3 });
    expect(writes).toHaveLength(4);
    expect(writes).toEqual(
      expect.arrayContaining([
        { path: ['days', '05', 'telemetry', 'hints', 'l1'], value: 2 },
        { path: ['days', '05', 'telemetry', 'hints', 'l2'], value: 1 },
        { path: ['days', '05', 'telemetry', 'ask'], value: 1 },
        { path: ['days', '05', 'telemetry', 'reports'], value: 3 },
      ]),
    );
  });

  test('gives nothing for an empty telemetry', () => {
    expect(telemetryIncrements('2026-11-27', {})).toEqual([]);
  });
});
