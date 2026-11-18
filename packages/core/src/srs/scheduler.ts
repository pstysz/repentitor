import { DefaultScheduler } from 'ts-fsrs';

export type Scheduler = DefaultScheduler<'FSRS-7'>;

export const createScheduler = ({ fuzz = true }: { readonly fuzz?: boolean } = {}): Promise<Scheduler> =>
  DefaultScheduler({ desiredRetention: 0.9, enableFuzz: fuzz });

export const firstRatings = (
  scheduler: Scheduler,
): {
  readonly againStability: number;
  readonly againStabilityFast: number;
  readonly goodDifficulty: number;
  readonly goodFastRatio: number;
} => {
  const now = new Date(Date.UTC(2026, 0, 1));
  const rated = (grade: 1 | 3) => scheduler.review({ card: scheduler.newCard({ now, cardId: 'first-ratings' }), grade, now }).card;
  const again = rated(1);
  const good = rated(3);
  return {
    againStability: again.stability,
    againStabilityFast: again.stabilityFast,
    goodDifficulty: good.difficulty,
    goodFastRatio: good.stabilityFast / good.stability,
  };
};
