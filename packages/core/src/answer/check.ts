import type { Outcome } from '../srs/outcome.ts';

export type Verdict = 'empty' | 'correct' | 'alt' | 'typo' | 'wrong';

export type CheckTarget = {
  readonly accept: readonly string[];
  readonly alt: readonly string[];
  readonly strictPunct: boolean;
  readonly strictSpelling: boolean;
};

const CONTRACTIONS: Record<string, string> = {
  "didn't": 'did not',
  "don't": 'do not',
  "doesn't": 'does not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "won't": 'will not',
  "wouldn't": 'would not',
  "can't": 'cannot',
  "couldn't": 'could not',
  "shouldn't": 'should not',
  "it's": 'it is',
  "that's": 'that is',
  "there's": 'there is',
  "i'm": 'i am',
  "you're": 'you are',
  "we're": 'we are',
  "they're": 'they are',
  "he's": 'he is',
  "she's": 'she is',
  "i've": 'i have',
  "we've": 'we have',
  "you've": 'you have',
  "i'd": 'i would',
  "you'd": 'you would',
  "he'd": 'he would',
  "she'd": 'she would',
  "we'd": 'we would',
  "i'll": 'i will',
  "we'll": 'we will',
  "you'll": 'you will',
  "she'll": 'she will',
  "he'll": 'he will',
};

const AMBIGUOUS_WITHOUT_APOSTROPHE = new Set(["i'll", "we'll", "she'll", "he'll", "we're", "i'd", "he'd", "she'd", "we'd", "it's"]);

const NO_APOS: Record<string, string> = Object.fromEntries(
  Object.entries(CONTRACTIONS)
    .filter(([key]) => !AMBIGUOUS_WITHOUT_APOSTROPHE.has(key))
    .map(([key, value]) => [key.replace("'", ''), value]),
);

const base = (text: string): string =>
  text.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

const own = (table: Readonly<Record<string, string>>, word: string): string => (Object.hasOwn(table, word) ? (table[word] as string) : word);

const expand = (text: string): string =>
  text
    .replace(/\b[a-z]+'[a-z]+\b/g, (word) => own(CONTRACTIONS, word))
    .replace(/\b[a-z]+\b/g, (word) => own(NO_APOS, word))
    .replace(/\bcan not\b/g, 'cannot');

const norm = (text: string, strictPunct: boolean): string => {
  const expanded = expand(base(text));
  if (strictPunct) {
    return expanded
      .replace(/\s*([;,.!?:])\s*/g, '$1 ')
      .replace(/\s+-\s+/g, ' - ')
      .trim()
      .replace(/[.!]$/, '');
  }
  return expanded
    .replace(/[.,!?;:"()[\]]/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const lev = (a: string, b: string): number => {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length] as number;
};

const variants = (text: string, strictPunct: boolean): Set<string> => {
  const n = norm(text, strictPunct);
  const out = new Set([n]);
  if (n.startsWith('to ')) out.add(n.slice(3));
  if (/^(a|an) /.test(n)) out.add(n.replace(/^(a|an) /, ''));
  return out;
};

const isTypo = (mine: string, target: string): boolean => {
  const a = mine.split(' ');
  const b = target.split(' ');
  if (a.length !== b.length) return false;
  const diff = a.map((word, i) => [word, b[i] as string] as const).filter(([x, y]) => x !== y);
  if (diff.length !== 1) return false;
  const [x, y] = diff[0] as readonly [string, string];
  const tolerance = y.length >= 9 ? 2 : y.length >= 5 ? 1 : 0;
  return tolerance > 0 && lev(x, y) <= tolerance;
};

export const checkAnswer = (input: string, target: CheckTarget): Verdict => {
  const raw = input.trim();
  if (!raw) return 'empty';
  const strict = target.strictPunct;
  const mineSet = variants(raw, strict);
  const mine = mineSet.values().next().value as string;
  const hit = (list: readonly string[]): boolean =>
    list.some((entry) => {
      const set = variants(entry, strict);
      return [...mineSet].some((x) => set.has(x));
    });
  if (hit(target.accept)) return 'correct';
  if (hit(target.alt)) return 'alt';
  if (!strict && !target.strictSpelling) {
    for (const entry of target.accept) {
      for (const variant of variants(entry, false)) {
        if (isTypo(mine, variant)) return 'typo';
      }
    }
  }
  return 'wrong';
};

export type HintUse = 'none' | 'initials' | 'more';

export const outcomeOf = (verdict: Exclude<Verdict, 'empty'> | 'skip', hints: HintUse): Outcome => {
  if (verdict === 'skip') return 'skip';
  if (verdict === 'wrong') return 'wrong';
  if (hints === 'none') return verdict;
  return hints === 'initials' ? 'initials' : 'hint';
};
