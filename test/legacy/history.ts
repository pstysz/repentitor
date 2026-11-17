import { intIn, pick, type Random } from '../support/random.ts';
import type { Legacy, LegacySrsState } from './source.ts';

const MINUTE = 60_000;
const GAPS = [10 * MINUTE, 3 * 60 * MINUTE, 1440 * MINUTE, 3 * 1440 * MINUTE, 9 * 1440 * MINUTE, 40 * 1440 * MINUTE];
const LEGACY_OUTCOMES = ['correct', 'correct', 'typo', 'wrong'];

const gap = (random: Random): number => Math.round(pick(random, GAPS) * (0.5 + random()));

export const legacyHistory = (legacy: Legacy, random: Random, end: number, maxAnswers = 20): LegacySrsState => {
  const gaps = Array.from({ length: intIn(random, 1, maxAnswers) }, () => gap(random));
  let now = end - gaps.reduce((sum, each) => sum + each, 0);
  let state: LegacySrsState | null = null;
  for (const each of gaps) {
    state = legacy.nextSrs(state, pick(random, LEGACY_OUTCOMES), now);
    now += each;
  }
  return structuredClone(state as LegacySrsState);
};
