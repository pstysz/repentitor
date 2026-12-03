import { classOf } from '../srs/outcome.ts';
import type { EntryState } from '../srs/state.ts';
import { DAY } from '../srs/time.ts';
import { intervalBucket } from '../stats/interval.ts';

export type CardType = 'vocab' | 'cloze' | 'fix' | 'gap' | 'choice' | 'translate';

export type MixCard = { readonly key: string; readonly type: CardType; readonly state: EntryState | null };

type MixInput = {
  readonly items: readonly MixCard[];
  readonly exercises: readonly MixCard[];
  readonly minutes: number;
  readonly now: number;
  readonly modelGrading: boolean;
};

type Kind = 'item' | 'grammar' | 'translate';
type ByKind<T> = Record<Kind, T>;

const KINDS: readonly Kind[] = ['item', 'grammar', 'translate'];
const SECONDS: Record<CardType, number> = { vocab: 20, cloze: 25, fix: 40, gap: 30, choice: 20, translate: 60 };
const HARD_BONUS = 3;

export const hardBonus = (state: EntryState | null): number => (state?.hard?.state === 'hard' ? HARD_BONUS : 0);

const dueWeight = (state: EntryState | null, now: number): number => {
  if (state === null) return 1.5;
  return state.dueAt <= now ? 2 : 0;
};

const itemWeight = (state: EntryState | null, now: number, random: () => number): number =>
  dueWeight(state, now) + (6 - intervalBucket(state)) * 0.3 + hardBonus(state) + random();

export const staleness = (state: EntryState | null, now: number, random: () => number): number => {
  if (state === null) return 3 + random();
  const last = state.recent.at(-1);
  const missed = last !== undefined && classOf(last.o) === 'wrong' ? 2 : 0;
  return missed + Math.min((now - (state.lastReviewAt ?? 0)) / DAY / 7, 2) + random() * 0.8;
};

const sortedByWeight = (cards: readonly MixCard[], weight: (card: MixCard) => number): MixCard[] =>
  cards
    .map((card) => ({ card, weight: weight(card) }))
    .sort((a, b) => b.weight - a.weight)
    .map(({ card }) => card);

const pickWithinBudget = (pools: ByKind<MixCard[]>, share: ByKind<number>, budget: number) => {
  const picked: ByKind<MixCard[]> = { item: [], grammar: [], translate: [] };
  const spent: ByKind<number> = { item: 0, grammar: 0, translate: 0 };
  let total = 0;
  while (total < budget) {
    const kind = KINDS.filter((each) => pools[each].length > 0).sort((a, b) => spent[a] / share[a] - spent[b] / share[b])[0];
    if (kind === undefined) break;
    const card = pools[kind].shift() as MixCard;
    picked[kind].push(card);
    spent[kind] += SECONDS[card.type];
    total += SECONDS[card.type];
  }
  return { picked, total };
};

const interleave = (picked: ByKind<MixCard[]>): MixCard[] => {
  const order: MixCard[] = [];
  let previous: Kind | undefined;
  for (;;) {
    const left = KINDS.filter((each) => picked[each].length > 0);
    const others = left.filter((each) => each !== previous);
    const kind = (others.length > 0 ? others : left).sort((a, b) => picked[b].length - picked[a].length)[0];
    if (kind === undefined) return order;
    order.push(picked[kind].shift() as MixCard);
    previous = kind;
  }
};

export const buildMix = (
  { items, exercises, minutes, now, modelGrading }: MixInput,
  random: () => number,
): { readonly cards: readonly MixCard[]; readonly seconds: number } => {
  const exerciseWeight = (card: MixCard) => staleness(card.state, now, random) + hardBonus(card.state);
  const item = sortedByWeight(items, (card) => itemWeight(card.state, now, random));
  const grammar = sortedByWeight(
    exercises.filter((card) => card.type !== 'translate'),
    exerciseWeight,
  );
  const translate = modelGrading
    ? sortedByWeight(
        exercises.filter((card) => card.type === 'translate'),
        exerciseWeight,
      )
    : [];
  const hasTranslate = translate.length > 0;
  const share = { item: 0.5, grammar: hasTranslate ? 0.33 : 0.5, translate: hasTranslate ? 0.17 : 0 };
  const { picked, total } = pickWithinBudget({ item, grammar, translate }, share, minutes * 60);
  return { cards: interleave(picked), seconds: total };
};

export const withoutModelCards = <T extends { readonly type: CardType }>(cards: readonly T[], available: boolean): T[] =>
  available ? [...cards] : cards.filter((card) => card.type !== 'translate');
