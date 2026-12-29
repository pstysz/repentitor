import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { addTelemetry, SESSION_MODES, type Telemetry } from '@repentitor/core/stats/telemetry';
import { MONTH_KEY } from '@repentitor/core/store/ids';
import {
  learnerPath,
  platformConfigPath,
  platformDayPath,
  platformHealthHoursPath,
  platformHealthPath,
  platformUsagePath,
  statsMonthPath,
} from '@repentitor/core/store/paths';
import { healthRetentionDaysOf, serviceStateOf } from '@repentitor/core/store/platform-config';
import { platformDaySchema } from '@repentitor/core/store/platform-day';
import { platformHealthSchema } from '@repentitor/core/store/platform-health';
import { type StatsMonth, statsMonthSchema } from '@repentitor/core/store/stats';
import { platformUsageSchema } from '@repentitor/core/store/usage';
import { parameterCell } from '@repentitor/pipeline/models';
import { type Auth, getAuth, type UserRecord } from 'firebase-admin/auth';
import {
  type DocumentSnapshot,
  FieldPath,
  FieldValue,
  type Firestore,
  getFirestore,
  type QueryDocumentSnapshot,
  Timestamp,
} from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import parameters from '../../../docs/parameters.md?raw';
import { CALL_TIMEOUT_MS } from '../model/call.ts';
import { releaseDue } from '../model/guard.ts';
import type { LogWrite } from '../model/log.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;
const FUNNEL_DAYS = 30;
const USERS_PER_PAGE = 1000;
export const STATS_PAGE = 10;
const HOUR_KEY_LENGTH = 13;

const dayCap = (markdown: string): number => {
  const match = /^each telemetry counter of one learner day counts at most ([\d,]+)$/.exec(parameterCell(markdown, 'Daily sum day cap'));
  if (match?.[1] === undefined) throw new Error('docs/parameters.md "Daily sum day cap" row does not parse');
  return Number(match[1].replaceAll(',', ''));
};

export const DAY_CAP = dayCap(parameters);

type Counts = { released: number; learners: number; invalid: number };
type Tree = { readonly [key: string]: number | Tree };
type Funnel = { created: number; onboarded: number; answered: number; finished: number };

const capped = (tree: Tree): Tree =>
  Object.fromEntries(Object.entries(tree).map(([key, value]) => [key, typeof value === 'number' ? Math.min(value, DAY_CAP) : capped(value)]));

const modesOf = ({ sessions, ...rest }: Telemetry): Telemetry => {
  const known = Object.entries(sessions ?? {}).filter(([mode]) => (SESSION_MODES as readonly string[]).includes(mode));
  return known.length > 0 ? { ...rest, sessions: Object.fromEntries(known) } : rest;
};

const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const monthKey = (ms: number): string => new Date(ms).toISOString().slice(0, 7);

const monthKeys = (from: number, to: number): string[] => {
  const keys: string[] = [];
  const cursor = new Date(from);
  cursor.setUTCDate(1);
  for (; monthKey(cursor.getTime()) <= monthKey(to); cursor.setUTCMonth(cursor.getUTCMonth() + 1)) keys.push(monthKey(cursor.getTime()));
  return keys;
};

const statsOf = (snapshot: DocumentSnapshot) => {
  const stats = statsMonthSchema.safeParse(snapshot.data());
  return stats.success ? stats.data : undefined;
};

const answeredDay = (stats: StatsMonth, month: string, day: string) => {
  const stored = day.startsWith(month) ? stats.days?.[day.slice(8)] : undefined;
  return (stored?.n ?? 0) > 0 ? stored : undefined;
};

export const createDailySum = ({ db, auth, now, log }: { db: Firestore; auth: Auth; now: () => number; log: LogWrite }): (() => Promise<Counts>) => {
  const release = (at: number): Promise<number> =>
    db.runTransaction(async (tx) => {
      const ref = db.doc(platformUsagePath());
      const usage = platformUsageSchema.safeParse((await tx.get(ref)).data());
      if (!usage.success) return 0;
      const stale = Object.entries(usage.data.current.reservations).filter(([, reservation]) => releaseDue(reservation, at, CALL_TIMEOUT_MS));
      for (const [key] of stale) tx.update(ref, new FieldPath('current', 'reservations', key), FieldValue.delete());
      return stale.length;
    });

  const recount = async (): Promise<void> => {
    const waiting = (await db.collectionGroup('sources').where('sync.deferredAt', '>=', Timestamp.fromMillis(0)).count().get()).data().count;
    await db.runTransaction(async (tx) => {
      const ref = db.doc(platformUsagePath());
      const usage = platformUsageSchema.safeParse((await tx.get(ref)).data());
      if (usage.success && usage.data.current.importPool !== undefined) tx.update(ref, new FieldPath('current', 'importPool', 'waiting'), waiting);
    });
  };

  const prune = async (at: number, days: number): Promise<void> => {
    const oldest = new Date(at - days * DAY_MS).toISOString().slice(0, HOUR_KEY_LENGTH);
    const expired = await db.collection(platformHealthHoursPath()).where(FieldPath.documentId(), '<', oldest).get();
    const writer = db.bulkWriter();
    const deletes = expired.docs.map(({ ref }) => writer.delete(ref));
    await writer.close();
    await Promise.all(deletes);
  };

  const stepsOf = async (user: UserRecord, at: number) => {
    const refs = monthKeys(Date.parse(user.metadata.creationTime), at).map((month) => db.doc(statsMonthPath(user.uid, month)));
    const [learner, ...months] = await db.getAll(db.doc(learnerPath(user.uid)), ...refs);
    const days = months.flatMap((snapshot) => Object.values(statsOf(snapshot)?.days ?? {}));
    return {
      onboarded: learner?.exists === true,
      answered: days.some((day) => (day.n ?? 0) > 0),
      finished: days.some((day) => Object.values(day.telemetry?.sessions ?? {}).some((sessions) => (sessions ?? 0) > 0)),
    };
  };

  const funnelOf = async (at: number): Promise<Funnel> => {
    const funnel: Funnel = { created: 0, onboarded: 0, answered: 0, finished: 0 };
    let pageToken: string | undefined;
    do {
      const page = await auth.listUsers(USERS_PER_PAGE, pageToken);
      const recent = page.users.filter(({ metadata }) => {
        const created = Date.parse(metadata.creationTime);
        return created >= at - FUNNEL_DAYS * DAY_MS && created <= at;
      });
      const steps = await Promise.all(recent.map((user) => stepsOf(user, at)));
      funnel.created += recent.length;
      for (const step of steps.filter(({ onboarded }) => onboarded)) {
        funnel.onboarded += 1;
        funnel.answered += Number(step.answered);
        funnel.finished += Number(step.finished);
      }
      pageToken = page.pageToken;
    } while (pageToken);
    return funnel;
  };

  const matchesOf = async function* (days: string[]) {
    const matched = db.collectionGroup('stats').where('activeDays', 'array-contains-any', days).limit(STATS_PAGE);
    for (let last: QueryDocumentSnapshot | undefined, size = STATS_PAGE; size === STATS_PAGE; ) {
      const page = await (last === undefined ? matched : matched.startAfter(last)).get();
      yield* page.docs;
      last = page.docs.at(-1);
      size = page.size;
    }
  };

  const windowOf = async (days: string[], counts: Counts) => {
    const totals = days.map(() => ({ active: 0, telemetry: {} as Telemetry }));
    const week = new Set<string>();
    const found = new Set<string>();
    for await (const snapshot of matchesOf(days)) {
      const stats = statsOf(snapshot);
      if (stats === undefined || !MONTH_KEY.test(snapshot.id)) {
        counts.invalid += 1;
        continue;
      }
      const uid = snapshot.ref.path.split('/')[1] as string;
      found.add(uid);
      for (const [index, total] of totals.entries()) {
        const day = days[index] as string;
        const stored = answeredDay(stats, snapshot.id, day);
        if (stored === undefined) continue;
        total.active += 1;
        total.telemetry = addTelemetry(total.telemetry, capped(modesOf(stored.telemetry ?? {}) as Tree) as Telemetry);
        week.add(uid);
      }
    }
    counts.learners = found.size;
    return { totals, weekActive: week.size };
  };

  const sum = async (at: number, counts: Counts): Promise<void> => {
    const today = at - (at % DAY_MS);
    const days = Array.from({ length: WINDOW_DAYS }, (_, index) => dayKey(today - (WINDOW_DAYS - index) * DAY_MS));
    const { totals, weekActive } = await windowOf(days, counts);
    const modelLearners = (await db.collection('usage').where('current.month', '==', monthKey(at)).where('current.cost', '>', 0).count().get()).data()
      .count;
    const funnel = await funnelOf(at);

    const batch = db.batch();
    for (const [index, total] of totals.entries()) {
      const newest = index === totals.length - 1;
      const data = platformDaySchema.parse(newest ? { ...total, weekActive, modelLearners, funnel } : total);
      batch.set(db.doc(platformDayPath(days[index] as string)), data, { mergeFields: Object.keys(data) });
    }
    batch.set(db.doc(platformHealthPath()), platformHealthSchema.parse({ dailySumAt: at }), { merge: true });
    await batch.commit();
  };

  return async () => {
    const counts: Counts = { released: 0, learners: 0, invalid: 0 };
    const config = (await db.doc(platformConfigPath()).get()).data();
    if (serviceStateOf(config) !== 'hardStop') {
      const at = now();
      counts.released = await release(at);
      await recount().catch(() => undefined);
      await sum(at, counts);
      const retention = healthRetentionDaysOf(config);
      if (retention !== undefined) await prune(at, retention).catch(() => undefined);
    }
    log({ severity: 'INFO', message: 'dailySum', ...counts });
    return counts;
  };
};

let handler: ReturnType<typeof createDailySum> | undefined;

export const dailySum = onSchedule(
  {
    schedule: '0 12 * * *',
    timeZone: 'UTC',
    region: FUNCTIONS_REGION,
    timeoutSeconds: 300,
    maxInstances: 1,
    serviceAccount: RUNTIME_ACCOUNT,
    retryCount: 0,
  },
  async () => {
    handler ??= createDailySum({ db: getFirestore(), auth: getAuth(), now: Date.now, log: write });
    await handler();
  },
);
