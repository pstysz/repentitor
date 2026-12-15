import { type BudgetThresholds, budgetThresholdsOf, SERVICE_STATES, serviceStateOf } from '@repentitor/core/store/platform-config';
import { platformHealthSchema } from '@repentitor/core/store/platform-health';

type ServiceState = (typeof SERVICE_STATES)[number];

export type BudgetMessage = {
  costAmount: number;
  budgetAmount: number;
  costIntervalStart: number;
  currencyCode: string;
};

export type BudgetParse = { ok: true; message: BudgetMessage } | { ok: false; paths: string[] };

type BudgetReading = { ratio: number; costIntervalStart: number };

export type BudgetDecision =
  | { kind: 'raise'; from: ServiceState; to: ServiceState; health: BudgetReading }
  | { kind: 'keep'; state: ServiceState; health: BudgetReading }
  | { kind: 'stale'; state: ServiceState }
  | { kind: 'noThresholds'; state: ServiceState };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const parseBudgetMessage = (data: unknown): BudgetParse => {
  if (!isRecord(data)) return { ok: false, paths: ['$'] };
  const { costAmount, budgetAmount, costIntervalStart, currencyCode } = data;
  const start = typeof costIntervalStart === 'string' ? Date.parse(costIntervalStart) : Number.NaN;
  const paths = [
    ...(typeof costAmount === 'number' && Number.isFinite(costAmount) ? [] : ['costAmount']),
    ...(typeof budgetAmount === 'number' && Number.isFinite(budgetAmount) && budgetAmount > 0 ? [] : ['budgetAmount']),
    ...(Number.isNaN(start) ? ['costIntervalStart'] : []),
    ...(typeof currencyCode === 'string' && currencyCode !== '' ? [] : ['currencyCode']),
  ];
  if (paths.length > 0) return { ok: false, paths };
  return { ok: true, message: { costAmount, budgetAmount, costIntervalStart: start, currencyCode } as BudgetMessage };
};

export const budgetTargetOf = (ratio: number, thresholds: BudgetThresholds): ServiceState => {
  if (ratio >= thresholds.hardStop) return 'hardStop';
  return ratio >= thresholds.maintenance ? 'maintenance' : 'normal';
};

const rankOf = (state: ServiceState): number => SERVICE_STATES.indexOf(state);

export const decideBudget = ({ message, config, health }: { message: BudgetMessage; config: unknown; health: unknown }): BudgetDecision => {
  const state = serviceStateOf(config);
  const thresholds = budgetThresholdsOf(config);
  if (thresholds === undefined) return { kind: 'noThresholds', state };
  const stored = platformHealthSchema.safeParse(health);
  const storedStart = stored.success ? stored.data.budget?.costIntervalStart : undefined;
  if (storedStart !== undefined && storedStart > message.costIntervalStart) return { kind: 'stale', state };
  const ratio = message.costAmount / message.budgetAmount;
  const reading = { ratio, costIntervalStart: message.costIntervalStart };
  const to = budgetTargetOf(ratio, thresholds);
  return rankOf(to) > rankOf(state) ? { kind: 'raise', from: state, to, health: reading } : { kind: 'keep', state, health: reading };
};
