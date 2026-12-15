import type { ModelFeatures } from '@repentitor/core/store/platform-config';
import type { Firestore } from 'firebase/firestore';
import { onSnapshot } from 'firebase/firestore';
import { beforeEach, expect, test, vi } from 'vitest';
import { firestoreServiceStatePort } from './firestore-service-state.ts';
import type { ServiceState } from './ServiceState.tsx';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, path: string) => ({ path })),
  onSnapshot: vi.fn(() => () => undefined),
}));

const db = { kind: 'db' } as unknown as Firestore;

type Call = [{ path: string }, (snapshot: { data: () => unknown }) => void, (error: Error) => void];

beforeEach(() => {
  vi.mocked(onSnapshot).mockReset();
  vi.mocked(onSnapshot).mockReturnValue(() => undefined);
});

function watched(): { states: [ServiceState, ModelFeatures][]; call: Call } {
  const states: [ServiceState, ModelFeatures][] = [];
  firestoreServiceStatePort(db).watch((state, features) => states.push([state, features]));
  return { states, call: vi.mocked(onSnapshot).mock.calls[0] as unknown as Call };
}

test('the port listens to platform/config and returns the unsubscribe', () => {
  const stop = vi.fn();
  vi.mocked(onSnapshot).mockReturnValueOnce(stop);
  const unsubscribe = firestoreServiceStatePort(db).watch(() => undefined);
  expect(vi.mocked(onSnapshot).mock.calls[0]?.[0]).toEqual({ path: 'platform/config' });
  unsubscribe();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('a snapshot maps to its service state and its model features switch', () => {
  const { states, call } = watched();
  call[1]({ data: () => ({ serviceState: 'maintenance' }) });
  call[1]({ data: () => ({ serviceState: 'hardStop', switches: { modelFeatures: 'on' } }) });
  call[1]({ data: () => ({ serviceState: 'normal', switches: { modelFeatures: 'off' } }) });
  expect(states).toEqual([
    ['maintenance', 'on'],
    ['hardStop', 'on'],
    ['normal', 'off'],
  ]);
});

test('an absent document is normal with the model features on', () => {
  const { states, call } = watched();
  call[1]({ data: () => undefined });
  expect(states).toEqual([['normal', 'on']]);
});

test('an invalid document is a hard stop with the model features off', () => {
  const { states, call } = watched();
  call[1]({ data: () => ({ switches: { modelFeatures: 'maybe' } }) });
  expect(states).toEqual([['hardStop', 'off']]);
});

test('an error keeps the last state', () => {
  const { states, call } = watched();
  call[1]({ data: () => ({ serviceState: 'hardStop' }) });
  call[2](new Error('permission-denied'));
  expect(states).toEqual([['hardStop', 'on']]);
});
