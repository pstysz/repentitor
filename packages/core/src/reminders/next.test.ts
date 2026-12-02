import { describe, expect, test } from 'vitest';
import { BERLIN } from '../test-support.ts';
import { floorToStep, nextReminderAt, REMINDER_STEP_MINUTES } from './next.ts';

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

describe('nextReminderAt', () => {
  test('off returns undefined', () => {
    const now = Date.UTC(2027, 0, 13, 9, 0);
    expect(nextReminderAt({ on: false, time: '19:00', days: EVERY_DAY }, BERLIN, now)).toBeUndefined();
  });

  test('no weekday returns undefined', () => {
    const now = Date.UTC(2027, 0, 13, 9, 0);
    expect(nextReminderAt({ on: true, time: '19:00', days: [] }, BERLIN, now)).toBeUndefined();
  });

  describe('a week with one day', () => {
    const schedule = { on: true, time: '18:30', days: [3] };

    test.each([
      ['before the time', Date.UTC(2027, 0, 13, 9, 0), Date.UTC(2027, 0, 13, 17, 30)],
      ['at the time', Date.UTC(2027, 0, 13, 17, 30), Date.UTC(2027, 0, 20, 17, 30)],
      ['a minute after the time', Date.UTC(2027, 0, 13, 17, 31), Date.UTC(2027, 0, 20, 17, 30)],
    ])('%s', (_name, now, expected) => {
      expect(nextReminderAt(schedule, BERLIN, now)).toBe(expected);
    });
  });

  test('the result lies strictly after now', () => {
    const schedule = { on: true, time: '18:30', days: [3, 5] };
    const now = Date.UTC(2027, 0, 13, 17, 30);
    expect(nextReminderAt(schedule, BERLIN, now)).toBe(Date.UTC(2027, 0, 15, 17, 30));
  });

  test('the local date of now decides the day, not the UTC date', () => {
    const schedule = { on: true, time: '00:30', days: [4] };
    const now = Date.UTC(2027, 0, 13, 23, 45);
    expect(nextReminderAt(schedule, BERLIN, now)).toBe(Date.UTC(2027, 0, 20, 23, 30));
  });

  const steps = Array.from({ length: (24 * 60) / REMINDER_STEP_MINUTES }, (_, index) => {
    const minutes = index * REMINDER_STEP_MINUTES;
    return [Math.floor(minutes / 60), minutes % 60] as const;
  });

  test.each(steps)('each time step %i:%i', (hour, minute) => {
    const now = Date.UTC(2027, 0, 12, 22, 59);
    const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    expect(nextReminderAt({ on: true, time, days: EVERY_DAY }, BERLIN, now)).toBe(Date.UTC(2027, 0, 13, hour - 1, minute));
  });

  test('across the spring daylight saving change', () => {
    const now = Date.UTC(2027, 2, 27, 11, 0);
    expect(nextReminderAt({ on: true, time: '19:00', days: [7] }, BERLIN, now)).toBe(Date.UTC(2027, 2, 28, 17, 0));
  });

  test('across the autumn daylight saving change', () => {
    const now = Date.UTC(2027, 9, 30, 10, 0);
    expect(nextReminderAt({ on: true, time: '19:00', days: [7] }, BERLIN, now)).toBe(Date.UTC(2027, 9, 31, 18, 0));
  });

  test('a time in the spring gap', () => {
    const now = Date.UTC(2027, 2, 27, 11, 0);
    expect(nextReminderAt({ on: true, time: '02:30', days: [7] }, BERLIN, now)).toBe(Date.UTC(2027, 2, 28, 1, 30));
  });

  test('a time in the autumn overlap', () => {
    const now = Date.UTC(2027, 9, 30, 10, 0);
    expect(nextReminderAt({ on: true, time: '02:30', days: [7] }, BERLIN, now)).toBe(Date.UTC(2027, 9, 31, 0, 30));
  });

  test('another zone', () => {
    const now = Date.UTC(2027, 0, 13, 12, 0);
    expect(nextReminderAt({ on: true, time: '09:00', days: [1] }, 'America/New_York', now)).toBe(Date.UTC(2027, 0, 18, 14, 0));
  });
});

describe('floorToStep', () => {
  test.each([
    ['18:30', '18:30'],
    ['18:32', '18:30'],
    ['18:34', '18:30'],
    ['23:58', '23:55'],
    ['00:04', '00:00'],
  ])('%s gives %s', (time, expected) => {
    expect(floorToStep(time)).toBe(expected);
  });
});
