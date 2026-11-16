import type { Outcome } from './outcome.ts';
import type { EntryState } from './state.ts';
import { DAY } from './time.ts';

const SUGGEST_WRONG_COUNT = 3;
const REMOVE_RUN = 3;

export const AUTO_REMOVE_GAP = 3 * DAY - 3 * 3_600_000;

const isWrong = (outcome: Outcome): boolean => outcome === 'wrong' || outcome === 'skip';
const isRight = (outcome: Outcome): boolean => outcome === 'correct' || outcome === 'alt';

export const suggestHard = (state: EntryState): boolean => {
  if (state.hard?.state === 'hard') return false;
  const since = state.hard?.at ?? 0;
  return state.recent.filter((answer) => isWrong(answer.o) && answer.t > since).length >= SUGGEST_WRONG_COUNT;
};

export const autoRemoveHard = (state: EntryState, now: number): EntryState => {
  const { hard } = state;
  if (hard?.state !== 'hard') return state;
  const run = state.recent.slice(-REMOVE_RUN);
  const removable =
    run.length === REMOVE_RUN &&
    run.every((answer) => isRight(answer.o)) &&
    run.every((answer, i) => (i === 0 ? answer.t >= hard.at : answer.t - (run[i - 1]?.t ?? Number.NaN) >= AUTO_REMOVE_GAP));
  return removable ? { ...state, hard: { state: 'off', at: now, auto: true } } : state;
};
