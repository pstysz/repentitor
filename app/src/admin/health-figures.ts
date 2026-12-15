import { ERROR_FUNCTIONS, type ErrorFunction, SYNC_RESULTS, type SyncResult } from '@repentitor/core/store/platform-health';
import { FAILURE_CLASSES, type FailureClass } from '@repentitor/core/store/usage';
import type { FailedSync, HealthInput } from './port.ts';

const HOUR_MS = 3_600_000;

export const HEALTH_HOURS = 24;

const hourKeyOf = (millis: number): string => new Date(millis).toISOString().slice(0, 13);

export const hourWindow = (at: number): string[] => {
  const end = Math.floor(at / HOUR_MS) * HOUR_MS;
  return Array.from({ length: HEALTH_HOURS }, (_, index) => hourKeyOf(end - (HEALTH_HOURS - 1 - index) * HOUR_MS));
};

export type ApiFigures = { calls: number; failures: number; lastFailureAt: number | undefined };

export type HealthFigures = {
  errors: { fn: ErrorFunction; count: number }[];
  sync: { result: SyncResult; count: number }[];
  requests: number;
  failures: { failureClass: FailureClass; count: number }[];
  apis: { anthropic: ApiFigures; docs: ApiFigures; fcm: ApiFigures };
  failedSyncs: FailedSync[];
};

type Hourly = { calls: number; failures: number };

const apiOf = (window: readonly string[], figures: (key: string) => Hourly): ApiFigures => {
  let calls = 0;
  let failures = 0;
  let last: string | undefined;
  for (const key of window) {
    const hour = figures(key);
    calls += hour.calls;
    failures += hour.failures;
    if (hour.failures > 0) last = key;
  }
  return { calls, failures, lastFailureAt: last === undefined ? undefined : Date.parse(`${last}:00:00Z`) };
};

export const healthFiguresOf = (input: HealthInput, at: number): HealthFigures => {
  const window = hourWindow(at);
  const hours = window.map((key) => input.hours[key]);
  const usage = window.map((key) => input.usageHours[key]);
  const sum = (pick: (hour: NonNullable<(typeof hours)[number]>) => number | undefined): number =>
    hours.reduce((total, hour) => total + (hour === undefined ? 0 : (pick(hour) ?? 0)), 0);
  const failedOf = (failureClass: FailureClass): number => usage.reduce((total, hour) => total + (hour?.failed[failureClass] ?? 0), 0);

  return {
    errors: ERROR_FUNCTIONS.map((fn) => ({ fn, count: sum((hour) => hour.errors?.[fn]) })),
    sync: SYNC_RESULTS.map((result) => ({ result, count: sum((hour) => hour.sync?.[result]) })),
    requests: usage.reduce((total, hour) => total + (hour?.requests ?? 0), 0),
    failures: FAILURE_CLASSES.map((failureClass) => ({ failureClass, count: failedOf(failureClass) })),
    apis: {
      anthropic: apiOf(window, (key) => ({ calls: input.usageHours[key]?.requests ?? 0, failures: input.usageHours[key]?.failed.api ?? 0 })),
      docs: apiOf(window, (key) => {
        const docs = input.hours[key]?.docs;
        return { calls: (docs?.ok ?? 0) + (docs?.failed ?? 0), failures: docs?.failed ?? 0 };
      }),
      fcm: apiOf(window, (key) => {
        const fcm = input.hours[key]?.fcm;
        return { calls: (fcm?.sent ?? 0) + (fcm?.failed ?? 0), failures: fcm?.failed ?? 0 };
      }),
    },
    failedSyncs: [...input.failedSyncs].sort((a, b) => (b.at ?? -1) - (a.at ?? -1)),
  };
};
