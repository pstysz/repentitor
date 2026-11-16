import type { DefaultSchedulerCard } from 'ts-fsrs';
import { describe, expect, expectTypeOf, test } from 'vitest';
import { createScheduler, type EntryState, newEntry } from '../index.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');

describe('newEntry', () => {
  test('holds every card field and the entry fields', async () => {
    const entry = newEntry(await createScheduler(), 'L01:i1', NOW);
    expect(Object.keys(entry).sort()).toEqual(
      [
        'cardId',
        'difficulty',
        'dueAt',
        'hard',
        'lapses',
        'lastReviewAt',
        'learningStep',
        'reps',
        'recent',
        'scheduleStatus',
        'scheduledDays',
        'stability',
        'stabilityFast',
        'state',
        'v',
      ].sort(),
    );
    expect(Object.values(entry).every((value) => value !== undefined)).toBe(true);
  });

  test('uses the key as cardId and epoch ms', async () => {
    const entry = newEntry(await createScheduler(), 'L01:i1', NOW);
    expect(entry).toMatchObject({ cardId: 'L01:i1', dueAt: NOW, lastReviewAt: null, state: 0, v: 1, hard: null, recent: [] });
  });

  test('EntryState keys match the installed card type', () => {
    expectTypeOf<keyof EntryState>().toEqualTypeOf<keyof DefaultSchedulerCard<'FSRS-7'> | 'v' | 'recent' | 'hard'>();
  });
});
