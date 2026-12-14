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

function watched(): { states: ServiceState[]; call: Call } {
  const states: ServiceState[] = [];
  firestoreServiceStatePort(db).watch((state) => states.push(state));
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

test('a snapshot maps to its service state', () => {
  const { states, call } = watched();
  call[1]({ data: () => ({ serviceState: 'maintenance' }) });
  call[1]({ data: () => ({ serviceState: 'hardStop' }) });
  call[1]({ data: () => ({ serviceState: 'normal' }) });
  expect(states).toEqual(['maintenance', 'hardStop', 'normal']);
});

test('an absent document is normal', () => {
  const { states, call } = watched();
  call[1]({ data: () => undefined });
  expect(states).toEqual(['normal']);
});

test('an error keeps the last state', () => {
  const { states, call } = watched();
  call[1]({ data: () => ({ serviceState: 'hardStop' }) });
  call[2](new Error('permission-denied'));
  expect(states).toEqual(['hardStop']);
});
