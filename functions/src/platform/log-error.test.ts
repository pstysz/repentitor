import { healthHourSchema } from '@repentitor/core/store/platform-health';
import type { Firestore } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { describe, expect, test, vi } from 'vitest';
import { healthCount, logError } from './log-error.ts';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { increment: (n: number) => n } }));

const NOW = Date.UTC(2026, 11, 15, 13, 30);

const fakeDb = (set: (data: unknown, options: unknown) => Promise<unknown>) => {
  const paths: string[] = [];
  const db = {
    doc: (path: string) => {
      paths.push(path);
      return { set };
    },
  } as unknown as Firestore;
  return { db, paths };
};

describe('healthCount', () => {
  test('sets the increments on the hour document with merge', async () => {
    const set = vi.fn().mockResolvedValue(undefined);
    const { db, paths } = fakeDb(set);
    const count = healthCount({ db, now: () => NOW, write: vi.fn() });
    await count({ errors: { syncSource: 1 }, docs: { ok: 2 }, sync: { ok: 1 }, fcm: { sent: 3, failed: 1 } });
    expect(paths).toEqual(['platform/health/hours/2026-12-15T13']);
    expect(set).toHaveBeenCalledWith({ errors: { syncSource: 1 }, docs: { ok: 2 }, sync: { ok: 1 }, fcm: { sent: 3, failed: 1 } }, { merge: true });
  });

  test('leaves out fields of 0 and writes nothing when no counter is left', async () => {
    const set = vi.fn().mockResolvedValue(undefined);
    const { db } = fakeDb(set);
    const count = healthCount({ db, now: () => NOW, write: vi.fn() });
    await count({ fcm: { sent: 2, failed: 0 }, docs: { ok: 0, failed: 0 } });
    await count({ sync: {} });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({ fcm: { sent: 2 } }, { merge: true });
  });

  test('holds no uid and parses with the hour schema', async () => {
    const set = vi.fn().mockResolvedValue(undefined);
    const { db } = fakeDb(set);
    const write = vi.fn();
    await logError({ write, count: healthCount({ db, now: () => NOW, write }) }, 'syncSource', { message: 'syncError', uid: 'u1', sourceId: 's1' });
    await healthCount({ db, now: () => NOW, write })({ docs: { ok: 1 }, sync: { failed: 1 } });
    for (const [data] of set.mock.calls) {
      expect(JSON.stringify(data)).not.toContain('u1');
      expect(healthHourSchema.safeParse(data).success).toBe(true);
    }
    expect(set).toHaveBeenCalledTimes(2);
  });

  test('a rejecting set logs one WARNING line and resolves', async () => {
    const set = vi.fn().mockRejectedValue(new Error('secret detail u1'));
    const { db } = fakeDb(set);
    const write = vi.fn();
    await expect(healthCount({ db, now: () => NOW, write })({ errors: { syncSource: 1 } })).resolves.toBeUndefined();
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith({ severity: 'WARNING', message: 'healthCountFailed' });
  });

  test('a throwing doc call logs one WARNING line and resolves', async () => {
    const db = {
      doc: () => {
        throw new Error('bad');
      },
    } as unknown as Firestore;
    const write = vi.fn();
    await expect(healthCount({ db, now: () => NOW, write })({ errors: { syncSource: 1 } })).resolves.toBeUndefined();
    expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'WARNING', message: 'healthCountFailed' });
  });
});

describe('logError', () => {
  test('writes the entry with severity ERROR before it counts the function', async () => {
    const order: string[] = [];
    const write = vi.fn((entry: LogEntry) => void order.push(`write:${entry.message}`));
    const count = vi.fn(async () => void order.push('count'));
    await logError({ write, count }, 'clientError', { message: 'clientError', code: 'x' });
    expect(order).toEqual(['write:clientError', 'count']);
    expect(write).toHaveBeenCalledWith({ message: 'clientError', code: 'x', severity: 'ERROR' });
    expect(count).toHaveBeenCalledWith({ errors: { clientError: 1 } });
  });

  test('the severity of the entry is ERROR even when the entry sets another', async () => {
    const write = vi.fn();
    await logError({ write, count: vi.fn().mockResolvedValue(undefined) }, 'budgetHandler', { message: 'm', severity: 'INFO' });
    expect(write).toHaveBeenCalledWith({ message: 'm', severity: 'ERROR' });
  });
});
