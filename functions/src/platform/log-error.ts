import { platformHealthHourPath } from '@repentitor/core/store/paths';
import type { ErrorFunction, HealthHour } from '@repentitor/core/store/platform-health';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import type { LogWrite } from '../model/log.ts';

export type HealthCount = (counters: HealthHour) => Promise<void>;

type HealthCountDeps = { db: Firestore; now: () => number; write: LogWrite };

const HOUR_LENGTH = 13;

const increments = (counters: HealthHour): Record<string, Record<string, FieldValue>> =>
  Object.fromEntries(
    Object.entries(counters)
      .map(([group, values]) => [
        group,
        Object.fromEntries(
          Object.entries(values as Record<string, number | undefined>)
            .filter(([, n]) => n !== undefined && n > 0)
            .map(([name, n]) => [name, FieldValue.increment(n as number)]),
        ),
      ])
      .filter(([, values]) => Object.keys(values as object).length > 0),
  );

export const healthCount =
  ({ db, now, write }: HealthCountDeps): HealthCount =>
  async (counters) => {
    try {
      const data = increments(counters);
      if (Object.keys(data).length === 0) return;
      const hour = new Date(now()).toISOString().slice(0, HOUR_LENGTH);
      await db.doc(platformHealthHourPath(hour)).set(data, { merge: true });
    } catch {
      write({ severity: 'WARNING', message: 'healthCountFailed' });
    }
  };

export const logError = async (
  { write, count }: { write: LogWrite; count: HealthCount },
  fn: ErrorFunction,
  entry: Omit<LogEntry, 'severity'>,
): Promise<void> => {
  write({ ...entry, severity: 'ERROR' });
  await count({ errors: { [fn]: 1 } });
};
