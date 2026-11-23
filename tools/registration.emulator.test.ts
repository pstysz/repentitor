import { platformConfigPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { setRegistration } from './registration.ts';

let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'registration');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  await db.doc(platformConfigPath()).delete();
});

describe('setRegistration on the emulator', () => {
  test('creates the document when it is missing', async () => {
    expect(await setRegistration(db, 'open')).toBe('open');
    expect((await db.doc(platformConfigPath()).get()).data()).toEqual({ switches: { registration: 'open' } });
  });

  test('changes only the registration switch', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'maintenance', switches: { registration: 'open', other: 'x' } });
    expect(await setRegistration(db, 'closed')).toBe('closed');
    expect((await db.doc(platformConfigPath()).get()).data()).toEqual({
      serviceState: 'maintenance',
      switches: { registration: 'closed', other: 'x' },
    });
  });
});
