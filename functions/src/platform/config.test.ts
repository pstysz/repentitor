import { platformConfigPath } from '@repentitor/core/store/paths';
import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { readConfig } from './config.ts';

const fakeDb = (get: () => Promise<unknown>) => {
  const paths: string[] = [];
  const db = {
    doc: (path: string) => {
      paths.push(path);
      return { get };
    },
  } as unknown as Firestore;
  return { db, paths };
};

describe('readConfig', () => {
  test('resolves to the data of the platform config document', async () => {
    const get = vi.fn().mockResolvedValue({ data: () => ({ serviceState: 'normal' }) });
    const { db, paths } = fakeDb(get);
    await expect(readConfig(db)).resolves.toEqual({ serviceState: 'normal' });
    expect(paths).toEqual([platformConfigPath()]);
  });

  test('rejects with unavailable when the read fails', async () => {
    const { db } = fakeDb(vi.fn().mockRejectedValue(new Error('down')));
    await expect(readConfig(db)).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
  });
});
