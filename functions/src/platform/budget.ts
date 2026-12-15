import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { auditEntrySchema } from '@repentitor/core/store/audit-log';
import { platformConfigPath, platformHealthPath } from '@repentitor/core/store/paths';
import { type BudgetThresholds, budgetThresholdsOf, SERVICE_STATES, serviceStateOf } from '@repentitor/core/store/platform-config';
import { platformHealthSchema } from '@repentitor/core/store/platform-health';
import { type DocumentReference, FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { write as logWrite } from 'firebase-functions/logger';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import type { LogWrite } from '../model/log.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { applySchedulerStep, type CloudScheduler, lazyScheduler, SCHEDULED_FUNCTIONS, SchedulerFailure } from './service-state.ts';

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

const ratioOf = (message: BudgetMessage): number => message.costAmount / message.budgetAmount;

export const decideBudget = ({ message, config, health }: { message: BudgetMessage; config: unknown; health: unknown }): BudgetDecision => {
  const state = serviceStateOf(config);
  const thresholds = budgetThresholdsOf(config);
  if (thresholds === undefined) return { kind: 'noThresholds', state };
  const stored = platformHealthSchema.safeParse(health);
  const storedStart = stored.success ? stored.data.budget?.costIntervalStart : undefined;
  if (storedStart !== undefined && storedStart > message.costIntervalStart) return { kind: 'stale', state };
  const ratio = ratioOf(message);
  const reading = { ratio, costIntervalStart: message.costIntervalStart };
  const to = budgetTargetOf(ratio, thresholds);
  return rankOf(to) > rankOf(state) ? { kind: 'raise', from: state, to, health: reading } : { kind: 'keep', state, health: reading };
};

const readMessage = (read: () => unknown): unknown => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

type BudgetDeps = { db: Firestore; scheduler: CloudScheduler; now: () => number; write: LogWrite };

export const createBudgetHandler = ({ db, scheduler, now, write }: BudgetDeps): ((read: () => unknown) => Promise<void>) => {
  const pause = async (configRef: DocumentReference, entry: DocumentReference): Promise<void> => {
    try {
      await applySchedulerStep(scheduler, configRef, 'pause');
    } catch (error) {
      const failure = error instanceof SchedulerFailure ? error : undefined;
      write({
        severity: 'ERROR',
        message: 'budgetSchedulerFailed',
        state: 'hardStop',
        failed: failure?.failed ?? SCHEDULED_FUNCTIONS.length,
        statuses: failure?.statuses ?? [],
      });
      await entry.update({ result: { failed: 'unavailable' } });
      return;
    }
    await entry.update({ result: 'ok' });
  };

  return async (read) => {
    const parsed = parseBudgetMessage(readMessage(read));
    if (!parsed.ok) {
      write({ severity: 'ERROR', message: 'budgetMessageInvalid', paths: parsed.paths });
      return;
    }
    const configRef = db.doc(platformConfigPath());
    const healthRef = db.doc(platformHealthPath());
    const { decision, entry } = await db.runTransaction(async (tx) => {
      const [config, health] = await tx.getAll(configRef, healthRef);
      const decision = decideBudget({ message: parsed.message, config: config?.data(), health: health?.data() });
      if (decision.kind === 'stale' || decision.kind === 'noThresholds') return { decision, entry: undefined };
      tx.set(healthRef, platformHealthSchema.parse({ budget: { ...decision.health, at: now() } }), { merge: true });
      if (decision.kind === 'keep') return { decision, entry: undefined };
      tx.set(configRef, { serviceState: decision.to }, { merge: true });
      const entry = db.collection('auditLog').doc();
      tx.create(
        entry,
        auditEntrySchema.parse({
          at: FieldValue.serverTimestamp(),
          action: 'setServiceState',
          actor: 'budget',
          details: { state: decision.to, from: decision.from },
          result: decision.to === 'hardStop' ? 'pending' : 'ok',
        }),
      );
      return { decision, entry };
    });
    const state = decision.kind === 'raise' ? decision.to : decision.state;
    write({ severity: 'INFO', message: 'budgetMessage', ratio: ratioOf(parsed.message), state });
    if (decision.kind === 'noThresholds') write({ severity: 'ERROR', message: 'budgetThresholdsMissing' });
    if (entry !== undefined && state === 'hardStop') await pause(configRef, entry);
  };
};

let handler: ReturnType<typeof createBudgetHandler> | undefined;

export const budgetHandler = onMessagePublished(
  {
    region: FUNCTIONS_REGION,
    topic: 'budget-notifications',
    timeoutSeconds: 60,
    maxInstances: 1,
    serviceAccount: RUNTIME_ACCOUNT,
    retry: false,
  },
  async (event) => {
    handler ??= createBudgetHandler({ db: getFirestore(), scheduler: lazyScheduler, now: Date.now, write: logWrite });
    await handler(() => event.data.message.json);
  },
);
