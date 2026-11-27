import { parseKey } from '../entry/key.ts';
import { classOf, type Outcome } from '../srs/outcome.ts';

export type Category = 'vocab' | 'corr' | 'gram';

export type ItemKind = 'vocab' | 'correction';

type CategoryCounters = { readonly n: number; readonly ok: number };

export type DayCounters = {
  readonly n: number;
  readonly ok: number;
  readonly typo: number;
  readonly wrong: number;
  readonly hint: number;
  readonly ms: number;
  readonly skip: number;
  readonly cat: Readonly<Partial<Record<Category, CategoryCounters>>>;
};

const MAX_MS = 120_000;
const CATEGORIES: readonly Category[] = ['vocab', 'corr', 'gram'];

export const emptyCounters = (): DayCounters => ({ n: 0, ok: 0, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: {} });

export const hasCounts = (counters: DayCounters): boolean =>
  counters.n !== 0 ||
  counters.ok !== 0 ||
  counters.typo !== 0 ||
  counters.wrong !== 0 ||
  counters.hint !== 0 ||
  counters.ms !== 0 ||
  counters.skip !== 0 ||
  Object.values(counters.cat).some((each) => each.n !== 0 || each.ok !== 0);

export const categoryOf = (key: string, kind: ItemKind | undefined): Category => {
  if (parseKey(key).kind === 'exercise') return 'gram';
  return kind === 'correction' ? 'corr' : 'vocab';
};

export const answerCounters = (answer: {
  readonly outcome: Outcome;
  readonly hinted: boolean;
  readonly ms: number;
  readonly category: Category;
}): DayCounters => {
  if (answer.outcome === 'skip') return { ...emptyCounters(), skip: 1 };
  const outcome = answer.hinted && classOf(answer.outcome) !== 'wrong' ? 'hint' : answer.outcome;
  const ok = classOf(outcome) === 'right' ? 1 : 0;
  const typo = classOf(outcome) === 'typo' ? 1 : 0;
  return {
    n: 1,
    ok,
    typo,
    wrong: 1 - ok - typo,
    hint: answer.hinted || outcome === 'hint' || outcome === 'initials' ? 1 : 0,
    ms: Math.min(MAX_MS, Math.max(0, answer.ms)),
    skip: 0,
    cat: { [answer.category]: { n: 1, ok } },
  };
};

export const overrideCounters = (category: Category): DayCounters => ({
  ...emptyCounters(),
  ok: 1,
  wrong: -1,
  cat: { [category]: { n: 0, ok: 1 } },
});

export const addCounters = (a: DayCounters, b: DayCounters): DayCounters => {
  const cat: Partial<Record<Category, CategoryCounters>> = {};
  for (const category of CATEGORIES) {
    const x = a.cat[category];
    const y = b.cat[category];
    if (x || y) cat[category] = { n: (x?.n ?? 0) + (y?.n ?? 0), ok: (x?.ok ?? 0) + (y?.ok ?? 0) };
  }
  return {
    n: a.n + b.n,
    ok: a.ok + b.ok,
    typo: a.typo + b.typo,
    wrong: a.wrong + b.wrong,
    hint: a.hint + b.hint,
    ms: a.ms + b.ms,
    skip: a.skip + b.skip,
    cat,
  };
};
