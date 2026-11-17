export type Outcome = 'correct' | 'alt' | 'typo' | 'hint' | 'wrong' | 'skip';

export type LogRating = 1 | 2 | 3;

const RATINGS: Record<Outcome, LogRating> = { correct: 3, alt: 3, typo: 2, hint: 1, wrong: 1, skip: 1 };

export const ratingOf = (outcome: Outcome): LogRating => RATINGS[outcome];
