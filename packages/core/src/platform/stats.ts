import type { PlatformDay } from '../store/platform-day.ts';
import { type ClosedMonth, type PlatformUsage, utcDay, utcMonth } from '../store/usage.ts';

export const CONSOLE_DAY_OFFSET = 0;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WINDOW_DAYS = 30;

type Hours = Record<string, { cost: number; adminCost: number; requests: number }>;
type SignUps = Record<string, number>;
type Source = { month: string; cost: number; adminCost: number; hours: Hours | undefined; signUps: SignUps | undefined };

export type StatisticsWindow = { days: string[]; month: string; previousMonth: string };
export type StatisticsDays = Record<string, Pick<PlatformDay, 'active' | 'weekActive' | 'modelLearners'>>;
export type StatisticsInput = { usage: PlatformUsage | undefined; closed: ClosedMonth | undefined; days: StatisticsDays; window: StatisticsWindow };
export type DayFigures = { day: string; active: number | undefined; signUps: number | null; requests: number | null; cost: number | null };
export type MonthFigures = { month: string; cost: number; costPerLearner: number | null };
export type Statistics = {
  days: DayFigures[];
  latest: { day: string; active: number; weekActive: number | undefined } | null;
  months: MonthFigures[];
};

export const statisticsWindow = (now: number, offset = CONSOLE_DAY_OFFSET): StatisticsWindow => {
  const today = Date.parse(utcDay(now + offset * HOUR_MS));
  const month = utcMonth(now);
  return {
    days: Array.from({ length: WINDOW_DAYS }, (_, index) => utcDay(today - (WINDOW_DAYS - 1 - index) * DAY_MS)),
    month,
    previousMonth: utcMonth(Date.parse(`${month}-01`) - DAY_MS),
  };
};

export const dayTotals = (hours: Hours | undefined, day: string, offset = CONSOLE_DAY_OFFSET): { requests: number; cost: number } => {
  const first = Date.parse(day) - offset * HOUR_MS;
  let requests = 0;
  let cost = 0;
  for (let hour = 0; hour < 24; hour++) {
    const bucket = hours?.[new Date(first + hour * HOUR_MS).toISOString().slice(0, 13)];
    requests += bucket?.requests ?? 0;
    cost += (bucket?.cost ?? 0) + (bucket?.adminCost ?? 0);
  }
  return { requests, cost };
};

export const statisticsOf = ({ usage, closed, days: documents, window }: StatisticsInput, offset = CONSOLE_DAY_OFFSET): Statistics => {
  const sources: Source[] = [];
  if (usage) {
    const { month, cost, adminCost, hours, signUps } = usage.current;
    sources.push({ month, cost, adminCost: adminCost ?? 0, hours, signUps });
  }
  if (closed) {
    sources.push({ month: window.previousMonth, cost: closed.cost, adminCost: closed.adminCost ?? 0, hours: closed.hours, signUps: closed.signUps });
  }
  const hours: Hours = Object.fromEntries(sources.flatMap((source) => Object.entries(source.hours ?? {})));
  const signUps: SignUps = Object.fromEntries(sources.flatMap((source) => Object.entries(source.signUps ?? {})));

  const days = window.days.map((day): DayFigures => {
    const known = utcMonth(Date.parse(day) - offset * HOUR_MS) >= window.previousMonth;
    const totals = known ? dayTotals(hours, day, offset) : undefined;
    return {
      day,
      active: documents[day]?.active,
      signUps: known ? (signUps[day] ?? 0) : null,
      requests: totals?.requests ?? null,
      cost: totals?.cost ?? null,
    };
  });

  const newest = window.days.findLast((day) => documents[day]);
  const newestDocument = newest ? documents[newest] : undefined;
  const latest = newest && newestDocument ? { day: newest, active: newestDocument.active, weekActive: newestDocument.weekActive } : null;

  const months = [window.month, window.previousMonth].map((month): MonthFigures => {
    const source = sources.find((candidate) => candidate.month === month);
    const counted = window.days.findLast((day) => documents[day]?.modelLearners !== undefined && utcMonth(Date.parse(day) + DAY_MS) === month);
    const learners = counted ? documents[counted]?.modelLearners : undefined;
    return {
      month,
      cost: source ? source.cost + source.adminCost : 0,
      costPerLearner: source && learners ? source.cost / learners : null,
    };
  });

  return { days, latest, months };
};
