import { readFileSync } from 'node:fs';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { configValues, main, writeModelSettings } from './platform-config.ts';

const values = configValues(readFileSync(new URL('../docs/parameters.md', import.meta.url), 'utf8'));

let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'platform-config');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  await db.doc(platformConfigPath()).delete();
});

describe('writeModelSettings on the emulator', () => {
  test('writes the model settings and keeps the service state and the registration switch', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'normal', switches: { registration: 'open' } });
    await writeModelSettings(db, values);
    const data = (await db.doc(platformConfigPath()).get()).data();
    expect(data).toEqual({ ...values, serviceState: 'normal', switches: { registration: 'open' } });
    expect(serviceStateOf(data)).toBe('normal');
  });

  test('a rerun replaces the four groups whole', async () => {
    await db.doc(platformConfigPath()).set({
      serviceState: 'normal',
      prices: { 'old-model': { input: 1, output: 1, cacheWrite5m: 1, cacheRead: 1 } },
      taskClasses: { hint: { model: 'claude-opus-5-5', effort: 'high', maxTokens: 1 } },
    });
    await writeModelSettings(db, values);
    const data = (await db.doc(platformConfigPath()).get()).data();
    expect(data?.prices['old-model']).toBeUndefined();
    expect(data?.taskClasses.hint.model).toBe('claude-haiku-5-5');
    expect(data?.serviceState).toBe('normal');
  });
});

describe('platform-config main on the emulator', () => {
  test('logs the written fields and the stored service state', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'normal' });
    const log = vi.fn();
    expect(await main(['--project', 'demo-repentitor'], { db: () => db, log })).toBe(0);
    expect(log).toHaveBeenCalledWith('written: prices, batchFactor, limits, taskClasses');
    expect(log).toHaveBeenCalledWith('serviceState: normal');
  });
});
