import { vi } from 'vitest';
import type { LearnerPort, LearnerState } from './learner/port.ts';

export function fakeLearner(state: LearnerState): LearnerPort {
  return {
    watch: vi.fn((_uid, _timeZone, listener) => {
      listener(state);
      return () => undefined;
    }),
    write: vi.fn(() => Promise.resolve()),
  };
}
