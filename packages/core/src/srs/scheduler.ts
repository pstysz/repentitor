import { DefaultScheduler } from 'ts-fsrs';

export type Scheduler = DefaultScheduler<'FSRS-7'>;

export const createScheduler = (): Promise<Scheduler> => DefaultScheduler({ desiredRetention: 0.9, enableFuzz: true });

export const firstRatings = (
  scheduler: Scheduler,
): { readonly againStability: number; readonly againStabilityFast: number; readonly goodDifficulty: number } => {
  const now = new Date(Date.UTC(2026, 0, 1));
  const rated = (grade: 1 | 3) => scheduler.review({ card: scheduler.newCard({ now, cardId: 'first-ratings' }), grade, now }).card;
  const again = rated(1);
  return { againStability: again.stability, againStabilityFast: again.stabilityFast, goodDifficulty: rated(3).difficulty };
};
