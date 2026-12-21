import { type RatedOutcome, ratingOf } from '../srs/outcome.ts';
import { addCounters, answerCounters, type DayCounters, emptyCounters, overrideCounters } from '../stats/day.ts';
import type { SessionCard } from './card.ts';

export type Mark = 'pass' | 'again';

export type Run = {
  readonly queue: readonly SessionCard[];
  readonly at: number;
  readonly marks: readonly (Mark | null)[];
  readonly relearned: readonly string[];
  readonly skipped: readonly string[];
  readonly tally: DayCounters;
};

export const startRun = (cards: readonly SessionCard[]): Run => ({
  queue: cards,
  at: 0,
  marks: [],
  relearned: [],
  skipped: [],
  tally: emptyCounters(),
});

export const currentCard = (run: Run): SessionCard | null => run.queue[run.at] ?? null;

export const answerRun = (run: Run, answer: { outcome: RatedOutcome; hinted: boolean; ms: number }): Run => {
  const card = currentCard(run);
  if (card === null) return run;
  const mark: Mark = ratingOf(answer.outcome) === 1 ? 'again' : 'pass';
  const relearn = mark === 'again' && !run.relearned.includes(card.key);
  return {
    queue: relearn ? [...run.queue, card] : run.queue,
    at: run.at + 1,
    marks: [...run.marks, mark],
    relearned: relearn ? [...run.relearned, card.key] : run.relearned,
    skipped: run.skipped,
    tally: addCounters(run.tally, answerCounters({ ...answer, category: card.category })),
  };
};

export const skipRun = (run: Run): Run => {
  const card = currentCard(run);
  if (card === null) return run;
  return {
    ...run,
    queue: run.queue.filter((entry, index) => index <= run.at || entry.key !== card.key),
    at: run.at + 1,
    marks: [...run.marks, null],
    skipped: [...run.skipped, card.key],
  };
};

export const removeAnswered = (run: Run): Run => {
  const card = run.queue[run.at - 1];
  if (card === undefined) return run;
  return {
    ...run,
    queue: run.queue.filter((entry, index) => index < run.at || entry.key !== card.key),
    skipped: [...run.skipped, card.key],
  };
};

export const redoWrong = (run: Run): SessionCard[] => {
  const wrong = new Map<string, SessionCard>();
  run.marks.forEach((mark, index) => {
    const card = run.queue[index] as SessionCard;
    if (mark === 'again' && !run.skipped.includes(card.key) && !wrong.has(card.key)) wrong.set(card.key, card);
  });
  return [...wrong.values()];
};

export const dropModelCards = (run: Run, from: number): Run => ({
  ...run,
  queue: run.queue.filter((card, index) => index < from || card.type !== 'translate'),
});

export const overrideRun = (run: Run): Run => {
  const index = run.at - 1;
  const card = run.queue[index];
  if (card === undefined || run.marks[index] !== 'again') return run;
  const copy = run.queue.findIndex((entry, position) => position >= run.at && entry.key === card.key);
  return {
    ...run,
    queue: copy === -1 ? run.queue : run.queue.filter((_, position) => position !== copy),
    marks: run.marks.map((mark, position) => (position === index ? 'pass' : mark)),
    relearned: run.relearned.filter((key) => key !== card.key),
    tally: addCounters(run.tally, overrideCounters(card.category)),
  };
};
