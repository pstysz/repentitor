import { expect, test } from 'vitest';
import l01 from '../../../../seed/L01.json' with { type: 'json' };
import { checkAnswer, outcomeOf, type Verdict } from '../answer/check.ts';
import { parseKey } from '../entry/key.ts';
import { reviewAnswer } from '../srs/answer.ts';
import type { RatedOutcome } from '../srs/outcome.ts';
import { createScheduler } from '../srs/scheduler.ts';
import type { EntryState } from '../srs/state.ts';
import { NOW } from '../test-support.ts';
import { lessonCards, type SessionCard } from './card.ts';
import { buildMix, type MixCard } from './mix.ts';
import { answerRun, currentCard, redoWrong, skipRun, startRun } from './run.ts';

const SEQ = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.0];

type Target = { key: string; state: EntryState | null; reviewId: string };

test('a quick training session on L01 ends with its tally and Redo wrong', async () => {
  const scheduler = await createScheduler();
  const cards = lessonCards(l01 as Parameters<typeof lessonCards>[0]);
  const byKey = new Map(cards.map((card) => [card.key, card]));
  const mixCards = cards.map((card): MixCard => ({ key: card.key, type: card.type, state: null }));
  const isExercise = (card: MixCard) => parseKey(card.key).kind === 'exercise';
  let draws = 0;
  const mix = buildMix(
    {
      items: mixCards.filter((card) => !isExercise(card)),
      exercises: mixCards.filter(isExercise),
      minutes: 5,
      now: NOW,
      modelGrading: false,
    },
    () => SEQ[draws++ % SEQ.length] as number,
  );
  const queue = mix.cards.map((card) => byKey.get(card.key) as SessionCard);
  expect(queue).toHaveLength(5);

  const states: Record<string, EntryState> = {};
  let run = startRun(queue);
  let rated = 0;
  let linkedRated = 0;
  let skipped: SessionCard | null = null;

  for (let card = currentCard(run); card !== null; card = currentCard(run)) {
    if (run.at >= 2 && skipped === null && card.linkedKey === null) {
      skipped = card;
      run = skipRun(run);
      continue;
    }
    const input = run.at === 1 ? 'qqqq zzzz' : card.answer;
    const outcome = outcomeOf(checkAnswer(input, card.target) as Exclude<Verdict, 'empty'>, 'none') as RatedOutcome;
    const own: Target = { key: card.key, state: states[card.key] ?? null, reviewId: `${card.key}#${rated}` };
    const linked: Target[] =
      card.linkedKey === null ? [] : [{ key: card.linkedKey, state: states[card.linkedKey] ?? null, reviewId: `${card.linkedKey}#${rated}` }];
    const result = reviewAnswer(scheduler, { targets: [own, ...linked], outcome, now: NOW, ms: 4000 });
    Object.assign(states, result.states);
    if (card.linkedKey !== null) {
      expect(result.states[card.linkedKey]).toBeDefined();
      linkedRated += 1;
    }
    rated += 1;
    run = answerRun(run, { outcome, hinted: false, ms: 4000 });
  }

  const second = queue[1] as SessionCard;
  const skippedKey = (skipped as unknown as SessionCard).key;
  expect(linkedRated).toBe(1);
  expect(rated).toBe(5);
  expect(run.queue).toHaveLength(6);
  expect(run.queue.at(-1)).toBe(second);
  expect(run.marks.filter((mark) => mark === null)).toHaveLength(1);
  expect(run.marks.indexOf(null)).toBe(run.queue.findIndex((card) => card.key === skippedKey));
  expect(redoWrong(run)).toEqual([second]);
  expect(currentCard(run)).toBeNull();
  expect(run.tally.n).toBe(rated);
});
