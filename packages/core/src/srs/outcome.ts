export type Outcome = 'correct' | 'alt' | 'typo' | 'initials' | 'hint' | 'wrong' | 'skip';

export type RatedOutcome = Exclude<Outcome, 'skip'>;

export type LogRating = 1 | 2 | 3;

const RATINGS: Record<RatedOutcome, LogRating> = { correct: 3, alt: 3, typo: 2, initials: 2, hint: 1, wrong: 1 };

export const ratingOf = (outcome: RatedOutcome): LogRating => RATINGS[outcome];

type OutcomeClass = 'right' | 'typo' | 'wrong';

const CLASSES: Record<RatedOutcome, OutcomeClass> = { correct: 'right', alt: 'right', typo: 'typo', initials: 'typo', hint: 'typo', wrong: 'wrong' };

export const classOf = (outcome: RatedOutcome): OutcomeClass => CLASSES[outcome];
