import { randomUUID } from 'node:crypto';
import { platformUsageMonthPath, platformUsagePath, usageMonthPath, usagePath } from '@repentitor/core/store/paths';
import type { Limits } from '@repentitor/core/store/platform-config';
import { type LearnerUsage, learnerUsageSchema, type PlatformUsage, platformUsageSchema } from '@repentitor/core/store/usage';
import type { ActualCost, CostGuard, Refusal, ReserveCall } from '@repentitor/pipeline/guard';
import { getAuth } from 'firebase-admin/auth';
import type { DocumentSnapshot, Firestore, Transaction } from 'firebase-admin/firestore';

type GuardLimit = 'day' | 'month' | 'weekOne' | 'learnerShare' | 'burst';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

const dayKey = (now: number): string => new Date(now).toISOString().slice(0, 10);
const monthKey = (now: number): string => new Date(now).toISOString().slice(0, 7);
const minuteOf = (now: number): number => Math.floor(now / MINUTE_MS);
const total = (values: readonly { maxCost: number }[]): number => values.reduce((sum, value) => sum + value.maxCost, 0);
const refusal = (limit: GuardLimit, remaining: number): Refusal => ({ ok: false, remaining: Math.max(0, remaining), limit });

const authCreationTime = async (uid: string): Promise<number> => Date.parse((await getAuth().getUser(uid)).metadata.creationTime);

const newLearner = (now: number, weekOneEnd: number): LearnerUsage => ({
  weekOneEnd,
  current: { day: dayKey(now), requests: 0, month: monthKey(now), cost: 0, weekOneCost: 0, minute: minuteOf(now), burst: 0, reservations: {} },
});

const newPlatform = (now: number): PlatformUsage => ({ current: { month: monthKey(now), cost: 0, reservations: {} } });

const assertNotOpen = (learner: LearnerUsage, call: ReserveCall): void => {
  const ids = new Set(Object.keys(learner.current.reservations));
  for (const { id } of call.entries) {
    if (ids.has(id)) throw new Error(`reservation ${id} is already open`);
    ids.add(id);
  }
};

const settleCosts = (learner: LearnerUsage, platform: PlatformUsage, costs: readonly ActualCost[], admin: boolean): boolean => {
  let settled = false;
  for (const { id, actual } of costs) {
    const reservation = Object.hasOwn(learner.current.reservations, id) ? learner.current.reservations[id] : undefined;
    if (reservation === undefined) continue;
    learner.current.cost += actual;
    if (reservation.budget === 'interactive' && reservation.at < learner.weekOneEnd) learner.current.weekOneCost += actual;
    if (admin) platform.current.adminCost = (platform.current.adminCost ?? 0) + actual;
    else platform.current.cost += actual;
    delete learner.current.reservations[id];
    delete platform.current.reservations[reservation.key];
    settled = true;
  }
  return settled;
};

export const firestoreGuard = ({
  db,
  limits,
  now = Date.now,
  creationTime = authCreationTime,
  newKey = randomUUID,
  admin = false,
}: {
  db: Firestore;
  limits: Limits;
  now?: () => number;
  creationTime?: (uid: string) => Promise<number>;
  newKey?: () => string;
  admin?: boolean;
}): CostGuard => {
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
    current: { month: string; cost: number; adminCost?: number | undefined },
    month: string,
    closedPath: (month: string) => string,
  ): boolean => {
    if (month <= current.month) return false;
    const { adminCost } = current;
    tx.set(db.doc(closedPath(current.month)), adminCost === undefined ? { cost: current.cost } : { cost: current.cost, adminCost });
    current.month = month;
    current.cost = 0;
    delete current.adminCost;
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
      if (reservation.batch || reservation.at + limits.callTimeoutMs > at) continue;
      delete learner.current.reservations[id];
      changed.learner = true;
      if (Object.hasOwn(platform.current.reservations, reservation.key)) {
        delete platform.current.reservations[reservation.key];
        changed.platform = true;
      }
    }
    return changed;
  };

  const check = (call: ReserveCall, learner: LearnerUsage, platform: PlatformUsage, at: number): Refusal | undefined => {
    const { current, weekOneEnd } = learner;
    const open = Object.values(current.reservations);
    const need = total(call.entries);
    if (current.requests + call.counts.daily > limits.dailyRequests) return refusal('day', 0);
    const monthUsed = current.cost + total(open);
    if (monthUsed + need > limits.monthCost) return refusal('month', limits.monthCost - monthUsed);
    if (call.budget === 'interactive' && at < weekOneEnd) {
      const weekOneUsed =
        current.weekOneCost + total(open.filter((reservation) => reservation.budget === 'interactive' && reservation.at < weekOneEnd));
      if (weekOneUsed + need > limits.weekOneCost) return refusal('weekOne', limits.weekOneCost - weekOneUsed);
    }
    const platformUsed = platform.current.cost + total(Object.values(platform.current.reservations));
    if (platformUsed + need > limits.learnerShare) return refusal('learnerShare', limits.learnerShare - platformUsed);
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
      if (!admin) platform.current.reservations[key] = { maxCost, at, batch };
    }
  };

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
        const learner = stored.learner ?? newLearner(at, await weekOneEnd());
        const platform = stored.platform ?? newPlatform(at);
        const changed = rollAndRelease(tx, call.learner, learner, platform, at);
        assertNotOpen(learner, call);
        const refused = admin ? undefined : check(call, learner, platform, at);
        if (refused === undefined) add(call, learner, platform, at);
        persist(tx, stored, { learner, platform }, changed, refused === undefined);
        return refused ?? { ok: true };
      });
    },

    settle: ({ learner: uid, costs }) =>
      db.runTransaction(async (tx) => {
        const at = now();
        const { learnerRef, learner, platform = newPlatform(at) } = await load(tx, uid);
        if (learner === undefined) return;
        const learnerRolled = rollMonth(tx, learner.current, monthKey(at), (month) => usageMonthPath(uid, month));
        const platformRolled = rollMonth(tx, platform.current, monthKey(at), platformUsageMonthPath);
        const settled = settleCosts(learner, platform, costs, admin);
        if (learnerRolled || settled) tx.set(learnerRef, learner);
        if (platformRolled || settled) tx.set(platformRef, platform);
      }),
  };
};
