import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { nextReminderAt, REMINDER_STEP_MINUTES, type ReminderSchedule } from '@repentitor/core/reminders/next';
import { dayKey } from '@repentitor/core/stats/flush';
import { streakOf } from '@repentitor/core/stats/summary';
import type { Account } from '@repentitor/core/store/account';
import { learnerPath, platformConfigPath, statsMonthPath, statsSummaryPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import type { StatsMonth, StatsSummary } from '@repentitor/core/store/stats';
import { FieldValue, type Firestore, getFirestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { write } from 'firebase-functions/logger';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { IntlMessageFormat } from 'intl-messageformat';
import type { LogWrite } from './model/log.ts';
import { healthCount } from './platform/log-error.ts';
import { RUNTIME_ACCOUNT } from './service-accounts.ts';

const PAGE_SIZE = 100;
const STALE_MS = 3_600_000;
const DAY_MS = 86_400_000;
const NOT_REGISTERED = new Set<string | undefined>(['messaging/installation-id-not-registered', 'messaging/registration-token-not-registered']);

type Notification = { title: string; body: string };
type Send = (fids: string[], notification: Notification) => Promise<{ responses: { success: boolean; error?: { code: string } }[] }>;
type Counts = { sent: number; skipped: number; failed: number };
type Outcome = keyof Counts;

const catalogs: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.fromEntries(
  Object.entries(import.meta.glob<Record<string, string>>('../../app/src/i18n/*.json', { eager: true, import: 'default' })).map(([path, catalog]) => [
    path.replace(/^.*\/(.+)\.json$/, '$1'),
    Object.fromEntries(Object.entries(catalog).filter(([key]) => key.startsWith('push.'))),
  ]),
);

const textOf = (requested: string | undefined, values: { streak: number; due: number; hard: number }): Notification => {
  const language = requested !== undefined && Object.hasOwn(catalogs, requested) ? requested : 'en';
  const format = (key: string): string => {
    const message = catalogs[language]?.[key] ?? catalogs.en?.[key] ?? key;
    return String(new IntlMessageFormat(message, language).format(values)).replace(/\s+/g, ' ').trim();
  };
  return { title: format('push.reminder.title'), body: format('push.reminder.body') };
};

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

const dayBefore = (day: string, days: number): string => new Date((dayNumber(day) - days) * DAY_MS).toISOString().slice(0, 10);

const dueOf = (summary: StatsSummary | undefined, today: string, timezone: string): number => {
  if (summary === undefined) return 0;
  const offset = Math.max(dayNumber(today) - dayNumber(dayKey(summary.at, timezone)), 0);
  return summary.forecast !== undefined && offset < summary.forecast.length
    ? summary.forecast.slice(0, offset + 1).reduce((sum, each) => sum + each, 0)
    : summary.due;
};

const sameSchedule = (a: ReminderSchedule, b: ReminderSchedule): boolean =>
  a.on === b.on && a.time === b.time && a.days.length === b.days.length && a.days.every((day, index) => b.days[index] === day);

const nextOf = (queried: Account, account: Account, at: number): number | undefined | false => {
  try {
    return sameSchedule(queried.reminders, account.reminders) && nextReminderAt(account.reminders, account.timezone, at);
  } catch {
    return account.reminders.nextAt === queried.reminders.nextAt ? undefined : false;
  }
};

export const createReminders = ({ db, send, now, log }: { db: Firestore; send: Send; now: () => number; log: LogWrite }): (() => Promise<Counts>) => {
  const count = healthCount({ db, now, write: log });

  const monthOf = async (uid: string, month: string): Promise<StatsMonth | undefined> =>
    (await db.doc(statsMonthPath(uid, month)).get()).data() as StatsMonth | undefined;

  const streakFor = async (uid: string, today: string, current: StatsMonth | undefined): Promise<number> => {
    let earliest = today.slice(0, 7);
    const months: Record<string, StatsMonth> = current === undefined ? {} : { [earliest]: current };
    for (;;) {
      const streak = streakOf(months, today);
      const stop = dayBefore(today, streak + 1).slice(0, 7);
      if (stop >= earliest) return streak;
      earliest = stop;
      const month = await monthOf(uid, earliest);
      if (month === undefined) return streak;
      months[earliest] = month;
    }
  };

  const deliver = async (uid: string, account: Account, at: number, maintenance: boolean): Promise<{ outcome: Outcome; rejected: string[] }> => {
    const skipped = { outcome: 'skipped' as const, rejected: [] };
    const { reminders, timezone, pushTokens } = account;
    if (maintenance || (reminders.nextAt ?? at) < at - STALE_MS || pushTokens.length === 0) return skipped;
    let today: string;
    try {
      today = dayKey(at, timezone);
    } catch {
      return skipped;
    }
    const month = await monthOf(uid, today.slice(0, 7));
    if ((month?.days?.[today.slice(8)]?.n ?? 0) > 0) return skipped;
    const [summarySnapshot, streak] = await Promise.all([db.doc(statsSummaryPath(uid)).get(), streakFor(uid, today, month)]);
    const summary = summarySnapshot.data() as StatsSummary | undefined;
    const notification = textOf(reminders.language, { streak, due: dueOf(summary, today, timezone), hard: summary?.hard ?? 0 });
    try {
      const { responses } = await send([...pushTokens], notification);
      return {
        outcome: responses.some((response) => response.success) ? 'sent' : 'failed',
        rejected: pushTokens.filter((_, index) => NOT_REGISTERED.has(responses[index]?.error?.code)),
      };
    } catch {
      return { outcome: 'failed', rejected: [] };
    }
  };

  const advance = (snapshot: QueryDocumentSnapshot, rejected: string[], at: number): Promise<void> =>
    db.runTransaction(async (tx) => {
      const current = await tx.get(snapshot.ref);
      if (!current.exists) return;
      const queried = snapshot.data() as Account;
      const account = current.data() as Account;
      const removal = rejected.length > 0 ? { pushTokens: FieldValue.arrayRemove(...rejected) } : {};
      const next = nextOf(queried, account, at);
      if (next === false) {
        if (rejected.length > 0) tx.update(snapshot.ref, removal);
        return;
      }
      tx.update(snapshot.ref, { 'reminders.nextAt': next ?? FieldValue.delete(), ...removal });
    });

  const remind = async (snapshot: QueryDocumentSnapshot, at: number, maintenance: boolean): Promise<Outcome> => {
    if (!(await db.doc(learnerPath(snapshot.id)).get()).exists) return 'skipped';
    const { outcome, rejected } = await deliver(snapshot.id, snapshot.data() as Account, at, maintenance);
    await advance(snapshot, rejected, at);
    return outcome;
  };

  return async () => {
    const counts: Counts = { sent: 0, skipped: 0, failed: 0 };
    const state = serviceStateOf((await db.doc(platformConfigPath()).get()).data());
    if (state !== 'hardStop') {
      const at = now();
      const due = db.collection('accounts').where('reminders.nextAt', '<=', at).orderBy('reminders.nextAt').limit(PAGE_SIZE);
      for (let last: QueryDocumentSnapshot | undefined, size = PAGE_SIZE; size === PAGE_SIZE; ) {
        const page = await (last === undefined ? due : due.startAfter(last)).get();
        const outcomes = await Promise.all(page.docs.map((snapshot) => remind(snapshot, at, state === 'maintenance').catch((): Outcome => 'failed')));
        for (const outcome of outcomes) counts[outcome] += 1;
        last = page.docs.at(-1);
        size = page.size;
      }
    }
    log({ severity: 'INFO', message: 'reminders', ...counts });
    await count({ fcm: { sent: counts.sent, failed: counts.failed } });
    return counts;
  };
};

let handler: ReturnType<typeof createReminders> | undefined;

export const reminders = onSchedule(
  {
    schedule: `every ${REMINDER_STEP_MINUTES} minutes`,
    region: FUNCTIONS_REGION,
    timeoutSeconds: 60,
    maxInstances: 1,
    serviceAccount: RUNTIME_ACCOUNT,
    retryCount: 0,
  },
  async () => {
    handler ??= createReminders({
      db: getFirestore(),
      send: (fids, notification) => getMessaging().sendEachForMulticast({ fids, notification }),
      now: Date.now,
      log: write,
    });
    await handler();
  },
);
