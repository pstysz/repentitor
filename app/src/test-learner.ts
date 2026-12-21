import { vi } from 'vitest';
import type { MarkStore, Marks } from './learner/marks.ts';
import type { LearnerPort, LearnerState } from './learner/port.ts';

export function fakeLearner(state: LearnerState): LearnerPort {
  return {
    watch: vi.fn((_uid, _timeZone, listener) => {
      listener(state);
      return () => undefined;
    }),
    write: vi.fn(() => Promise.resolve()),
    refreshLessons: vi.fn(),
    reread: vi.fn(),
    pendingWrites: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
  };
}

export function liveLearner(state: LearnerState): { port: LearnerPort; emit: (next: LearnerState) => void } {
  const port = fakeLearner(state);
  return {
    port,
    emit: (next) => {
      for (const [, , listener] of vi.mocked(port.watch).mock.calls) listener(next);
    },
  };
}

export function memoryMarkStore(): MarkStore {
  const values = new Map<string, Marks>();
  return {
    read: (uid) => values.get(uid) ?? {},
    write: (uid, marks) => {
      values.set(uid, marks);
    },
  };
}
