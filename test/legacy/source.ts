import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';

const LEGACY_HTML = resolve(dirname(fileURLToPath(import.meta.url)), '../../legacy/index.html');

const SLICES: readonly (readonly [string, string | null])[] = [
  ['const BOX_DAYS = ', null],
  ['const DAY = ', null],
  ['const CONTRACTIONS = {', '// ---------- repositories'],
  ['function ownAsItems() {', 'function dueItems('],
  ['function cardFromItem(', 'function startSession('],
  ['const SECS = ', 'function viewTrain('],
  ['const isHard = ', null],
];

const EXPORTS = 'CONTRACTIONS, NO_APOS, norm, lev, variants: (s, p) => [...variants(s, p)], checkText, isTypo, nextSrs, buildMix';

const indexOfOnce = (text: string, anchor: string, from: number): number => {
  const at = text.indexOf(anchor, from);
  if (at === -1) throw new Error(`legacy anchor not found: ${anchor}`);
  if (text.indexOf(anchor, at + 1) !== -1) throw new Error(`legacy anchor is not unique: ${anchor}`);
  return at;
};

const slice = (text: string, start: string, end: string | null): string => {
  const from = indexOfOnce(text, start, 0);
  const to = end === null ? text.indexOf('\n', from) : indexOfOnce(text, end, from);
  if (to === -1) throw new Error(`legacy anchor has no line end: ${start}`);
  return text.slice(from, to);
};

const legacySource = (): string => {
  const html = readFileSync(LEGACY_HTML, 'utf8');
  return SLICES.map(([start, end]) => slice(html, start, end)).join('\n');
};

type LegacyCard = {
  readonly accept: readonly string[];
  readonly alt: readonly string[];
  readonly strictPunct: boolean;
  readonly strictSpelling: boolean;
};

export type LegacySrsState = {
  readonly box: number;
  readonly due: number;
  readonly seen: number;
  readonly right: number;
  readonly history: readonly { readonly t: number; readonly o: string }[];
  readonly updatedAt: number;
};

export type LegacyLesson = {
  readonly id: string;
  readonly items: readonly Record<string, unknown>[];
  readonly exercises: readonly Record<string, unknown>[];
};

export type LegacyWorld = {
  lessons: readonly LegacyLesson[];
  srs: Readonly<Record<string, LegacySrsState>>;
  hard: Readonly<Record<string, { readonly state: string; readonly at: number; readonly auto: boolean }>>;
  sample: boolean;
};

type Env = { random: () => number; now: number; world: LegacyWorld };

export type Legacy = {
  readonly CONTRACTIONS: Readonly<Record<string, string>>;
  readonly NO_APOS: Readonly<Record<string, string>>;
  readonly norm: (s: string, strictPunct: boolean) => string;
  readonly lev: (a: string, b: string) => number;
  readonly variants: (s: string, strictPunct: boolean) => string[];
  readonly checkText: (input: string, card: LegacyCard) => { verdict: string };
  readonly isTypo: (mine: string, target: string) => boolean;
  readonly nextSrs: (prev: LegacySrsState | null, outcome: string, now: number) => LegacySrsState;
  readonly buildMix: (minutes: number) => { cards: { key: string; type: string }[]; seconds: number };
  readonly env: Env;
};

export const loadLegacy = (): Legacy => {
  const env: Env = { random: Math.random, now: 0, world: { lessons: [], srs: {}, hard: {}, sample: false } };
  const context = createContext({ __env: env });
  const setup = [
    '"use strict";',
    'Math.random = () => __env.random();',
    'Date.now = () => __env.now;',
    'const S = { get lessons() { return __env.world.lessons; }, words: [], get srs() { return __env.world.srs; }, get hard() { return __env.world.hard; }, get sample() { return __env.world.sample; } };',
  ].join('\n');
  const exported = runInContext(`${setup}\n${legacySource()}\n({ ${EXPORTS} });`, context) as Omit<Legacy, 'env'>;
  return { ...exported, env };
};
