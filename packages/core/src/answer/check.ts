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
  "it's": 'it \uE000',
  "that's": 'that \uE000',
  "there's": 'there \uE000',
  "i'm": 'i am',
  "you're": 'you are',
  "we're": 'we are',
  "they're": 'they are',
  "he's": 'he \uE000',
  "she's": 'she \uE000',
  "i've": 'i have',
  "we've": 'we have',
  "you've": 'you have',
  "i'd": 'i \uE001',
  "you'd": 'you \uE001',
  "he'd": 'he \uE001',
  "she'd": 'she \uE001',
  "we'd": 'we \uE001',
  "i'll": 'i will',
  "we'll": 'we will',
  "you'll": 'you will',
  "she'll": 'she will',
  "he'll": 'he will',
  "they'll": 'they will',
  "they've": 'they have',
  "they'd": 'they \uE001',
  "it'll": 'it will',
  "that'll": 'that will',
  "mustn't": 'must not',
  "needn't": 'need not',
  "what's": 'what \uE000',
  "who's": 'who \uE000',
  "where's": 'where \uE000',
  "let's": 'let us',
  "should've": 'should have',
  "could've": 'could have',
  "would've": 'would have',
};

const AMBIGUOUS_WITHOUT_APOSTROPHE = new Set(["i'll", "we'll", "she'll", "he'll", "we're", "i'd", "he'd", "she'd", "we'd", "it's", "let's"]);

const NO_APOS: Record<string, string> = Object.fromEntries(
  Object.entries(CONTRACTIONS)
    .filter(([key]) => !AMBIGUOUS_WITHOUT_APOSTROPHE.has(key))
    .map(([key, value]) => [key.replaceAll("'", ''), value]),
);

const ALTERNATIVES: Record<string, readonly string[]> = {
  '\uE000': ['is', 'has'],
  '\uE001': ['would', 'had'],
};

const base = (text: string): string =>
  text.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”„]/g, '"').replace(/[–—∅]/g, '-').replace(/\s+/g, ' ').trim();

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

const forms = (word: string): readonly string[] => {
  const marker = word.charAt(0);
  if (!Object.hasOwn(ALTERNATIVES, marker)) return [word];
  const rest = word.slice(1);
  return (ALTERNATIVES[marker] as readonly string[]).map((form) => form + rest);
};

const sameWord = (x: string, y: string): boolean => {
  const ys = forms(y);
  return forms(x).some((form) => ys.includes(form));
};

const sameText = (mine: string, target: string): boolean => {
  const a = mine.split(' ');
  const b = target.split(' ');
  return a.length === b.length && a.every((word, i) => sameWord(word, b[i] as string));
};

export const sameAnswer = (a: string, b: string, strictPunct: boolean): boolean => sameText(norm(a, strictPunct), norm(b, strictPunct));

const isTypo = (mine: string, target: string): boolean => {
  const a = mine.split(' ');
  const b = target.split(' ');
  if (a.length !== b.length) return false;
  const diff = a.map((word, i) => [word, b[i] as string] as const).filter(([x, y]) => !sameWord(x, y));
  if (diff.length !== 1) return false;
  const [x, y] = diff[0] as readonly [string, string];
  return forms(x).some((xForm) =>
    forms(y).some((yForm) => {
      const tolerance = yForm.length >= 9 ? 2 : yForm.length >= 5 ? 1 : 0;
      return tolerance > 0 && lev(xForm, yForm) <= tolerance;
    }),
  );
};

export const checkAnswer = (input: string, target: CheckTarget): Verdict => {
  const raw = input.trim();
  if (!raw) return 'empty';
  const strict = target.strictPunct;
  const mineSet = variants(raw, strict);
  const hit = (list: readonly string[]): boolean =>
    list.some((entry) => {
      const set = variants(entry, strict);
      return [...mineSet].some((x) => [...set].some((y) => sameText(x, y)));
    });
  if (hit(target.accept)) return 'correct';
  if (hit(target.alt)) return 'alt';
  if (!strict && !target.strictSpelling) {
    for (const entry of target.accept) {
      for (const variant of variants(entry, false)) {
        if ([...mineSet].some((x) => isTypo(x, variant))) return 'typo';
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
