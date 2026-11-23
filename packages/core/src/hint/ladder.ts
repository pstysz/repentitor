import type { HintUse } from '../answer/check.ts';
import type { CardType } from '../session/mix.ts';

export type HintStep = { readonly pattern: string; readonly hints: Exclude<HintUse, 'none'> };

const LETTER = /[\p{L}\p{N}]/u;

const normalize = (word: string): string =>
  word
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}']/gu, '');

const hintText = (type: CardType, answer: string, shown: string): string => {
  if (type === 'choice') return '';
  if (type === 'vocab') return answer.replace(/^(to|an|a)\s+/i, '');
  if (type !== 'fix') return answer;
  const left = shown.split(/\s+/);
  const take = (word: string, form: (text: string) => string): boolean => {
    const at = left.findIndex((other) => form(other) === form(word));
    if (at !== -1) left.splice(at, 1);
    return at !== -1;
  };
  const words = answer.split(/\s+/).filter((word) => word !== '');
  const exact = words.map((word) => take(word, (text) => text));
  return words.filter((word, i) => !exact[i] && !take(word, normalize)).join(' ');
};

const seedOf = (key: string): number => {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(key)) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }
  return hash;
};

export const mulberry32 = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const shuffle = <T>(items: readonly T[], key: string): T[] => {
  const random = mulberry32(seedOf(key));
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

export const hintLadder = (type: CardType, answer: string, key: string, shown = ''): readonly HintStep[] => {
  const chars = [...hintText(type, answer, shown)];
  const firsts: number[] = [];
  const others: number[] = [];
  let hasFirst = false;
  chars.forEach((char, at) => {
    if (/\s/u.test(char)) {
      hasFirst = false;
      return;
    }
    if (!LETTER.test(char)) return;
    if (hasFirst) others.push(at);
    else firsts.push(at);
    hasFirst = true;
  });
  if (firsts.length + others.length === 0) return type === 'fix' ? [{ pattern: '', hints: 'initials' }] : [];

  const limit = Math.floor((firsts.length + others.length) / 2);
  const shownAt = new Set(firsts);
  const render = (): string => chars.map((c, at) => (LETTER.test(c) && !shownAt.has(at) ? '_' : c)).join('');
  const steps: HintStep[] = [{ pattern: render(), hints: firsts.length <= limit ? 'initials' : 'more' }];
  for (const at of shuffle(others, key)) {
    if (shownAt.size + 1 > limit) break;
    shownAt.add(at);
    steps.push({ pattern: render(), hints: 'more' });
  }
  return steps;
};
