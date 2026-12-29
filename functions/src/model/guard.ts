import { randomUUID } from 'node:crypto';
import { platformUsageMonthPath, platformUsagePath, usageMonthPath, usagePath } from '@repentitor/core/store/paths';
import type { Limits, ModelFeatures } from '@repentitor/core/store/platform-config';
import {
  closeSignUps,
  utcDay as dayKey,
  type LearnerUsage,
  learnerLimits,
  learnerUsageSchema,
  utcMonth as monthKey,
  newLearnerUsage,
  newPlatformUsage,
  type PlatformUsage,
  platformUsageSchema,
} from '@repentitor/core/store/usage';
import type { ActualCost, CostGuard, Refusal, ReserveCall } from '@repentitor/pipeline/guard';
import { parsePipelineSettings } from '@repentitor/pipeline/models';
import { getAuth } from 'firebase-admin/auth';
import type { DocumentSnapshot, Firestore, Transaction } from 'firebase-admin/firestore';
import parameters from '../../../docs/parameters.md?raw';

type Hours = NonNullable<PlatformUsage['current']['hours']>;

type Current = PlatformUsage['current'];

type GuardLimit = 'blocked' | 'modelFeatures' | 'day' | 'month' | 'weekOne' | 'importPool' | 'learnerShare' | 'burst';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const { resultRetentionMs: RESULT_RETENTION_MS } = parsePipelineSettings(parameters);

export const releaseDue = (reservation: { at: number; batch: boolean }, at: number, callTimeoutMs: number): boolean =>
  reservation.at + (reservation.batch ? RESULT_RETENTION_MS : 0) + callTimeoutMs <= at;

const minuteOf = (now: number): number => Math.floor(now / MINUTE_MS);
const total = (values: readonly { maxCost: number }[]): number => values.reduce((sum, value) => sum + value.maxCost, 0);
const refusal = (limit: GuardLimit, remaining: number): Refusal => ({ ok: false, remaining: Math.max(0, remaining), limit });

const blockedRefusal = (learner: LearnerUsage): Refusal | undefined => (learner.blocked === true ? refusal('blocked', 0) : undefined);

const switchRefusal = (modelFeatures: ModelFeatures): Refusal | undefined => (modelFeatures === 'off' ? refusal('modelFeatures', 0) : undefined);

export const importPoolUse = (current: Current, day: string): number =>
  (current.importPool?.day === day ? current.importPool.cost : 0) +
  total(Object.values(current.reservations).filter((reservation) => reservation.pool));

const rollPool = (current: Current, day: string): NonNullable<Current['importPool']> => {
  const pool = current.importPool;
  if (pool !== undefined && pool.day >= day) return pool;
  const rolled = { day, cost: 0, waiting: pool?.waiting ?? 0 };
  current.importPool = rolled;
  return rolled;
};

const earlierMonthFields = (earlierMonth: string, currentMonth: string, signUps: Record<string, number>) =>
  earlierMonth > currentMonth ? { cost: 0, signUps } : { signUps };

const authCreationTime = async (uid: string): Promise<number> => Date.parse((await getAuth().getUser(uid)).metadata.creationTime);

const assertNotOpen = (learner: LearnerUsage, call: ReserveCall): void => {
  const ids = new Set(Object.keys(learner.current.reservations));
  for (const { id } of call.entries) {
    if (ids.has(id)) throw new Error(`reservation ${id} is already open`);
    ids.add(id);
  }
};

const hourKey = (at: number, month: string): string => {
  const hour = new Date(at).toISOString().slice(0, 13);
  return hour.slice(0, 7) < month ? `${month}-01T00` : hour;
};

const bookHour = (platform: PlatformUsage, { actual, result }: ActualCost, at: number, admin: boolean): void => {
  if (actual === 0 && result === undefined) return;
  const hours = platform.current.hours ?? {};
  platform.current.hours = hours;
  const key = hourKey(at, platform.current.month);
  const bucket = hours[key] ?? { cost: 0, adminCost: 0, requests: 0, failed: {} };
  hours[key] = bucket;
  if (admin) bucket.adminCost += actual;
  else bucket.cost += actual;
  if (result === undefined) return;
  bucket.requests += 1;
  if (result !== 'ok') bucket.failed[result] = (bucket.failed[result] ?? 0) + 1;
};

const settleCosts = (learner: LearnerUsage, platform: PlatformUsage, costs: readonly ActualCost[], admin: boolean, at: number): boolean => {
  let settled = false;
  for (const cost of costs) {
    const { id, actual } = cost;
    const reservation = Object.hasOwn(learner.current.reservations, id) ? learner.current.reservations[id] : undefined;
    if (reservation === undefined) continue;
    if (platform.current.reservations[reservation.key]?.pool) rollPool(platform.current, dayKey(at)).cost += actual;
    learner.current.cost += actual;
    if (reservation.budget === 'interactive' && reservation.at < learner.weekOneEnd) learner.current.weekOneCost += actual;
    if (admin) platform.current.adminCost = (platform.current.adminCost ?? 0) + actual;
    else platform.current.cost += actual;
    bookHour(platform, cost, at, admin);
    delete learner.current.reservations[id];
    delete platform.current.reservations[reservation.key];
    settled = true;
  }
  return settled;
};

const reservedCosts = (learner: LearnerUsage, platform: PlatformUsage, ids: readonly string[]): ActualCost[] =>
  ids.flatMap((id) => {
    const reservation = Object.hasOwn(learner.current.reservations, id) ? learner.current.reservations[id] : undefined;
    if (reservation === undefined) return [];
    return [{ id, actual: Object.hasOwn(platform.current.reservations, reservation.key) ? reservation.maxCost : 0 }];
  });

type FirestoreGuard = CostGuard & { settleReserved(call: { learner: string; ids: readonly string[] }): Promise<void> };

export const firestoreGuard = ({
  db,
  limits,
  now = Date.now,
  creationTime = authCreationTime,
  newKey = randomUUID,
  admin = false,
  modelFeatures = 'on',
}: {
  db: Firestore;
  limits: Limits;
  now?: () => number;
  creationTime?: (uid: string) => Promise<number>;
  newKey?: () => string;
  admin?: boolean;
  modelFeatures?: ModelFeatures;
}): FirestoreGuard => {
  const platformRef = db.doc(platformUsagePath());

  const load = async (tx: Transaction, uid: string) => {
    const learnerRef = db.doc(usagePath(uid));
    const [learnerSnap, platformSnap] = (await tx.getAll(learnerRef, platformRef)) as [DocumentSnapshot, DocumentSnapshot];
    return {
      learnerRef,
      learner: learnerSnap.exists ? learnerUsageSchema.parse(learnerSnap.data()) : undefined,
      platform: platformSnap.exists ? platformUsageSchema.parse(platformSnap.data()) : undefined,
    };
  };

  const rollMonth = (
    tx: Transaction,
    current: { month: string; cost: number; adminCost?: number | undefined; hours?: Hours | undefined; signUps?: Record<string, number> | undefined },
    month: string,
    closedPath: (month: string) => string,
  ): boolean => {
    if (month <= current.month) return false;
    const { adminCost, hours } = current;
    const { kept, closed } = closeSignUps(current.signUps, month);
    const { [current.month]: signUps, ...earlier } = closed;
    tx.set(
      db.doc(closedPath(current.month)),
      {
        cost: current.cost,
        ...(adminCost === undefined ? {} : { adminCost }),
        ...(hours === undefined ? {} : { hours }),
        ...(signUps === undefined ? {} : { signUps }),
      },
      { merge: true },
    );
    for (const [earlierMonth, days] of Object.entries(earlier)) {
      tx.set(db.doc(closedPath(earlierMonth)), earlierMonthFields(earlierMonth, current.month, days), { merge: true });
    }
    current.month = month;
    current.cost = 0;
    delete current.adminCost;
    delete current.hours;
    if (Object.keys(kept).length === 0) delete current.signUps;
    else current.signUps = kept;
    return true;
  };

  const rollLearner = (tx: Transaction, uid: string, learner: LearnerUsage, at: number): boolean => {
    const current = learner.current;
    let changed = rollMonth(tx, current, monthKey(at), (month) => usageMonthPath(uid, month));
    if (dayKey(at) > current.day) {
      current.day = dayKey(at);
      current.requests = 0;
      changed = true;
    }
    if (minuteOf(at) > current.minute) {
      current.minute = minuteOf(at);
      current.burst = 0;
      changed = true;
    }
    return changed;
  };

  const rollAndRelease = (tx: Transaction, uid: string, learner: LearnerUsage, platform: PlatformUsage, at: number) => {
    const changed = {
      learner: rollLearner(tx, uid, learner, at),
      platform: rollMonth(tx, platform.current, monthKey(at), platformUsageMonthPath),
    };
    for (const [id, reservation] of Object.entries(learner.current.reservations)) {
      if (!releaseDue(reservation, at, limits.callTimeoutMs)) continue;
      delete learner.current.reservations[id];
      changed.learner = true;
      if (Object.hasOwn(platform.current.reservations, reservation.key)) {
        delete platform.current.reservations[reservation.key];
        changed.platform = true;
      }
    }
    return changed;
  };

  const pooled = (call: ReserveCall): boolean => !admin && call.budget === 'firstImport' && limits.importPool !== undefined;

  const checkPlatform = (call: ReserveCall, platform: PlatformUsage, at: number, need: number): Refusal | undefined => {
    if (call.budget === 'firstImport' && limits.importPool !== undefined) {
      if ((platform.current.importPool?.waiting ?? 0) > 0 && call.trigger !== 'deferred') return refusal('importPool', 0);
      const poolUsed = importPoolUse(platform.current, dayKey(at));
      if (poolUsed + need > limits.importPool) return refusal('importPool', limits.importPool - poolUsed);
    }
    const platformUsed = platform.current.cost + total(Object.values(platform.current.reservations));
    return platformUsed + need > limits.learnerShare ? refusal('learnerShare', limits.learnerShare - platformUsed) : undefined;
  };

  const check = (call: ReserveCall, learner: LearnerUsage, platform: PlatformUsage, at: number): Refusal | undefined => {
    const { current, weekOneEnd } = learner;
    const open = Object.values(current.reservations);
    const need = total(call.entries);
    const own = learnerLimits(limits, learner.override);
    if (current.requests + call.counts.daily > own.dailyRequests) return refusal('day', 0);
    const monthUsed = current.cost + total(open);
    if (monthUsed + need > own.monthCost) return refusal('month', own.monthCost - monthUsed);
    if (call.budget === 'interactive' && at < weekOneEnd) {
      const weekOneUsed =
        current.weekOneCost + total(open.filter((reservation) => reservation.budget === 'interactive' && reservation.at < weekOneEnd));
      if (weekOneUsed + need > own.weekOneCost) return refusal('weekOne', own.weekOneCost - weekOneUsed);
    }
    const platformRefusal = checkPlatform(call, platform, at, need);
    if (platformRefusal !== undefined) return platformRefusal;
    if (current.burst + call.counts.burst > limits.burstPerMinute) return { ...refusal('burst', 0), retryAt: (current.minute + 1) * MINUTE_MS };
    return undefined;
  };

  const persist = (
    tx: Transaction,
    stored: Awaited<ReturnType<typeof load>>,
    docs: { learner: LearnerUsage; platform: PlatformUsage },
    changed: { learner: boolean; platform: boolean },
    pass: boolean,
  ): void => {
    if (pass || stored.learner === undefined || changed.learner) tx.set(stored.learnerRef, docs.learner);
    if ((pass && !admin) || stored.platform === undefined || changed.platform) tx.set(platformRef, docs.platform);
  };

  const add = (call: ReserveCall, learner: LearnerUsage, platform: PlatformUsage, at: number): void => {
    learner.current.requests += call.counts.daily;
    learner.current.burst += call.counts.burst;
    for (const { id, maxCost, batch } of call.entries) {
      const key = newKey();
      learner.current.reservations[id] = { key, maxCost, at, budget: call.budget, batch };
      if (!admin) platform.current.reservations[key] = { maxCost, at, batch, ...(call.budget === 'firstImport' ? { pool: true as const } : {}) };
    }
  };

  const settleWith = (uid: string, costsOf: (learner: LearnerUsage, platform: PlatformUsage) => readonly ActualCost[]): Promise<void> =>
    db.runTransaction(async (tx) => {
      const at = now();
      const { learnerRef, learner, platform = newPlatformUsage(at) } = await load(tx, uid);
      if (learner === undefined) return;
      const learnerRolled = rollMonth(tx, learner.current, monthKey(at), (month) => usageMonthPath(uid, month));
      const platformRolled = rollMonth(tx, platform.current, monthKey(at), platformUsageMonthPath);
      const settled = settleCosts(learner, platform, costsOf(learner, platform), admin, at);
      if (learnerRolled || settled) tx.set(learnerRef, learner);
      if (platformRolled || settled) tx.set(platformRef, platform);
    });

  return {
    callTimeoutMs: limits.callTimeoutMs,

    reserve: async (call) => {
      let creation: number | undefined;
      const weekOneEnd = async (): Promise<number> => {
        creation ??= await creationTime(call.learner);
        return creation + limits.weekOneDays * DAY_MS;
      };
      return db.runTransaction(async (tx) => {
        const at = now();
        const stored = await load(tx, call.learner);
        const learner = stored.learner ?? newLearnerUsage(at, await weekOneEnd());
        const platform = stored.platform ?? newPlatformUsage(at);
        const changed = rollAndRelease(tx, call.learner, learner, platform, at);
        const before = platform.current.importPool;
        if (pooled(call) && rollPool(platform.current, dayKey(at)) !== before) changed.platform = true;
        assertNotOpen(learner, call);
        const refused = admin ? undefined : (blockedRefusal(learner) ?? switchRefusal(modelFeatures) ?? check(call, learner, platform, at));
        if (refused === undefined) add(call, learner, platform, at);
        persist(tx, stored, { learner, platform }, changed, refused === undefined);
        return refused ?? { ok: true };
      });
    },

    settle: ({ learner, costs }) => settleWith(learner, () => costs),

    settleReserved: ({ learner, ids }) => settleWith(learner, (usage, platform) => reservedCosts(usage, platform, ids)),
  };
};
