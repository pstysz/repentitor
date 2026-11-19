import { readFileSync } from 'node:fs';
import { dayKey } from '@repentitor/core/stats/flush';
import { isCalendarDate } from '@repentitor/core/store/ids';

export type LegacyActivity = { readonly srs: Readonly<Record<string, unknown>>; readonly days: Readonly<Record<string, unknown>> };

type SavingInputs = { readonly sectionsPerMonth: number; readonly learnerCounts: readonly number[] };

type ScaleRow = { readonly learners: number; readonly sharePercent: number; readonly inactiveLearners: number; readonly saving: number };

type InactiveEstimate = {
  readonly longestGap: number;
  readonly inactiveDays: number;
  readonly savingPerLearner: number;
  readonly sensitivity: { readonly label: 'sensitivity check'; readonly rows: readonly ScaleRow[] };
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK = 7;
const TENTHS = 10;
const SHARE_TENTHS = Array.from({ length: TENTHS }, (_, index) => index + 1);
const sectionsRow = 'Typical learner, model cost';
const sectionsPattern = /(\d+) new or changed sections a month/;
const learnersPattern = /^(\d+) learners$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const historyDays = (key: string, entry: unknown, timeZone: string): string[] => {
  const history = isRecord(entry) ? entry.history : undefined;
  if (history === undefined) return [];
  if (!Array.isArray(history)) throw new Error(`the srs entry "${key}" has a history that is not a list`);
  return history.map((record: unknown) => {
    const t = isRecord(record) ? record.t : undefined;
    if (typeof t !== 'number' || !Number.isFinite(t)) throw new Error(`the srs entry "${key}" has a history record without a finite time`);
    return dayKey(t, timeZone);
  });
};

const storedDays = (days: LegacyActivity['days']): string[] =>
  Object.entries(days).flatMap(([day, value]) => {
    if (!isCalendarDate(day)) throw new Error(`the stored day "${day}" is not a calendar date`);
    const n = isRecord(value) ? value.n : undefined;
    return typeof n === 'number' && n > 0 ? [day] : [];
  });

export function trainingDays(legacy: LegacyActivity, timeZone: string): string[] {
  const days = new Set(storedDays(legacy.days));
  for (const [key, entry] of Object.entries(legacy.srs)) for (const day of historyDays(key, entry, timeZone)) days.add(day);
  return [...days].sort();
}

const utcDay = (day: string): number => {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date);
};

export function longestGap(days: readonly string[]): number {
  if (days.length < 2) throw new Error('the longest gap needs at least two training days');
  const sorted = [...days].sort().map(utcDay);
  return Math.max(...sorted.slice(1).map((day, index) => (day - (sorted[index] ?? day)) / DAY_MS));
}

export function inactiveDays(gap: number): number {
  return Math.ceil(gap / WEEK) * WEEK;
}

const section = (markdown: string, name: string): string => {
  const start = markdown.indexOf(`\n## ${name}\n`);
  if (start === -1) throw new Error(`docs/parameters.md has no ${name} section`);
  const end = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
};

const tableLines = (text: string): string[][] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split('|').map((cell) => cell.trim()));

export function parseSavingInputs(markdown: string): SavingInputs {
  const cells = tableLines(section(markdown, 'Measured sizes')).find((line) => line[1] === sectionsRow);
  const sections = sectionsPattern.exec(cells?.[2] ?? '');
  if (sections === null) throw new Error(`cannot read the changed sections a month of the row "${sectionsRow}"`);
  const header = tableLines(section(markdown, 'Cost at scale'))[0] ?? [];
  const learnerCounts = header.flatMap((cell) => {
    const found = learnersPattern.exec(cell);
    return found === null ? [] : [Number(found[1])];
  });
  if (learnerCounts.length === 0) throw new Error('the Cost at scale table has no learner counts');
  return { sectionsPerMonth: Number(sections[1]), learnerCounts };
}

export function readSavingInputs(): SavingInputs {
  return parseSavingInputs(readFileSync(new URL('../../docs/parameters.md', import.meta.url), 'utf8'));
}

export function estimateInactive(legacy: LegacyActivity, timeZone: string, sectionCost: number, inputs: SavingInputs): InactiveEstimate {
  if (!Number.isFinite(sectionCost) || sectionCost < 0) throw new Error('the section cost must be a finite number of at least 0');
  const gap = longestGap(trainingDays(legacy, timeZone));
  const savingPerLearner = inputs.sectionsPerMonth * sectionCost;
  const rows = inputs.learnerCounts.flatMap((learners) =>
    SHARE_TENTHS.map((tenths) => {
      const inactiveLearners = (learners * tenths) / TENTHS;
      return { learners, sharePercent: tenths * TENTHS, inactiveLearners, saving: inactiveLearners * savingPerLearner };
    }),
  );
  return { longestGap: gap, inactiveDays: inactiveDays(gap), savingPerLearner, sensitivity: { label: 'sensitivity check', rows } };
}
